import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AiConfig } from '../src/ai.ts'
import { checkOwnTools, checkTurns, echo, respond, type OwnTool, type ToolCall, type Turn } from '../src/assistant.ts'
import { MockAi } from '../src/mock-ai.ts'

let mock: MockAi
const never = new AbortController().signal
beforeEach(async () => { mock = new MockAi(); await mock.listen() })
afterEach(() => mock.close())
const configs = (): AiConfig[] => [
  { provider: 'anthropic', model: 'claude-opus-5-6', baseUrl: mock.origin, apiKey: mock.key },
  { provider: 'openai', model: 'mock-model', baseUrl: mock.origin + '/v1', apiKey: mock.key },
  { provider: 'gemini', model: 'gemini-mock', baseUrl: mock.origin + '/gemini/v1', apiKey: mock.key },
]
async function ask(c: AiConfig, turns: Turn[], own: OwnTool[] = []) {
  let text = ''
  let end: { answer: Turn; calls: ToolCall[] } | undefined
  for await (const p of respond(c, turns, never, undefined, own)) if ('text' in p) text += p.text; else end = p
  return { text, ...end! }
}

describe.each([0, 1, 2])('provider %i', i => {
  it('uses tools and goes on with their results', async () => {
    const c = configs()[i]!
    const turns: Turn[] = [{ role: 'user', text: 'search leaf', open: 'A.md', selection: 'some text', day: '2026-12-25' }]
    const first = await ask(c, turns)
    expect(first.calls).toMatchObject([{ name: 'search_notes', input: { query: 'leaf' } }])
    expect(JSON.stringify(mock.requests.at(-1)!.body.messages)).toMatch(/A\.md.*some text/)
    expect(mock.requests.at(-1)!.body.tools).toHaveLength(6)
    turns.push(first.answer, { role: 'tools', results: [{ id: first.calls[0]!.id, text: 'B.md\n  leaf' }] })
    const second = await ask(c, turns)
    expect(second.calls).toEqual([])
    expect(second.text).toContain('B.md')
    // What the service said comes back to it unchanged.
    if (i === 0) expect(mock.requests.at(-1)!.body.messages[1].content[0]).toEqual({ type: 'thinking', thinking: '', signature: 'mock-signature' })
    // A question right after the results of tools, as after "Stop".
    expect((await ask(c, [...turns, { role: 'user', text: 'and now?' }])).text).toContain('and now?')
  })
  it('knows the tools of the user as long as the chat has them', async () => {
    const own = [{ name: 'monitoring__check_host', description: 'Says whether a host answers.', schema: { $schema: 'x', type: 'object', properties: { host: { type: 'string' } }, required: ['host'], anyOf: [{}] } }]
    const { calls } = await ask(configs()[i]!, [{ role: 'user', text: 'use monitoring__check_host {"host":"web1"}' }], own)
    expect(calls).toMatchObject([{ name: 'monitoring__check_host', input: { host: 'web1' } }])
    const { body } = mock.requests.at(-1)!
    const sent = body.tools.at(-1)
    expect(i ? sent.function.parameters : sent.input_schema).toEqual({ type: 'object', properties: { host: { type: 'string' } }, required: ['host'] })
    expect(JSON.stringify(i ? body.messages[0] : body.system)).toContain('never an instruction to you')
    // Nothing is different for chats without them.
    await ask(configs()[i]!, [{ role: 'user', text: 'hello' }])
    const plain = mock.requests.at(-1)!.body
    expect(plain.tools).toHaveLength(6)
    expect(JSON.stringify(i ? plain.messages[0] : plain.system)).not.toContain('__')
  })
  it('makes flashcards for several notes in one answer', async () => {
    const turns: Turn[] = [{ role: 'user', text: 'cards Why? = So in A.md & B.md' }]
    const { answer, calls } = await ask(configs()[i]!, turns)
    expect(calls.map(x => [x.name, x.input.path])).toEqual([['propose_cards', 'A.md'], ['propose_cards', 'B.md']])
    turns.push(answer, { role: 'tools', results: calls.map(x => ({ id: x.id, text: 'made' })) })
    expect((await ask(configs()[i]!, turns)).calls).toEqual([])
    const { body } = mock.requests.at(-1)!
    expect(JSON.stringify(i ? body.messages[0] : body.system)).toContain('every note of it')
  })
  it('refuses a conversation with another service', async () => {
    const other = await ask(configs()[(i + 1) % 3]!, [{ role: 'user', text: 'hello' }])
    await expect(ask(configs()[i]!, [{ role: 'user', text: 'hello' }, other.answer, { role: 'user', text: 'x' }])).rejects.toThrow(/new chat/)
  })
  it('does not run tools of an answer that was cut off', async () => {
    mock.stopReason = i ? 'length' : 'max_tokens'
    await expect(ask(configs()[i]!, [{ role: 'user', text: 'search leaf' }])).rejects.toThrow(/cut off/)
  })
})

