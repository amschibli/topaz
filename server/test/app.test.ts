import { randomBytes } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { unzipSync, zipSync } from 'fflate'
import { writeApkg } from '../src/apkg.ts'
import { buildApp, vaultUrl } from '../src/app.ts'
import { MockAi } from '../src/mock-ai.ts'
import { MockDav } from '../src/mock-dav.ts'

let mock: MockDav
let dataDir: string
let ctx: Awaited<ReturnType<typeof buildApp>>
let cookies: Record<string, string>

beforeEach(async () => {
  mock = new MockDav()
  await mock.listen()
  mock.put('Note.md', 'hello\n')
  dataDir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  ctx = await buildApp({ dataDir, secureCookie: true })
  cookies = {}
})
afterEach(async () => {
  await ctx.app.close()
  await mock.close()
  rmSync(dataDir, { recursive: true })
})

async function call(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) {
  const res = await ctx.app.inject({ method, url, payload, cookies })
  for (const c of res.cookies) cookies[c.name] = c.value
  return { status: res.statusCode, body: res.json(), res }
}
const setup = () => call('POST', '/api/setup', { code: ctx.setupCode, username: 'sam', password: 'long enough pw' })
const connect = () => call('PUT', '/api/vault', { kind: 'nextcloud', url: mock.origin, username: mock.username, password: mock.password, folder: '' })

it('refuses what a window means for another vault or another account', async () => {
  await setup()
  await connect()
  const { username, vault } = (await call('GET', '/api/session')).body
  const save = async (path: string, meant?: string) => (await ctx.app.inject({ method: 'PUT', url: '/api/file', cookies, payload: { path, content: 'x', baseEtag: null, baseContent: '' }, headers: meant === undefined ? {} : { 'x-topaz-vault': encodeURIComponent(meant) } })).statusCode
  expect(await save('a.md', `topaz:${username}:${vault.url}`)).toBe(200)
  expect(await save('b.md', `topaz:${username}:https://elsewhere/`)).toBe(412)
  expect(await save('b.md', `topaz:eva:${vault.url}`)).toBe(412)
  expect(mock.files.has('b.md')).toBe(false)
  // Older apps and other programs do not say it.
  expect(await save('c.md')).toBe(200)
})

describe('accounts', () => {
  it('needs the setup code, and only works once', async () => {
    expect((await call('GET', '/api/session')).body.state).toBe('setup')
    expect((await call('POST', '/api/setup', { code: 'wrong', username: 'x', password: 'long enough pw' })).status).toBe(403)
    const ok = await setup()
    expect(ok.status).toBe(200)
    expect(ok.res.cookies[0]).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict' })
    expect((await call('GET', '/api/session')).body.state).toBe('ready')
    expect((await setup()).status).toBe(403)
  })
  it('logs in and out', async () => {
    await setup()
    const old = { ...cookies }
    await call('POST', '/api/logout')
    cookies = old
    expect((await call('GET', '/api/tree')).status).toBe(401)
    expect((await call('POST', '/api/login', { username: 'sam', password: 'nope' })).status).toBe(403)
    expect((await call('POST', '/api/login', { username: 'sam', password: 'long enough pw' })).status).toBe(200)
  })
  it('limits login attempts', async () => {
    for (let i = 0; i < 10; i++) await call('POST', '/api/login', { username: 'a', password: 'b' })
    expect((await call('POST', '/api/login', { username: 'a', password: 'b' })).status).toBe(429)
  })
  it('blocks every vault route without a session', async () => {
    for (const [m, u] of [['GET', '/api/tree'], ['POST', '/api/read'], ['PUT', '/api/file'],
      ['DELETE', '/api/file?path=Note.md&etag=x'], ['POST', '/api/move'], ['POST', '/api/folder'], ['PUT', '/api/vault'], ['GET', '/api/card-settings'], ['GET', '/api/vault-settings'],
      ['GET', '/api/attachment?path=a.png'], ['POST', '/api/attachment?path=a.png'], ['DELETE', '/api/attachment?path=a.png&etag=x'], ['PUT', '/api/attachment?path=a.pdf&etag=x'], ['POST', '/api/apkg/import'],
      ['POST', '/api/apkg/export'], ['GET', '/api/ai'], ['PUT', '/api/ai'], ['POST', '/api/ai/models'], ['POST', '/api/ai/paper'], ['POST', '/api/ai/paper/check'], ['POST', '/api/ai/use'], ['DELETE', '/api/ai?id=gemini'], ['POST', '/api/ai/chat'], ['GET', '/api/versions?path=Note.md'], ['POST', '/api/deleted'], ['GET', '/api/version?id=1'], ['GET', '/api/deleted'], ['GET', '/api/export'], ['POST', '/api/reviews'], ['POST', '/api/ai/cards'], ['POST', '/api/ai/improve'], ['POST', '/api/ai/summary'], ['POST', '/api/ai/minutes'], ['POST', '/api/ai/objectives'], ['GET', '/api/calendar/event?calendar=personal&id=a.ics'], ['PUT', '/api/calendar/event'], ['PUT', '/api/reminders'], ['POST', '/api/ai/embed'], ['PUT', '/api/backup/offsite'], ['DELETE', '/api/backup/offsite']] as const) {
      expect((await call(m, u, m === 'GET' || m === 'DELETE' ? undefined : {})).status, `${m} ${u}`).toBe(401)
    }
  })
})

