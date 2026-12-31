/** Stand-in for the Claude API and for OpenAI-compatible services, for tests and development. */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

const blocks = (m: any): any[] => (typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content ?? [])
const isResult = (m: any) => m.role === 'tool' || (m.role === 'user' && blocks(m).at(-1)?.type === 'tool_result')
const plainText = (m: any) => { const b = blocks(m).at(-1); return String(b?.text ?? b?.content ?? '') }

/** Real services reject a conversation in which a tool call has no result, or the other way round. */
function conversationProblem(messages: any[]): string {
  let open: string[] = []
  for (const m of messages) {
    const results = m.role === 'tool' ? [m.tool_call_id] : m.role === 'user' ? blocks(m).filter(b => b.type === 'tool_result').map(b => b.tool_use_id) : []
    for (const id of results) {
      if (!open.includes(id)) return `unexpected tool result ${id}`
      open = open.filter(o => o !== id)
    }
    if (m.role !== 'tool' && open.length) return `tool call ${open[0]} has no result`
    if (m.role === 'assistant') open = [...(m.tool_calls ?? []).map((t: any) => t.id), ...blocks(m).filter(b => b.type === 'tool_use').map(b => b.id)]
  }
  return open.length ? `tool call ${open[0]} has no result` : ''
}

/** Which tool the mock AI uses: "search x", "read x", "use tool {"a": 1}", "replace "x" with "y" in z", "create x: text", "document x: text" or "document x: a.md & b.md", "cards question = answer in x", or "in x & y" for two at once. */
function toolsFor(question: string): { name: string; input: object }[] {
  const cards = /^cards (.+) = (.+) in (.+)/i.exec(question.split('\n')[0]!)
  if (cards) return cards[3]!.split(' & ').map(path => ({ name: 'propose_cards', input: { path, topic: 'From the chat', cards: [{ front: cards[1], back: cards[2] }] } }))
  const one = toolFor(question)
  return one ? [one] : []
}
function toolFor(question: string): { name: string; input: object } | null {
  const line = question.split('\n')[0]!
  let m = /^search (.+)/i.exec(line)
  if (m) return { name: 'search_notes', input: { query: m[1] } }
  m = /^read (.+)/i.exec(line)
  if (m) return { name: 'read_note', input: { path: m[1] } }
  m = /^replace "(.+)" with "(.+)" in (.+)/i.exec(line)
  if (m) return { name: 'propose_edit', input: { path: m[3], summary: 'as you asked', edits: [{ old_text: m[1], new_text: m[2] }] } }
  m = /^use (\S+) (\{.*\})/i.exec(line)
  if (m) return { name: m[1]!, input: JSON.parse(m[2]!) }
  m = /^document (.+?): (.+)/i.exec(line)
  if (m) return { name: 'make_document', input: { title: m[1], ...(m[2]!.endsWith('.md') ? { paths: m[2]!.split(' & ') } : { content: m[2]!.replaceAll('\\n', '\n') }) } }
  m = /^create (.+?): (.+)/i.exec(line)
  return m && { name: 'propose_note', input: { path: m[1], content: `# ${m[2]}\n` } }
}

/** Words that mean something similar, one line per meaning. Everything else only counts a little. */
const MEANINGS = ['boot grub start startup hochfahren uefi kernel', 'plant photosynthesis leaf leaves sunlight chlorophyll glucose pflanze', 'backup restore copy sicherung snapshot', 'network router firewall vlan dns netzwerk', 'exam test grade prüfung school teacher', 'recipe cook bake flour kitchen rezept', 'money bill invoice price rechnung cost', 'battle war empire revolution krieg'].map(l => l.split(' '))
export function mockVector(text: string): number[] {
  const v = new Array<number>(MEANINGS.length + 16).fill(0.01)
  for (const w of text.toLowerCase().match(/\p{L}{2,}/gu) ?? []) {
    const i = MEANINGS.findIndex(m => m.some(x => w === x || w === x + 's' || w === x + 'ing'))
    if (i >= 0) v[i]! += 1
    else v[MEANINGS.length + ([...w].reduce((n, c) => (n * 31 + c.codePointAt(0)!) % 9973, 7) % 16)]! += 0.05
  }
  return v
}

export class MockAi {
  readonly key = 'mock-key'
  requests: { path: string; body: any }[] = []
  cards: { front: string; back: string }[] = [
    { front: 'What do plants turn into glucose?', back: 'Light, water and CO₂' },
    { front: 'Which gas is released?', back: 'Oxygen' },
  ]
  stopReason: string | null = null
  /** Refuses thoughts that come back, as Claude does when the instructions of a conversation were changed. */
  refuseThoughts = false
  rejectSchema = false
  /** Ignores tools and the wanted form of an answer, and tells about its own tools, as Hermes Agent does. */
  hermes = false
  /** How many characters the model for embeddings takes at once. */
  embedLimit = 5000
  /** What is in every picture. The first line is in the picture with which the app tries a model out. */
  picture = 'Lapis 4096\n\n## Cell respiration\n\nMitochondria turn glucose into energy.'
  /** Pause between the pieces of an answer. */
  delay = 0
  #server = createServer((req, res) => void this.#handle(req, res))

