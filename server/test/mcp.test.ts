import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildApp } from '../src/app.ts'
import { linesOf, searchNotes } from '../src/mcp.ts'
import { mcpTools, useMcpTool } from '../src/mcpClient.ts'
import { MockDav } from '../src/mock-dav.ts'

const PASSWORD = 'long enough pw'
const VERSION = '2026-07-28'
let mock: MockDav
let dataDir: string
let ctx: Awaited<ReturnType<typeof buildApp>>
let cookies: Record<string, string>
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-25T10:00:00Z') })
  mock = new MockDav()
  await mock.listen()
  mock.put('Runbooks/Web/Restart.md', '# Restart nginx\n\nsystemctl restart nginx\nDB_PASSWORD=Tr0ub4dor&3x\n')
  mock.put('Runbooks/Backup.md', 'restic backup\nof the web server')
  mock.put('Private/Diary.md', 'my nginx secret')
  mock.put('Private/Backup.md', 'other')
  dataDir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  ctx = await buildApp({ dataDir, secureCookie: true })
  cookies = {}
  await call('POST', '/api/setup', { code: ctx.setupCode, username: 'sam', password: PASSWORD })
  await call('PUT', '/api/vault', { kind: 'nextcloud', url: mock.origin, username: mock.username, password: mock.password, folder: '' })
})
afterEach(async () => { vi.useRealTimers(); await ctx.app.close(); await mock.close(); rmSync(dataDir, { recursive: true }) })
async function call(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: object) {
  const res = await ctx.app.inject({ method, url, payload, cookies })
  for (const c of res.cookies) cookies[c.name] = c.value
  return { status: res.statusCode, body: res.json() }
}
const make = async (o: object = {}): Promise<string> =>
  (await call('POST', '/api/tokens', { name: 'claude', add: false, read: true, note: '', folder: '', days: 30, zone: 'Europe/Zurich', password: PASSWORD, ...o })).body.token
type Headers = Record<string, string | undefined>
async function raw(token: string, body: unknown, headers: Headers = {}) {
  const all = { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }
  const res = await ctx.app.inject({ method: 'POST', url: '/api/mcp', body: typeof body === 'string' ? body : JSON.stringify(body), headers: Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined)) as Record<string, string> })
  return { status: res.statusCode, headers: res.headers, body: res.body && res.json() }
}
const META = { 'io.modelcontextprotocol/protocolVersion': VERSION, 'io.modelcontextprotocol/clientCapabilities': {} }
/** As the current revision wants it. */
const rpc = (token: string, method: string, params: object = {}, headers: Headers = {}) => raw(token, { jsonrpc: '2.0', id: 1, method, params: { _meta: META, ...params } }, {
  'mcp-protocol-version': VERSION, 'mcp-method': method, ...('name' in params && { 'mcp-name': String(params.name) }), ...headers,
})
const tool = async (token: string, name: string, args: object = {}): Promise<[error: boolean, text: string]> => {
  const { body } = await rpc(token, 'tools/call', { name, arguments: args })
  return [body.result.isError, body.result.content[0].text]
}

it('finds notes beyond what is kept in memory', async () => {
  for (let i = 0; i < 36; i++) mock.put(`Large/${i}.md`, 'x'.repeat(1_000_000) + ' needle')
  const token = await make({ folder: 'Large' })
  for (let i = 0; i < 2; i++) expect((await tool(token, 'search_notes', { query: 'needle' }))[1]).toMatch(/^36 notes found/)
})