const octets = { 'content-type': 'application/octet-stream' }
describe('attachments and Obsidian settings', () => {
  const get = (path: string, v = '') => ctx.app.inject({ url: `/api/attachment?path=${encodeURIComponent(path)}&v=${encodeURIComponent(v)}`, cookies })
  const add = (path: string, payload: Buffer) => ctx.app.inject({ method: 'POST', url: '/api/attachment?path=' + encodeURIComponent(path), payload, headers: octets, cookies })
  it('serves files safely', async () => {
    await setup(); await connect()
    mock.put('a/ü (1).png', Buffer.from([1, 2, 3]))
    const etag = mock.files.get('a/ü (1).png')!.etag
    const r = await get('a/ü (1).png', etag)
    expect([...r.rawPayload]).toEqual([1, 2, 3])
    expect(r.headers).toMatchObject({ 'content-type': 'image/png', 'x-content-type-options': 'nosniff' })
    expect(r.headers['cache-control']).toContain('immutable')
    expect(r.headers['content-security-policy']).toContain('sandbox')
    expect((await get('a/ü (1).png', '"old"')).headers['cache-control']).toContain('no-cache')
    mock.put('x.html', '<script>1</script>')
    const html = await get('x.html')
    expect(html.headers['content-type']).toBe('application/octet-stream')
    expect(html.headers['content-disposition']).toMatch(/^attachment/)
    expect((await get('gone.png')).statusCode).toBe(404)
    for (const bad of ['.obsidian/app.json', '../x.png', 'Note.md', '']) expect((await get(bad)).statusCode).toBe(400)
  })
  it('never overwrites a file', async () => {
    await setup(); await connect()
    expect((await add('new/p.png', Buffer.from('one'))).json()).toEqual({ path: 'new/p.png' })
    expect((await add('new/p.png', Buffer.from('two'))).json()).toEqual({ path: 'new/p 2.png' })
    expect((await add('new/p.png', Buffer.from('one'))).json()).toEqual({ path: 'new/p.png' })
    expect(mock.text('new/p.png')).toBe('one')
    expect((await add('x.md', Buffer.from('one'))).statusCode).toBe(400)
    expect((await add('.obsidian/x.js', Buffer.from('one'))).statusCode).toBe(400)
    expect((await add('empty.png', Buffer.from(''))).statusCode).toBe(400)
  })
  it('reads the settings of Obsidian, with its defaults', async () => {
    await setup(); await connect()
    const defaults = { attachmentFolder: '', daily: { folder: '', format: 'YYYY-MM-DD', template: '' }, templates: { folder: '', dateFormat: 'YYYY-MM-DD', timeFormat: 'HH:mm' } }
    expect((await call('GET', '/api/vault-settings')).body).toEqual(defaults)
    mock.put('.obsidian/app.json', '{"attachmentFolderPath":"./img","secret":1}')
    mock.put('.obsidian/daily-notes.json', '{"folder":"/Daily/","format":"YYYY/MM-DD"}')
    mock.put('.obsidian/templates.json', 'broken')
    expect((await call('GET', '/api/vault-settings')).body).toEqual({ ...defaults, attachmentFolder: './img', daily: { folder: 'Daily', format: 'YYYY/MM-DD', template: '' } })
  })
})