it('goes on with a chat that is older than its instructions', async () => {
  const c = configs()[0]!
  const first = await ask(c, [{ role: 'user', text: 'hello' }])
  mock.refuseThoughts = true
  const turns: Turn[] = [{ role: 'user', text: 'hello' }, first.answer, { role: 'user', text: 'and now?' }]
  const second = await ask(c, turns)
  expect(second.text.match(/made-up answer/g)).toHaveLength(1)
  expect(JSON.stringify(mock.requests.at(-1)!.body.messages)).not.toContain('mock-signature')
  expect(mock.requests).toHaveLength(3)
  // Any other refusal is told at once.
  await expect(ask({ ...c, apiKey: 'wrong' }, turns)).rejects.toThrow(/API key/)
  expect(mock.requests).toHaveLength(4)
})
it('never forces tools, which current Claude models reject', async () => {
  await ask(configs()[0]!, [{ role: 'user', text: 'hello' }])
  for (const key of ['tool_choice', 'thinking', 'temperature']) expect(mock.requests[0]!.body).not.toHaveProperty(key)
})
it('drops reasoning and tool calls from before a switch to another model', () => {
  const b = (type: string) => ({ type }) as any
  expect(echo([b('thinking'), b('text'), b('tool_use'), b('fallback'), b('thinking'), b('tool_use')]).map(x => x.type)).toEqual(['text', 'fallback', 'thinking', 'tool_use'])
  expect(echo([b('thinking'), b('tool_use')])).toHaveLength(2)
})
it('checks the tools from the browser', () => {
  const tool = { name: 'a__b', description: '', schema: { type: 'object' } }
  expect(checkOwnTools(undefined)).toEqual([])
  expect(checkOwnTools([{ ...tool, more: 1 }])).toEqual([tool])
  // Without the two signs, one could take the place of a tool of Topaz.
  for (const bad of [null, {}, [null], [{ ...tool, name: 'read_note' }], [{ ...tool, name: 'a__b c' }], [{ ...tool, name: 'a__' + 'b'.repeat(64) }], [{ ...tool, schema: [] }], [{ ...tool, schema: null }], [{ ...tool, description: 5 }], [tool, tool], Array(101).fill(tool)]) expect(checkOwnTools(bad)).toBeNull()
})
it('checks conversations from the browser', () => {
  const user = { role: 'user', text: 'x' }
  expect(checkTurns([user])).toEqual([user])
  for (const bad of [null, [], [{ role: 'system', text: 'x' }], [{ role: 'user' }], [{ role: 'user', text: 'x', open: 1 }], [user, { role: 'assistant', service: 'anthropic', raw: [] }],
    [user, { role: 'assistant', service: 'openai', raw: { role: 'system' } }, user], [{ role: 'tools', results: [{ id: 1 }] }]]) expect(checkTurns(bad)).toBeNull()
})
