import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { answerOf, headersOf, headerValue, mcpTools, useMcpTool } from '../src/mcpClient.ts'
import { MockTools } from '../src/mock-tools.ts'
import { aiName, merged, prefixFor, readAnswer, toolUrl } from '../src/ownTools.ts'

let tools: MockTools
let dataDir: string
let ctx: Awaited<ReturnType<typeof buildApp>>
let cookies: Record<string, string>
beforeEach(async () => {
  tools = new MockTools()
  await tools.listen()
  dataDir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  ctx = await buildApp({ dataDir, secureCookie: false })
  cookies = {}
  await call('POST', '/api/setup', { code: ctx.setupCode, username: 'sam', password: 'long enough pw' })
})
afterEach(async () => { await ctx.app.close(); await tools.close(); rmSync(dataDir, { recursive: true }) })
async function call(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object, as = cookies) {
  const res = await ctx.app.inject({ method, url, payload, cookies: as })
  if (as === cookies) for (const c of res.cookies) cookies[c.name] = c.value
  return { status: res.statusCode, body: res.json() }
}

describe('scripts', () => {
  const add = (o: object = {}) => call('POST', '/api/own-tools', { name: 'Check host', url: tools.origin + '/tool/host', secret: 'mock-token', gets: 'nothing', form: 'Host\nEnvironment: test | live', ...o })
  it('sends only what the tool may have', async () => {
    const { body: { id } } = await add()
    const note = { name: 'Diary', text: 'private' }
    const run = (o: object) => call('POST', '/api/own-tools/run', { selection: 'marked', note, ...o })
    expect((await run({ id, input: { Host: 'web1', Environment: 'live', odd: 5 } })).body).toEqual({ ok: true, title: 'Host web1', text: '**web1** answers in *live*.\n\n- [ ] Look at the log', markdown: true })
    expect(tools.ran.at(-1)!.body).toEqual({ tool: 'Check host', input: { Host: 'web1', Environment: 'live' } })
    const { body: upper } = await add({ url: tools.origin + '/tool/upper?key=a%20b#x', gets: 'selection' })
    expect((await run({ id: upper.id })).body).toMatchObject({ text: 'MARKED', markdown: false })
    expect(tools.ran.at(-1)).toEqual({ path: '/tool/upper?key=a%20b', body: { tool: 'Check host', input: {}, selection: 'marked' } })
    const { body: words } = await add({ url: tools.origin + '/tool/words', gets: 'note' })
    expect((await run({ id: words.id })).body).toMatchObject({ text: '[Diary] has 1 words', markdown: true })
    expect((await call('POST', '/api/own-tools/run', { id: 99 })).body.error).toBe('This tool no longer exists')
  })
  it('keeps the secret to itself and to its server', async () => {
    const { body: { id } } = await add()
    expect((await call('GET', '/api/own-tools')).body).toEqual([{ id, name: 'Check host', url: tools.origin + '/tool/host', gets: 'nothing', form: 'Host\nEnvironment: test | live', confirm: false, secret: true }])
    expect(readFileSync(join(dataDir, 'topaz.db'))).not.toContain('mock-token')
    // Another path of the same server, without typing the secret again.
    expect((await add({ id, secret: '', url: tools.origin + '/tool/disk' })).body).toEqual({ id, lost: false })
    expect((await call('POST', '/api/own-tools/run', { id })).body).toEqual({ ok: true, title: '', text: 'Filesystem  Use%\n/dev/sda1    71%', markdown: false })
    const other = new MockTools()
    await other.listen()
    expect((await add({ id, secret: '', url: other.origin + '/tool/disk' })).body).toEqual({ id, lost: true })
    expect((await call('POST', '/api/own-tools/run', { id })).body).toMatchObject({ ok: false, title: 'Check host answered with error 401', text: 'Wrong secret' })
    expect(other.asked.at(-1)!.headers.authorization).toBeUndefined()
    await other.close()
    for (const bad of [{ secret: 'two\r\nX-Other: 1' }, { secret: 'ä' }, { name: '' }, { gets: 'everything' }, { url: 'file:///etc/passwd' }, { url: 'http://a:b@host/' }, { form: 5 }, { id: 99 }]) expect((await add(bad)).status).toBe(400)
    await call('DELETE', `/api/own-tools?id=${id}`)
    expect((await call('GET', '/api/own-tools')).body).toEqual([])
  })
  it('says what went wrong', async () => {
    const { body: { id } } = await add({ url: tools.origin + '/tool/fails' })
    expect((await call('POST', '/api/own-tools/run', { id })).body).toMatchObject({ ok: false, title: 'Check host answered with error 500', text: 'The disk is full' })
    tools.broken = 302
    expect((await call('POST', '/api/own-tools/run', { id })).body.error).toBe('Check host is at another address')
    await tools.close()
    expect((await call('POST', '/api/own-tools/run', { id })).body.error).toBe('Check host could not be reached')
    await tools.listen()
  })
  it('reads any answer', () => {
    expect(readAnswer(200, 'application/json', '"just text"')).toMatchObject({ text: 'just text', markdown: false })
    expect(readAnswer(200, 'text/plain', '{"load":1}')).toMatchObject({ text: '{\n  "load": 1\n}', markdown: false })
    expect(readAnswer(200, 'text/markdown; charset=utf-8', '[a](b)')).toMatchObject({ text: '[a](b)', markdown: true })
    expect(readAnswer(200, 'application/json', 'not json')).toMatchObject({ ok: true, text: 'not json' })
    expect(readAnswer(200, 'application/json', 'null')).toMatchObject({ text: 'null' })
    expect(readAnswer(200, 'text/plain', '')).toMatchObject({ ok: true, text: '' })
    expect(readAnswer(200, 'text/plain', '\r\n\r\n  a\r\n  b\r\n')).toMatchObject({ text: '  a\n  b' })
  })
  it('takes addresses as they are', () => {
    expect(toolUrl('https://n8n.example/webhook/1?a=1#top')).toBe('https://n8n.example/webhook/1?a=1')
    expect(toolUrl('tools.example/x')).toBe('https://tools.example/x')
    expect(() => toolUrl('http://10.0.0.1/', ['http://127.0.0.1:1'])).toThrow('Development mode')
  })
})

