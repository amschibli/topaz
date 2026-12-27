/** Made-up servers for grammar, issues and own tools, for tests and development. */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { MockMcp } from './mock-mcp.ts'

/** A few mistakes, as LanguageTool reports them. */
const MISTAKES: [RegExp, { message: string; short: string; rule: string; type: string; category: string; instead: (m: string) => string[] }][] = [
  [/\b(?:speling|mistke|recieve|Feler|Programm[ei]rung|vieleicht)\b/g, { message: 'Possible spelling mistake found.', short: 'Spelling mistake', rule: 'MORFOLOGIK_RULE', type: 'misspelling', category: 'TYPOS', instead: m => ({ speling: ['spelling', 'spewing'], mistke: ['mistake'], recieve: ['receive'], Feler: ['Fehler'], vieleicht: ['vielleicht'] })[m] ?? ['Programmierung'] }],
  [/\b(\p{L}+) \1\b/gu, { message: 'Possible typo: you repeated a word.', short: 'Word repetition', rule: 'ENGLISH_WORD_REPEAT_RULE', type: 'duplication', category: 'MISC', instead: m => [m.split(' ')[0]!] }],
  [/\b(?:He|She|It) (?:go|have|do)\b/g, { message: 'The verb does not agree with the subject.', short: 'Agreement', rule: 'HE_VERB_AGR', type: 'grammar', category: 'GRAMMAR', instead: m => [m.replace(/go$/, 'goes').replace(/have$/, 'has').replace(/do$/, 'does')] }],
  [/\bThis are\b/g, { message: 'Did you mean “This is”?', short: 'Agreement', rule: 'THIS_NNS', type: 'grammar', category: 'GRAMMAR', instead: () => ['This is'] }],
]
const PICKY: typeof MISTAKES = [[/\bvery\b/g, { message: 'Consider a stronger word.', short: 'Style', rule: 'VERY_WORD', type: 'style', category: 'STYLE', instead: () => [] }]]