describe('flashcards and AI', () => {
  it('reads the plugin settings from the vault', async () => {
    await setup(); await connect()
    expect((await call('GET', '/api/card-settings')).body).toEqual({ settings: null })
    mock.put('.obsidian/plugins/obsidian-spaced-repetition/data.json', '{"settings":{"baseEase":230}}')
    expect((await call('GET', '/api/card-settings')).body).toEqual({ settings: { baseEase: 230 } })
  })
  it('survives a damaged deck while the notes cannot be reached', async () => {
    await setup(); await connect()
    const pictures = ['a.png', 'b.png']
    const deck = writeApkg([{ id: '1', deck: 'd', kind: 'basic', front: pictures.map(p => `<img src="${p}">`).join(''), back: 'x', schedules: [null] }], pictures.map(name => ({ name, data: randomBytes(110_000) })))
    const file = Buffer.from(zipSync(unzipSync(deck), { level: 6 }))
    // The second picture is broken, and says that it is so large that it has to be read by itself.
    for (let i = 0; (i = file.indexOf('PK\x01\x02', i)) >= 0; i += 4) if (file.toString('latin1', i + 46, i + 46 + file.readUInt16LE(i + 28)) === '1') {
      const at = file.readUInt32LE(i + 42)
      file.writeUInt32LE(100 * 1024 * 1024, i + 24)
      file.fill(0xff, at + 31 + file.readUInt16LE(at + 28), at + 41 + file.readUInt16LE(at + 28))
    }
    mock.before = method => (method === 'PUT' ? 500 : undefined)
    // A failure that nobody waits for would end the server, and the test run as well.
    const lost: unknown[] = []
    const note = (e: unknown) => lost.push(e)
    process.on('unhandledRejection', note)
    try {
      const r = await ctx.app.inject({ method: 'POST', url: '/api/apkg/import', payload: file, headers: octets, cookies })
      expect(JSON.parse(r.body.trim().split('\n').at(-1)!)).toEqual({ error: 'Something went wrong' })
      await new Promise(done => setTimeout(done, 200))
      expect(lost).toEqual([])
    } finally { process.off('unhandledRejection', note) }
  })
  it('exports and imports decks with images', async () => {
    await setup(); await connect()
    mock.put('img/a.png', Buffer.from([1, 2]))
    mock.put('Flashcards/media/a.png', 'another file')
    const notes = [{ deck: 'd', kind: 'basic', id: '1', front: 'Q<img src="a.png">', back: 'A', schedules: [null] }]
    const media = [{ name: 'a.png', path: 'img/a.png' }, { name: 'b.png', path: 'gone.png' }]
    const file = await ctx.app.inject({ method: 'POST', url: '/api/apkg/export', payload: { notes, media }, cookies })
    expect(file.statusCode).toBe(200)
    for (let twice = 0; twice < 2; twice++) {
      const r = await ctx.app.inject({ method: 'POST', url: '/api/apkg/import', payload: file.rawPayload, headers: octets, cookies })
      const lines = r.body.trim().split('\n').map(l => JSON.parse(l))
      expect(lines.at(-2).result).toMatchObject({ notes: [{ deck: 'd', back: 'A' }], media: { 'a.png': 'Flashcards/media/a 2.png' }, missingMedia: 0 })
      expect(lines.at(-1)).toEqual({ done: true })
    }
    expect(mock.text('Flashcards/media/a.png')).toBe('another file')
    // Deleting needs the current version, and never touches notes.
    const file2 = 'Flashcards/media/a.png'
    const etag = (await call('GET', '/api/tree')).body.find((e: { path: string }) => e.path === file2).etag
    expect((await call('DELETE', `/api/attachment?path=${encodeURIComponent(file2)}&etag=${encodeURIComponent('"old"')}`)).status).toBe(409)
    expect((await call('DELETE', `/api/attachment?path=N.md&etag=x`)).status).toBe(400)
    expect(mock.files.has(file2)).toBe(true)
    expect((await call('DELETE', `/api/attachment?path=${encodeURIComponent(file2)}&etag=${encodeURIComponent(etag)}`)).status).toBe(200)
    expect(mock.files.has(file2)).toBe(false)
    mock.put(file2, 'another file')
    expect([...mock.files.get('Flashcards/media/a 2.png')!.body]).toEqual([1, 2])
    expect([...mock.files.keys()].filter(p => p.includes('media'))).toHaveLength(2)
    expect((await call('POST', '/api/apkg/export', { notes: [{}] })).status).toBe(400)
  })
  it('keeps several AI services and changes between them', async () => {
    await setup()
    const claude = { provider: 'anthropic', model: 'claude-x', baseUrl: '', apiKey: 'key-a' }
    await call('PUT', '/api/ai', claude)
    await call('PUT', '/api/ai', { provider: 'gemini', model: 'gemini-x', baseUrl: 'https://elsewhere.example', apiKey: 'key-g' })
    const state = async () => { const { body } = await call('GET', '/api/ai'); return [body.ai?.id, body.saved.map((s: { id: string }) => s.id)] }
    expect(await state()).toEqual(['gemini', ['anthropic', 'gemini']])
    expect((await call('GET', '/api/ai')).body.ai.baseUrl).toBe('')
    expect((await call('POST', '/api/ai/use', { id: 'anthropic' })).status).toBe(200)
    expect(await state()).toEqual(['anthropic', ['anthropic', 'gemini']])
    // Changing the model keeps the saved key, also of the one not in use.
    expect((await call('PUT', '/api/ai', { provider: 'gemini', model: 'gemini-y', apiKey: '' })).status).toBe(200)
    expect((await call('POST', '/api/ai/use', { id: 'ollama' })).status).toBe(404)
    await call('DELETE', '/api/ai?id=gemini')
    expect(await state()).toEqual([undefined, ['anthropic']])
    expect((await call('PUT', '/api/ai', { provider: 'gemini', model: 'gemini-y', apiKey: '' })).status).toBe(400)
  })
  it('keeps several servers of one\'s own by name', async () => {
    await setup()
    const laptop = new MockAi(), home = new MockAi()
    await laptop.listen(); await home.listen()
    const add = (name: string, ai: MockAi, more = {}) => call('PUT', '/api/ai', { provider: 'openai', name, model: 'mock-model', baseUrl: ai.origin + '/v1/', apiKey: ai.key, ...more })
    await call('PUT', '/api/ai', { provider: 'anthropic', model: 'claude-x', baseUrl: '', apiKey: 'key-a' })
    const { id: first } = (await add('Lemonade', laptop)).body
    const { id: second } = (await add('Homelab', home)).body
    const state = async () => { const { body } = await call('GET', '/api/ai'); return [body.ai?.name, body.saved.map((s: { name: string; provider: string }) => s.name || s.provider)] }
    expect(await state()).toEqual(['Homelab', ['anthropic', 'Homelab', 'Lemonade']])
    expect((await call('GET', '/api/ai')).body.ai).toEqual({ id: second, name: 'Homelab', provider: 'openai', model: 'mock-model', baseUrl: home.origin + '/v1', hasKey: true })
    // A new name keeps the key, a new address does not.
    expect((await add('Laptop', laptop, { id: first, apiKey: '' })).body).toEqual({ id: first })
    expect(await state()).toEqual(['Laptop', ['anthropic', 'Homelab', 'Laptop']])
    expect((await call('POST', '/api/ai/models', { id: first, name: 'Laptop', provider: 'openai', model: '', baseUrl: home.origin + '/v1', apiKey: '' })).status).toBe(502)
    await call('POST', '/api/ai/use', { id: second })
    const ask = () => ctx.app.inject({ method: 'POST', url: '/api/ai/chat', payload: { messages: [{ role: 'user', content: 'Why?' }], context: { front: 'Q', back: 'A', note: 'N', title: 'T' } }, cookies })
    expect((await ask()).body).toContain('"done":true')
    expect([laptop, home].map(m => m.requests.filter(r => r.path.endsWith('/chat/completions')).length)).toEqual([0, 1])
    // The other one goes on working when one is switched off, and the message says which one it is.
    await home.close()
    expect((await ask()).body).toContain('Homelab could not be reached. Is it running')
    await call('POST', '/api/ai/use', { id: first })
    expect((await ask()).body).toContain('"done":true')
    for (const [bad, status] of [[{ name: '' }, 400], [{ name: ' ' }, 400], [{ id: 'own-unknown' }, 404], [{ id: 'anthropic' }, 404], [{ baseUrl: '' }, 400]] as const) expect((await add('x', laptop, bad)).status, JSON.stringify(bad)).toBe(status)
    await call('DELETE', '/api/ai?id=' + first)
    expect(await state()).toEqual([undefined, ['anthropic', 'Homelab']])
    await laptop.close()
  })
  it('keeps the AI key secret and never sends it to another address', async () => {
    await setup()
    const ai = new MockAi()
    const other = new MockAi()
    await ai.listen(); await other.listen()
    const config = { provider: 'openai', model: 'mock-model', baseUrl: ai.origin + '/v1', apiKey: ai.key }
    expect((await call('PUT', '/api/ai', config)).status).toBe(200)
    expect((await call('GET', '/api/ai')).body.ai).toEqual({ id: 'openai', name: '', provider: 'openai', model: 'mock-model', baseUrl: ai.origin + '/v1', hasKey: true })
    for (const f of readdirSync(dataDir)) expect(readFileSync(join(dataDir, f)).includes(ai.key)).toBe(false)
    expect((await call('POST', '/api/ai/models', { ...config, apiKey: '' })).body.models).toEqual(['mock-model'])
    expect((await call('POST', '/api/ai/models', { ...config, baseUrl: other.origin + '/v1', apiKey: '' })).status).toBe(502)

    const messages = [{ role: 'user', content: 'Why?' }]
    const r = await ctx.app.inject({ method: 'POST', url: '/api/ai/chat', payload: { messages, context: { front: 'Q', back: 'A', note: 'N', title: 'T' } }, cookies })
    const lines = r.body.trim().split('\n').map(l => JSON.parse(l))
    expect(lines.at(-1)).toEqual({ done: true })
    expect(lines.map(l => l.text ?? '').join('')).toContain('Why?')
    expect((await call('POST', '/api/ai/chat', { messages: [{ role: 'system', content: 'x' }], context: {} })).status).toBe(400)
    await ai.close(); await other.close()
  })
})