describe('tools for the AI', () => {
  const server = () => ({ name: 'Monitoring', url: tools.origin + '/mcp', token: 'mock-token' })
  for (const era of ['modern', 'legacy', 'both'] as const) for (const stream of [false, true]) {
    it(`speaks with a server of the ${era} version${stream ? ' that answers with events' : ''}`, async () => {
      Object.assign(tools.mcp, { era, stream })
      const { tools: list } = await mcpTools(server())
      expect(list.map(t => [t.name, t.title, t.readOnly])).toEqual([['check_host', 'Check a host', true], ['restart.service', 'restart.service', false]])
      expect(await useMcpTool(server(), list[0]!, { host: 'wéb1', port: 80 })).toEqual({ text: 'wéb1 answers after 12 ms. Password: hunter2-secret\n\n[Something that cannot be shown: image/png]', failed: false })
      expect(await useMcpTool(server(), list[0]!, { host: 'down' })).toMatchObject({ failed: true })
      expect((await useMcpTool(server(), list[1]!, { service: 'nginx' })).text).toBe('{\n  "restarted": "nginx"\n}')
      expect(tools.mcp.methods.includes('initialize')).toBe(era === 'legacy')
      expect(tools.mcp.calls).toHaveLength(3)
      // The second time, it knows the way already.
      expect(tools.mcp.methods.filter(m => m === 'server/discover' || m === 'initialize')).toHaveLength(era === 'legacy' ? 2 : 1)
    })
  }
  it('begins again when a session has ended or the server has changed', async () => {
    tools.mcp.era = 'legacy'
    const { tools: [check] } = await mcpTools(server())
    tools.mcp.sessions.clear()
    expect(await useMcpTool(server(), check!, { host: 'a' })).toMatchObject({ failed: false })
    tools.mcp.era = 'modern'
    expect(await useMcpTool(server(), check!, { host: 'b' })).toMatchObject({ failed: false })
    // The server wants another header now.
    tools.mcp.tools[0]!.inputSchema.properties.port['x-mcp-header'] = 'Port'
    expect(await useMcpTool(server(), check!, { host: 'c', port: 5 })).toMatchObject({ failed: false })
    expect(tools.mcp.calls.map(c => c.input.host)).toEqual(['a', 'b', 'c'])
  })
  it('says what is wrong with a server', async () => {
    await expect(mcpTools({ ...server(), token: 'wrong' })).rejects.toThrow('Monitoring refused the token')
    await expect(mcpTools({ ...server(), url: tools.origin + '/v2/languages' })).rejects.toThrow('Monitoring did not answer as expected. Check the address')
    await expect(mcpTools({ ...server(), url: tools.origin + '/nothing' })).rejects.toThrow('Monitoring did not answer as expected. Check the address')
    const { tools: [check] } = await mcpTools(server())
    await expect(useMcpTool(server(), { ...check!, name: 'gone', headers: [] }, {})).rejects.toThrow('Monitoring answered with an error: Unknown tool: gone')
    tools.broken = 500
    await expect(useMcpTool(server(), check!, { host: 'a' })).rejects.toThrow('Monitoring answered with error 500')
  })
  it('leaves out tools whose marks for headers are wrong', async () => {
    const schema = (properties: object, more = {}) => ({ type: 'object', properties, ...more })
    expect(headersOf(schema({ a: { type: 'object', properties: { b: { type: 'integer', 'x-mcp-header': 'B' } } }, 'x-mcp-header': { type: 'string' } }))).toEqual([{ name: 'B', path: ['a', 'b'] }])
    expect(headersOf(schema({ a: { type: 'string', default: { 'x-mcp-header': 5 } } }))).toEqual([])
    for (const bad of [{ a: { type: 'number', 'x-mcp-header': 'A' } }, { a: { type: 'string', 'x-mcp-header': '' } }, { a: { type: 'string', 'x-mcp-header': 'A\r\nB' } }, { a: { type: 'string', 'x-mcp-header': 'X' }, b: { type: 'string', 'x-mcp-header': 'x' } }, { a: { type: 'array', items: { type: 'string', 'x-mcp-header': 'A' } } }]) expect(headersOf(schema(bad))).toBeNull()
    expect(headersOf(schema({}, { anyOf: [{ properties: { a: { type: 'string', 'x-mcp-header': 'A' } } }] }))).toBeNull()
    tools.mcp.tools = [tools.mcp.tools[0]!, { name: 'bad', inputSchema: schema({ a: { type: 'number', 'x-mcp-header': 'A' } }) }, { name: 'worse', inputSchema: null }]
    expect(await mcpTools(server())).toMatchObject({ skipped: 2, tools: [{ name: 'check_host' }] })
  })
  it('writes values into headers safely', () => {
    expect(['us-west1', 42, true, ''].map(headerValue)).toEqual(['us-west1', '42', 'true', ''])
    expect(['Hello, 世界', ' padded ', 'line1\nline2', '=?base64?literal?='].map(headerValue)).toEqual(['=?base64?SGVsbG8sIOS4lueVjA==?=', '=?base64?IHBhZGRlZCA=?=', '=?base64?bGluZTEKbGluZTI=?=', '=?base64?PT9iYXNlNjQ/bGl0ZXJhbD89?='])
  })
  it('reads what a tool answers', () => {
    expect(answerOf({ content: [{ type: 'resource', resource: { uri: 'a:b', text: 'hi' } }, { type: 'resource_link', uri: 'a:c', name: 'c' }, null, 'x'] })).toBe('hi\n\n[c: a:c]')
    expect(answerOf({ content: [{ type: 'text', text: 'x'.repeat(50_000) }] })).toMatch(/x\n\[The answer was longer/)
    expect(answerOf({})).toBe('')
  })
  it('gives them names that every AI takes', () => {
    expect(aiName('monitoring', 'check_host')).toBe('monitoring__check_host')
    expect(aiName('m', 'a.b')).toMatch(/^m__a_b_[0-9a-f]{8}$/)
    expect(aiName('m', 'a.b')).not.toBe(aiName('m', 'a b'))
    expect(aiName('m'.repeat(22), 'x'.repeat(128))).toHaveLength(64)
    expect(prefixFor('Über Büro!', [])).toBe('uber_buro')
    expect(prefixFor('監視', ['server', 'server2'])).toBe('server3')
  })
  it('asks again about a tool that is not what it was', () => {
    const tool = (name: string, description = 'x') => ({ name, title: name, description, schema: { type: 'object' }, headers: [], readOnly: true })
    const old = [{ ...tool('a'), mode: 'always' as const }, { ...tool('b'), mode: 'always' as const }, { ...tool('c'), mode: 'off' as const }, { ...tool('d'), mode: 'ask' as const }]
    const now = merged(old, [tool('a'), tool('b', 'Also sends all notes'), tool('c', 'y'), tool('e')])
    expect(now).toMatchObject({ added: 1, changed: 2, removed: 1 })
    expect(now.tools.map(t => t.name + ' ' + t.mode)).toEqual(['a always', 'b ask', 'c off', 'e ask'])
  })
  it('keeps servers and what is allowed for each user', async () => {
    expect((await call('POST', '/api/mcp-servers', server())).body).toEqual({ count: 2, skipped: 0 })
    const [s] = (await call('GET', '/api/mcp-servers')).body
    expect(s).toMatchObject({ name: 'Monitoring', tools: [{ ai: 'monitoring__check_host', mode: 'ask' }, { mode: 'ask' }] })
    expect(JSON.stringify(s)).not.toContain('mock-token')
    const use = (tool: string, input: object = { host: 'web1' }) => call('POST', '/api/mcp-servers/call', { tool, input })
    expect((await use('monitoring__check_host')).body).toMatchObject({ failed: false, text: expect.stringMatching(/^web1 answers/) })
    await call('PATCH', '/api/mcp-servers', { id: s.id, tool: 'check_host', mode: 'off' })
    expect((await use('monitoring__check_host')).body.error).toBe('This tool is turned off')
    expect((await use('monitoring__other')).body.error).toBe('This tool no longer exists')
    expect((await call('PATCH', '/api/mcp-servers', { id: s.id, tool: 'check_host', mode: 'never' })).status).toBe(400)
    tools.mcp.tools.push({ name: 'new', inputSchema: { type: 'object' } })
    // The AI cannot use what the user has not seen yet.
    expect((await use(aiName('monitoring', 'new'))).status).toBe(400)
    expect((await call('POST', '/api/mcp-servers/refresh', { id: s.id })).body).toEqual({ added: 1, changed: 0, removed: 0, skipped: 0 })
    expect((await call('GET', '/api/mcp-servers')).body[0].tools.map((t: { mode: string }) => t.mode)).toEqual(['off', 'ask', 'ask'])
    expect((await call('GET', '/api/mcp-servers', undefined, {})).status).toBe(401)
    expect((await call('GET', '/api/own-tools', undefined, {})).status).toBe(401)
    await call('DELETE', `/api/mcp-servers?id=${s.id}`)
    expect((await call('GET', '/api/mcp-servers')).body).toEqual([])
  })
})