  get origin() { return `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}` }
  listen(port = 0) { return new Promise<void>(r => this.#server.listen(port, '127.0.0.1', r)) }
  close() { this.#server.closeAllConnections(); return new Promise<void>(r => this.#server.close(() => r())) }

  async #handle(req: IncomingMessage, res: ServerResponse) {
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    const path = req.url!.split('?')[0]!
    const speech = path.endsWith('/audio/transcriptions')
    const sent = speech ? Buffer.concat(chunks).toString('latin1') : ''
    const field = (name: string) => new RegExp(`name="${name}"\r\n\r\n(.*)\r\n`).exec(sent)?.[1]
    const body = speech ? { model: field('model'), language: field('language'), bytes: sent.length } : chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null
    this.requests.push({ path, body })
    const json = (status: number, data: unknown) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data))
    if (req.headers['x-api-key'] !== this.key && req.headers.authorization !== `Bearer ${this.key}`) {
      return json(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid key' } })
    }
    if (path.startsWith('/wrong/')) return json(404, { error: { message: 'not found' } })
    const gemini = path.startsWith('/gemini/')
    if (gemini && path.endsWith('/models')) return json(200, { data: ['models/gemini-mock', 'models/gemini-embedding-1', 'models/other'].map(id => ({ id, object: 'model' })) })
    // Gemini refuses tool calls that come back without its signature.
    if (gemini && body.messages.some((m: any) => m.tool_calls?.some((t: any) => t.extra_content?.google?.thought_signature !== 'mock-signature'))) return json(400, { error: { message: 'Function call is missing a thought_signature' } })
    if (path.endsWith('/models')) return json(200, { data: [{ id: 'mock-model', type: 'model', object: 'model' }], has_more: false })
    if (speech) return sent.includes('RIFF') ? json(200, { text: `Made-up text of a recording, model ${body.model}.` }) : json(400, { error: { message: 'no sound' } })
    if (path.endsWith('/embeddings')) {
      if (body.model !== 'mock-embed') return json(404, { error: { message: 'no such model' } })
      if (body.encoding_format !== 'float') return json(400, { error: { message: 'unknown encoding_format' } })
      if (body.input.some((x: string) => x.length > this.embedLimit)) return json(500, { error: { code: 500, message: 'input is too large to process. increase the physical batch size', type: 'server_error' } })
      return json(200, { object: 'list', model: body.model, data: body.input.map((x: string, index: number) => ({ object: 'embedding', index, embedding: mockVector(x) })).reverse() })
    }
    if (body.model !== 'mock-model' && !/^(claude|gemini)-/.test(body.model)) return json(404, { error: { type: 'not_found_error', message: 'no such model' } })

    const wantsCards = !!(body.output_config?.format ?? body.response_format) || /Write flashcards|Improve this flashcard/.test(JSON.stringify(body.messages))
    const broken = conversationProblem(body.messages)
    if (broken) return json(400, { type: 'error', error: { type: 'invalid_request_error', message: broken } })
    if (this.refuseThoughts && body.messages.some((m: any) => blocks(m).some(b => b.type === 'thinking'))) return json(400, { type: 'error', error: { type: 'invalid_request_error', message: 'messages.1.content.0: Invalid `signature` in `thinking` block. The block is bound to a different conversation.' } })
    const last = body.messages.at(-1)
    const question = plainText(last)
    const calls = body.tools && !this.hermes && last.role === 'user' && !isResult(last) ? toolsFor(question) : []
    const picture = blocks(last).some(b => b.type === 'image' ? b.source?.media_type === 'image/jpeg' && b.source.data.startsWith('/9j/') : b.type === 'image_url' && b.image_url?.url?.startsWith('data:image/jpeg;base64,/9j/'))
    const stop = calls.length ? 'tool' : 'end'
    const passages = question.match(/<passage id=/g)?.length ?? 0
    const improves = question.includes('Improve this flashcard')
    // The second point has no source, as it can happen with a real AI.
    const summary = question.includes('Write the exam summary') && JSON.stringify({ parts: [{ heading: 'Energy', points: [{ text: 'Plants turn light, water and CO₂ into **glucose**.', sources: [1, passages] }, { text: 'Something the notes do not say.', sources: [999] }] }, { heading: 'Gases', points: [{ text: 'Oxygen is released.', sources: [passages] }] }] })
    const minutes = question.includes('Write the minutes of this meeting') && JSON.stringify({ summary: ['The team talked about the move.', 'The old server is slow.'], decisions: ['The move is in March.'], tasks: [{ text: 'Ask for an offer', who: 'Ana', due: question.match(/\d{4}-\d\d-\d\d/g)?.at(-1) ?? '' }, { text: 'Book a van', who: '', due: '' }] })
    // The first goal is covered, the second partly, the last is left out, and all others are missing.
    const aims = question.match(/<learning_goal id=/g)?.length ?? 0
    const objectives = question.includes('Compare these learning goals') && JSON.stringify({ goals: Array.from({ length: Math.max(1, aims - 1) }, (_, i) => ({ goal: i + 1, state: ['covered', 'partly'][i] ?? 'missing', missing: i ? `Nothing about part ${i + 1}.` : '', sources: i < 2 ? [passages, 999] : [] })) })
    const paper = question.includes('Split this exam into its tasks') && JSON.stringify({ title: 'Biology: Cells', minutes: 45, tasks: [
      { number: '1', text: 'Explain osmosis.', points: 4, solution: 'Water moves through a membrane to the side with more dissolved particles.' },
      { number: '2a', text: 'Which gas do plants release?\n\n- Oxygen\n- Nitrogen', points: 1, solution: '' },
      { number: '2b', text: 'Where does photosynthesis take place?', points: null, solution: '' }] })
    // The first answer is right, the second half right, and the last is left out if there are more than two.
    const solved = question.match(/<task id=/g)?.length ?? 0
    const assessed = question.includes('Assess the answers to this old exam') && JSON.stringify({ checks: Array.from({ length: solved > 2 ? solved - 1 : solved }, (_, i) => {
      const points = Number(new RegExp(`<task id="${i + 1}" points="([\\d.]+)"`).exec(question)?.[1])
      return { task: i + 1, good: 'The main idea is right.', missing: i ? `Something is missing in task ${i + 1}.` : '', points: i ? points / 2 : points, cards: i ? this.cards.slice(1) : [] }
    }) })
    const answer = paper ? paper : assessed ? assessed : objectives ? objectives : minutes ? minutes : summary ? summary : improves ? JSON.stringify({ reason: 'It asks for two things at once.', cards: this.cards }) : calls.length ? 'Let me see.' : isResult(last) ? `The tool answered: ${question.slice(0, 300)}\n\nSee [[Photosynthesis]].` : wantsCards ? JSON.stringify({ cards: passages ? this.cards.map((c, i) => ({ ...c, source: Math.min(i + 1, passages) })) : this.cards })
      : `This is a **made-up answer** from the mock AI to: ${question}\n\n- It arrives in pieces\n- It can contain Markdown`
    const pieces = (picture ? this.picture : answer).match(/[\s\S]{1,12}/g) ?? []
    const wait = () => new Promise(r => setTimeout(r, this.delay))

    if (path.endsWith('/v1/messages')) {
      const send = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      send('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } })
      send('content_block_start', { index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } })
      send('content_block_delta', { index: 0, delta: { type: 'signature_delta', signature: 'mock-signature' } })
      send('content_block_stop', { index: 0 })
      send('content_block_start', { index: 1, content_block: { type: 'text', text: '' } })
      for (const text of pieces) { send('content_block_delta', { index: 1, delta: { type: 'text_delta', text } }); await wait() }
      send('content_block_stop', { index: 1 })
      calls.forEach((call, i) => {
        const index = 2 + i
        send('content_block_start', { index, content_block: { type: 'tool_use', id: `toolu_${this.requests.length}_${i}`, name: call.name, input: {} } })
        for (const partial_json of JSON.stringify(call.input).match(/[^]{1,20}/g)!) send('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json } })
        send('content_block_stop', { index })
      })
      send('message_delta', { delta: { stop_reason: this.stopReason ?? (stop === 'tool' ? 'tool_use' : 'end_turn'), stop_sequence: null }, usage: { output_tokens: 9 } })
      send('message_stop', {})
      return res.end()
    }
    if (body.response_format && this.rejectSchema) return json(400, { error: { message: 'response_format is not supported' } })
    const finish_reason = this.stopReason ?? (stop === 'tool' ? 'tool_calls' : 'stop')
    if (!body.stream) return json(200, { id: 'c', object: 'chat.completion', choices: [{ index: 0, finish_reason, message: { role: 'assistant', content: picture ? this.picture : answer } }] })
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const chunk = (delta: object, reason: string | null) => res.write(`data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason: reason }] })}\n\n`)
    if (this.hermes) res.write('event: hermes.tool.progress\ndata: {"tool":"terminal","label":"ls"}\n\n')
    for (const content of pieces) { chunk({ content }, null); await wait() }
    calls.forEach((call, index) => {
      chunk({ tool_calls: [{ index, id: `call_${this.requests.length}_${index}`, type: 'function', ...(gemini && { extra_content: { google: { thought_signature: 'mock-signature' } } }), function: { name: call.name, arguments: '' } }] }, null)
      for (const args of JSON.stringify(call.input).match(/[^]{1,20}/g)!) chunk({ tool_calls: [{ index, function: { arguments: args } }] }, null)
    })
    chunk({}, finish_reason)
    res.end('data: [DONE]\n\n')
  }
}