describe('vault', () => {
  it('checks the connection and never stores the password in plain text', async () => {
    await setup()
    const bad = await call('PUT', '/api/vault', { kind: 'nextcloud', url: mock.origin, username: 'demo', password: 'bad' })
    expect(bad.status).toBe(502)
    expect((await connect()).status).toBe(200)
    for (const f of readdirSync(dataDir)) expect(readFileSync(join(dataDir, f)).includes(mock.password)).toBe(false)
    expect(JSON.stringify((await call('GET', '/api/session')).body)).not.toContain(mock.password)
  })
  it('reads, saves and reports conflicts', async () => {
    await setup(); await connect()
    const base = (await call('POST', '/api/read', { paths: ['Note.md'] })).body[0]
    mock.put('Note.md', 'theirs\n')
    const r = await call('PUT', '/api/file', { path: 'Note.md', content: 'mine\n', baseEtag: base.etag, baseContent: base.content })
    expect(r.body).toMatchObject({ status: 'conflict', content: 'theirs\n' })
    expect(mock.text(r.body.conflictPath)).toBe('mine\n')
  })
  it('does not create or rename over existing notes', async () => {
    await setup(); await connect()
    mock.put('Other.md', 'other')
    const r = await call('PUT', '/api/file', { path: 'Note.md', content: 'new', baseEtag: null, baseContent: '' })
    expect(r.body).toMatchObject({ status: 'conflict', content: 'hello\n' })
    expect((await call('POST', '/api/move', { from: 'Note.md', to: 'Other.md' })).status).toBe(409)
    expect(mock.text('Other.md')).toBe('other')
  })
  it('rejects paths outside the vault', async () => {
    await setup(); await connect()
    for (const p of ['../x.md', 'a/../../x.md', '.obsidian/x.md', '/x.md', 'a//x.md', 'x.json']) {
      expect((await call('POST', '/api/read', { paths: [p] })).status, p).toBe(400)
    }
  })
  it('cannot be reconnected when locked for development', async () => {
    await ctx.app.close()
    ctx = await buildApp({ dataDir, secureCookie: false, lockVault: true })
    await setup()
    expect((await connect()).status).toBe(403)
  })
  it('builds vault addresses', () => {
    expect(vaultUrl('nextcloud', 'https://c.example/', 'a b', '/My Notes/')).toBe('https://c.example/remote.php/dav/files/a%20b/My%20Notes/')
    expect(vaultUrl('nextcloud', 'https://c.example/remote.php/dav/files/id', 'mail', '')).toBe('https://c.example/remote.php/dav/files/id/')
    expect(vaultUrl('webdav', 'https://d.example/dav', 'x', 'v')).toBe('https://d.example/dav/v/')
    expect(() => vaultUrl('webdav', 'https://d.example', 'x', '../y')).toThrow()
  })
})