describe('who gets in', () => {
  it('only those with a valid access token, and no web page', async () => {
    const token = await make()
    expect((await rpc(token, 'tools/list')).status).toBe(200)
    const wrong = await rpc('tpz_' + 'x'.repeat(43), 'tools/list')
    expect(wrong.status).toBe(401)
    expect(wrong.headers['www-authenticate']).toMatch(/^Bearer/)
    expect((await raw('', {}, { authorization: undefined })).status).toBe(401)
    // The login of the app is not a way in.
    expect((await ctx.app.inject({ method: 'POST', url: '/api/mcp', payload: { jsonrpc: '2.0', id: 1, method: 'ping' }, cookies })).statusCode).toBe(401)
    for (const origin of ['https://evil.example', 'http://localhost', 'null']) expect((await rpc(token, 'tools/list', {}, { origin })).status).toBe(403)
    await call('DELETE', '/api/tokens?id=1')
    expect((await rpc(token, 'tools/list')).status).toBe(401)
  })
  it('shows each token only the tools it may use', async () => {
    const names = async (o: object) => { const t = await make(o); return [(await rpc(t, 'tools/list')).body.result.tools.map((x: { name: string }) => x.name), t] as const }
    const [read] = await names({})
    expect(read).toEqual(['search_notes', 'list_notes', 'read_note'])
    const [add, adder] = await names({ add: true, read: false })
    expect(add).toEqual(['add_note_entry'])
    for (const name of ['search_notes', 'list_notes', 'read_note', 'nothing', '__proto__', 'constructor']) {
      const r = await rpc(adder, 'tools/call', { name, arguments: { query: 'nginx', name: 'Backup' } })
      expect([r.status, r.body.error.code], name).toEqual([400, -32602])
    }
  })
})