export class MockTools {
  readonly token = 'mock-token'
  /** The texts that were checked, as the server reads them. */
  checked: string[] = []
  /** The last request for each path, with its headers. */
  asked: { path: string; headers: IncomingMessage['headers'] }[] = []
  /** What the scripts of the user got. */
  ran: { path: string; body: any }[] = []
  mcp = new MockMcp()
  /** Answers with this instead. */
  broken: number | null = null
  issues = {
    github: [
      { title: 'Login fails with a long password', number: 12, html_url: 'https://github.example/ana/shop/issues/12', updated_at: '2026-12-20T10:00:00Z', labels: [{ name: 'bug' }], repository: { full_name: 'ana/shop' }, milestone: { due_on: '2026-12-31T08:00:00Z' } },
      { title: 'Update the libraries', number: 15, html_url: 'https://github.example/ana/shop/pull/15', updated_at: '2026-12-21T10:00:00Z', labels: [], repository: { full_name: 'ana/shop' }, milestone: null, pull_request: { url: 'x' } },
    ] as Record<string, unknown>[],
    gitlab: [{ title: 'Renew the certificate of the mail server', iid: 7, web_url: 'https://gitlab.example/ops/infra/-/issues/7', updated_at: '2026-12-22T10:00:00Z', labels: ['ops'], references: { full: 'ops/infra#7' }, due_date: '2026-12-29' }] as Record<string, unknown>[],
    merges: [] as Record<string, unknown>[],
    forgejo: [{ title: 'Write down how the backup works', number: 3, html_url: 'https://git.example/home/docs/issues/3', updated_at: '2026-12-23T10:00:00Z', labels: [{ name: 'docs' }], repository: { full_name: 'home/docs' }, due_date: null }] as Record<string, unknown>[],
  }
  #server = createServer((req, res) => void this.#handle(req, res).catch(() => res.destroy()))
  get origin() { return `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}` }
  listen(port = 0) { return new Promise<void>(done => this.#server.listen(port, '127.0.0.1', done)) }
  close() { return new Promise<void>(done => { this.#server.close(() => done()); this.#server.closeAllConnections() }) }

  async #handle(req: IncomingMessage, res: ServerResponse) {
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    const { pathname } = new URL(req.url!, 'http://x')
    this.asked.push({ path: req.url!, headers: req.headers })
    const send = (status: number, data: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)) }
    if (this.broken) return send(this.broken, { message: 'broken' })
    if (pathname === '/v2/languages') return send(200, [{ name: 'German', code: 'de' }, { name: 'English', code: 'en' }, { name: 'French', code: 'fr' }])
    if (pathname === '/v2/check' && req.method === 'POST') return send(200, this.#check(new URLSearchParams(Buffer.concat(chunks).toString())))
    const auth = req.headers.authorization
    const lists: [string, unknown, boolean][] = [
      ['/api/v3/issues', this.issues.github, auth === 'Bearer ' + this.token], ['/api/v4/issues', this.issues.gitlab, req.headers['private-token'] === this.token],
      ['/api/v4/merge_requests', this.issues.merges, req.headers['private-token'] === this.token], ['/api/v1/repos/issues/search', this.issues.forgejo, auth === 'token ' + this.token],
    ]
    if (pathname.startsWith('/tool/')) {
      if (auth !== 'Bearer ' + this.token) return send(401, { error: 'Wrong secret' })
      const body = JSON.parse(Buffer.concat(chunks).toString())
      this.ran.push({ path: req.url!, body })
      const say = (type: string, text: string) => { res.writeHead(200, { 'Content-Type': type }); res.end(text) }
      if (pathname === '/tool/host') return send(200, { title: `Host ${body.input.Host}`, text: `**${body.input.Host}** answers in *${body.input.Environment}*.\n\n- [ ] Look at the log` })
      if (pathname === '/tool/upper') return say('text/plain', String(body.selection ?? '').toUpperCase())
      if (pathname === '/tool/words') return say('text/markdown', `[${body.note.name}] has ${body.note.text.split(/\s+/).filter(Boolean).length} words`)
      if (pathname === '/tool/disk') return say('text/plain', '\nFilesystem  Use%\n/dev/sda1    71%\n')
      if (pathname === '/tool/data') return send(200, { load: [0.1, 0.2] })
      if (pathname === '/tool/fails') return send(500, { error: 'The disk is full' })
      if (pathname === '/tool/slow') return void setTimeout(() => say('text/plain', 'At last'), 3000)
    }
    if (pathname === '/mcp') {
      if (auth !== 'Bearer ' + this.token) return send(401, { error: 'invalid_token' })
      const a = this.mcp.handle(req.method!, req.headers, chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {})
      res.writeHead(a.status, { ...a.headers, ...(a.events ? { 'Content-Type': 'text/event-stream' } : a.json !== undefined && { 'Content-Type': 'application/json' }) })
      if (!a.events) return void res.end(a.json === undefined ? undefined : JSON.stringify(a.json))
      // In pieces that end anywhere, as it happens in a real network.
      for (const piece of a.events.join('').match(/[^]{1,50}/g)!) { res.write(piece); await new Promise(r => setImmediate(r)) }
      if (!a.open) res.end()
      return
    }
    const found = lists.find(([p]) => p === pathname)
    if (!found) return send(404, { message: 'Not found' })
    return found[2] ? send(200, found[1]) : send(401, { message: 'Bad credentials' })
  }
  /** Signs of markup count for the places, but not for the text. */
  #check(q: URLSearchParams) {
    let text = ''
    /** For each letter of the text its place among everything. */
    const at: number[] = []
    let pos = 0
    for (const p of (JSON.parse(q.get('data')!) as { annotation: { text?: string; markup?: string; interpretAs?: string }[] }).annotation) {
      const shown = p.text ?? p.interpretAs ?? ''
      for (let i = 0; i < shown.length; i++) at.push(p.text === undefined ? pos : pos + i)
      text += shown
      pos += (p.text ?? p.markup ?? '').length
    }
    at.push(pos)
    this.checked.push(text)
    const german = /\b(?:der|die|das|und|ist|nicht|ein)\b/i.test(text)
    const code = q.get('language') === 'auto' ? (q.get('preferredVariants') ?? '').split(',').find(v => v.startsWith(german ? 'de' : 'en')) ?? 'en' : q.get('language')!
    const matches = [...MISTAKES, ...(q.get('level') === 'picky' ? PICKY : [])].flatMap(([re, m]) => [...text.matchAll(re)].map(x => ({
      message: m.message, shortMessage: m.short, offset: at[x.index]!, length: at[x.index + x[0].length - 1]! + 1 - at[x.index]!, replacements: m.instead(x[0]).map(value => ({ value })),
      rule: { id: m.rule, issueType: m.type, category: { id: m.category } },
    })))
    return { software: { name: 'LanguageTool', version: 'mock' }, language: { name: code, code, detectedLanguage: { name: code, code } }, matches }
  }
}