describe('reading', () => {
  it('stays in the folder of the token', async () => {
    const token = await make({ folder: 'Runbooks' })
    expect(await tool(token, 'list_notes')).toEqual([false, '2 notes.\n\nRunbooks/Backup (2026-12-25)\nRunbooks/Web/Restart (2026-12-25)'])
    expect((await tool(token, 'search_notes', { query: 'nginx' }))[1]).toMatch(/^1 note found\.\n\nRunbooks\/Web\/Restart /)
    expect(await tool(token, 'read_note', { name: 'Backup' })).toEqual([false, 'restic backup\nof the web server'])
    for (const name of ['Diary', 'Private/Diary', '../Private/Diary', 'Runbooks/../Private/Diary', '.obsidian/app', '']) expect((await tool(token, 'read_note', { name }))[0], name).toBe(true)
    // The folder that is asked for can only make it less.
    for (const folder of ['Private', '..', '../Private', 'Runbooks/../Private']) {
      expect(await tool(token, 'search_notes', { query: 'nginx', folder })).toEqual([false, 'No note has all these words.'])
      expect(await tool(token, 'list_notes', { folder })).toEqual([false, 'There are no notes here.'])
    }
    // Another token has looked at everything before, and nothing of that shows up here.
    const all = await make()
    expect((await tool(all, 'search_notes', { query: 'nginx' }))[1]).toContain('Private/Diary')
    expect((await tool(token, 'search_notes', { query: 'nginx' }))[1]).not.toContain('Diary')
  })
  it('finds what was read from pictures and documents, also only in the folder of the token', async () => {
    mock.put('Runbooks/Rack.jpg', 'made-up picture')
    mock.put('Runbooks/Manual.pdf', 'made-up file')
    mock.put('Private/Letter.jpg', 'made-up letter')
    const size = (path: string) => mock.files.get(path)!.body.length
    const keep = (path: string, pages: (string | null)[], bytes = size(path)) => call('PUT', '/api/file-texts', { path, etag: 'other', size: bytes, pages })
    await keep('Runbooks/Rack.jpg', ['Switch 3\npassword: Tr0ub4dor&3x'])
    await keep('Runbooks/Manual.pdf', ['The fan', 'Error 42: change the filter', null])
    await keep('Private/Letter.jpg', ['Switch to another bank'])
    const token = await make({ folder: 'Runbooks' })
    const [, found] = await tool(token, 'search_notes', { query: 'switch' })
    expect(found).toContain('Runbooks/Rack.jpg')
    expect(found).not.toContain('Letter')
    expect((await tool(token, 'search_notes', { query: '"error 42"' }))[1]).toContain('Runbooks/Manual.pdf')
    expect(await tool(token, 'read_note', { name: 'Rack.jpg' })).toEqual([false, 'Switch 3\npassword: [secret hidden]'])
    expect((await tool(token, 'read_note', { name: 'Runbooks/Manual.pdf' }))[1]).toMatch(/\[Page 2\]\nError 42.*\n\[Page 3\]\n\(This page is a picture/)
    expect((await tool(token, 'read_note', { name: 'Private/Letter.jpg' }))[0]).toBe(true)
    // Another picture took its place, or it is gone.
    mock.put('Runbooks/Rack.jpg', 'a completely different picture')
    expect((await tool(token, 'search_notes', { query: 'switch' }))[1]).toBe('No note has all these words.')
    expect(await tool(token, 'read_note', { name: 'Rack.jpg' })).toEqual([true, '“Runbooks/Rack.jpg” is a file, and no text was read from it yet'])
  })
  it('hides passwords, unless the user has turned that off', async () => {
    const token = await make()
    expect((await tool(token, 'read_note', { name: 'Restart' }))[1]).toContain('DB_PASSWORD=[secret hidden]')
    // Nor can it be guessed by searching.
    expect((await tool(token, 'search_notes', { query: 'Tr0ub4dor' }))[1]).toBe('No note has all these words.')
    expect((await tool(token, 'search_notes', { query: 'DB_PASSWORD' }))[1]).toContain('  4: DB_PASSWORD=[secret hidden]')
    await call('PATCH', '/api/preferences', { aiHideSecrets: false })
    expect((await tool(token, 'search_notes', { query: 'Tr0ub4dor' }))[1]).toContain('Tr0ub4dor&3x')
    await call('PATCH', '/api/preferences', { aiHideSecrets: true })
    expect((await tool(token, 'search_notes', { query: 'Tr0ub4dor' }))[1]).toBe('No note has all these words.')
  })
  it('reads each note only once for searching, but sees every change', async () => {
    const token = await make()
    await tool(token, 'search_notes', { query: 'x' })
    const reads: string[] = []
    mock.before = (method, path) => { if (method === 'GET') reads.push(path) }
    await tool(token, 'search_notes', { query: 'nginx' })
    expect(reads).toEqual([])
    mock.put('Private/Diary.md', 'something else')
    mock.put('New.md', 'nginx again')
    const [, text] = await tool(token, 'search_notes', { query: 'nginx' })
    expect(reads.sort()).toEqual(['New.md', 'Private/Diary.md'])
    expect(text).toContain('New (changed')
    expect(text).not.toContain('Diary')
  })
  it('says what is wrong in a way the AI can use', async () => {
    const token = await make()
    expect(await tool(token, 'read_note', { name: 'Backup' })).toEqual([true, 'There are several notes with this name:\nPrivate/Backup\nRunbooks/Backup'])
    expect(await tool(token, 'read_note', { name: 'Nope' })).toEqual([true, 'There is no note “Nope” that this access token may read'])
    expect(await tool(token, 'read_note', {})).toEqual([true, 'name is missing or invalid'])
    expect(await tool(token, 'read_note', { name: 'Restart', from_line: 0 })).toEqual([true, 'from_line must be a whole number from 1'])
    expect(await tool(token, 'search_notes', { query: ' ' })).toEqual([true, 'query is missing or invalid'])
    await mock.close()
    expect(await tool(token, 'list_notes')).toEqual([true, 'Could not reach the WebDAV server'])
    await mock.listen()
  })
  it('gives long notes in parts', () => {
    expect(linesOf('A', 'a\nb\nc', 1, 1e9)).toBe('a\nb\nc')
    expect(linesOf('A', 'a\nb\nc', 2, 1)).toBe('[Lines 2 to 2 of 3 of “A”. Go on with from_line 3]\nb')
    expect(linesOf('A', 'a\nb\nc', 3, 9)).toBe('[Lines 3 to 3 of 3 of “A”]\nc')
    expect(() => linesOf('A', 'a', 2, 1)).toThrow('has only 1 line')
    const long = Array.from({ length: 5000 }, (_, i) => `line ${i + 1} ${'x'.repeat(20)}`).join('\n')
    let from = 1
    const parts: string[] = []
    for (;;) {
      const part = linesOf('A', long, from, 1e9)
      expect(part.length).toBeLessThan(41_000)
      parts.push(part.slice(part.indexOf('\n') + 1))
      const next = /from_line (\d+)/.exec(part.split('\n')[0]!)
      if (!next) break
      from = Number(next[1])
    }
    expect(parts.join('\n')).toBe(long)
    // Even a single endless line gets an answer.
    expect(linesOf('A', 'y'.repeat(100_000) + '\nz', 1, 1e9)).toMatch(/^\[Lines 1 to 1 of 2 .*\]\ny+… \(the rest of this line is left out\)$/)
  })
  it('finds all the words, the best notes first', () => {
    const notes = [
      { name: 'A/Log', text: 'one\nnginx is slow\nBad  Gateway', modified: 1 },
      { name: 'A/Nginx', text: 'about the gateway', modified: 0 },
      { name: 'B/Other', text: 'NGINX\n' + 'x'.repeat(500) + ' bad gateway ' + 'y'.repeat(500) },
      { name: 'C', text: 'nginx' },
    ]
    const find = (q: string) => searchNotes(notes, q, 10).hits.map(h => h.split('\n')[0])
    expect(find('nginx gateway')).toEqual(['A/Nginx (changed 1970-01-01)', 'A/Log (changed 1970-01-01)', 'B/Other'])
    expect(find('"bad gateway"')).toEqual(['B/Other'])
    expect(searchNotes(notes, 'nginx', 2)).toMatchObject({ total: 4, hits: { length: 2 } })
    const line = searchNotes(notes, '"bad gateway"', 1).hits[0]!.split('\n')[1]!
    expect(line).toMatch(/^ {2}2: …x+ bad gateway y+…$/)
    expect(line.length).toBeLessThan(260)
    expect(searchNotes([{ name: 'M', text: 'a\n'.repeat(5) }], 'a', 1).hits[0]).toBe('M\n  1: a\n  2: a\n  3: a\n  … and 2 more lines')
  })
})

it('adds under the name of the token, and only at the end', async () => {
  mock.put('Log.md', 'before\n')
  const token = await make({ add: true, read: false, note: 'Log' })
  expect(await tool(token, 'add_note_entry', { text: 'Checked the <!-- backup' })).toEqual([false, 'Added to “Log”.'])
  expect(await tool(token, 'add_note_entry', { text: 'Renew it', as: 'task', due: '2027-01-10' })).toEqual([false, 'Added to “Log”.'])
  expect(mock.text('Log.md')).toBe('before\n- 11:00 claude: Checked the \\<!-- backup\n- [ ] claude: Renew it 📅 2027-01-10\n')
  expect(await tool(token, 'add_note_entry', { text: 'x', as: 'heading' })).toEqual([true, 'Use as=line, as=code or as=task'])
  expect(await tool(token, 'add_note_entry', { text: 'x', due: 'soon' })).toEqual([true, 'The date must look like 2026-12-31'])
})

describe('the protocol', () => {
  it('of today: every request says everything itself', async () => {
    const token = await make({ folder: 'Runbooks' })
    const d = await rpc(token, 'server/discover')
    expect(d.body).toMatchObject({ jsonrpc: '2.0', id: 1, result: { resultType: 'complete', supportedVersions: [VERSION, '2025-11-25', '2025-06-18'], capabilities: { tools: {} }, cacheScope: 'private' } })
    expect(d.body.result.instructions).toContain('May read the notes in “Runbooks”')
    expect(d.headers['cache-control']).toBe('no-store')
    const code = async (p: Promise<{ status: number; body: { error: { code: number } } }>) => { const r = await p; return [r.status, r.body.error.code] }
    expect(await code(rpc(token, 'resources/list'))).toEqual([404, -32601])
    expect(await code(rpc(token, 'tools/list', {}, { 'mcp-method': 'server/discover' }))).toEqual([400, -32020])
    expect(await code(rpc(token, 'tools/list', {}, { 'mcp-method': undefined }))).toEqual([400, -32020])
    expect(await code(rpc(token, 'tools/list', {}, { 'mcp-protocol-version': undefined }))).toEqual([400, -32020])
    expect(await code(rpc(token, 'tools/list', {}, { 'mcp-protocol-version': '2025-11-25' }))).toEqual([400, -32020])
    expect(await code(rpc(token, 'tools/call', { name: 'list_notes' }, { 'mcp-name': 'read_note' }))).toEqual([400, -32020])
    expect(await code(rpc(token, 'tools/list', { _meta: {} }))).toEqual([400, -32602])
    expect(await code(rpc(token, 'tools/list', { _meta: { 'io.modelcontextprotocol/protocolVersion': VERSION } }))).toEqual([400, -32602])
    expect((await rpc(token, 'tools/list', { _meta: { ...META, 'io.modelcontextprotocol/protocolVersion': '1900-01-01' } }, { 'mcp-protocol-version': '1900-01-01' })).body.error)
      .toEqual({ code: -32022, message: 'Unsupported protocol version', data: { supported: [VERSION, '2025-11-25', '2025-06-18'], requested: '1900-01-01' } })
    expect((await rpc(token, 'tools/call', { name: 'list_notes' }, { 'mcp-name': `=?base64?${btoa('list_notes')}?=` })).status).toBe(200)
  })
  it('of before, with a greeting first', async () => {
    const token = await make()
    const old = (method: string, params?: object, headers: Headers = { 'mcp-protocol-version': '2025-06-18' }) => raw(token, { jsonrpc: '2.0', id: 'a', method, params }, headers)
    const hello = await old('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '1' } }, {})
    expect(hello.body).toMatchObject({ id: 'a', result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { version: '1.0.0' } } })
    expect((await old('initialize', { protocolVersion: '2024-11-05' }, {})).body.result.protocolVersion).toBe('2025-11-25')
    expect(await raw(token, { jsonrpc: '2.0', method: 'notifications/initialized' }, { 'mcp-protocol-version': '2025-06-18' })).toMatchObject({ status: 202, body: '' })
    expect((await old('ping')).body.result).toEqual({})
    expect((await old('tools/list')).body.result.tools).toHaveLength(3)
    expect((await old('tools/call', { name: 'read_note', arguments: { name: 'Diary' } })).body.result).toEqual({ content: [{ type: 'text', text: 'my nginx secret' }], isError: false })
    expect((await old('prompts/list')).body.error.code).toBe(-32601)
    expect((await old('tools/list', {}, { 'mcp-protocol-version': '2024-11-05' })).status).toBe(400)
  })
  it('refuses what it does not understand', async () => {
    const token = await make()
    expect(await raw(token, '{')).toMatchObject({ status: 400, body: { error: { code: -32700 } } })
    for (const bad of [[], [{ jsonrpc: '2.0', id: 1, method: 'ping' }], 'x', null, { id: 1, method: 'ping' }, { jsonrpc: '2.0', id: null, method: 'ping' }, { jsonrpc: '2.0', id: 1 }, { jsonrpc: '2.0', id: 1, method: 'ping', params: [] }]) {
      expect(await raw(token, JSON.stringify(bad)), JSON.stringify(bad)).toMatchObject({ status: 400, body: { error: { code: -32600 } } })
    }
    expect((await raw(token, 'x', { 'content-type': 'text/plain' })).status).toBe(415)
    expect((await raw(token, JSON.stringify({ x: 'y'.repeat(300_000) }))).status).toBe(413)
    const get = await ctx.app.inject({ url: '/api/mcp', headers: { accept: 'text/event-stream', authorization: `Bearer ${token}` } })
    expect([get.statusCode, get.headers.allow]).toEqual([405, 'POST'])
  })
})

it('understands the part of Topaz that uses other servers', async () => {
  const server = { name: 'Topaz', url: (await ctx.app.listen({ port: 0, host: '127.0.0.1' })) + '/api/mcp', token: await make({ folder: 'Runbooks' }) }
  const { tools, skipped } = await mcpTools(server)
  expect([tools.map(t => t.name), skipped]).toEqual([['search_notes', 'list_notes', 'read_note'], 0])
  const read = tools.find(t => t.name === 'read_note')!
  expect(await useMcpTool(server, read, { name: 'Backup' })).toEqual({ text: 'restic backup\nof the web server', failed: false })
  expect(await useMcpTool(server, read, { name: 'Private/Diary' })).toMatchObject({ failed: true })
})
