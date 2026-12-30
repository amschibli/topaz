/** What the security check of December 2026 found, so that it does not come back. */
import { scryptSync } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32, deflateRawSync } from 'node:zlib'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readApkg } from '../src/apkg.ts'
import { buildApp } from '../src/app.ts'
import { mediaType } from '../src/attachments.ts'
import { LocalVault } from '../src/localVault.ts'
import { MockDav } from '../src/mock-dav.ts'
import { Store } from '../src/store.ts'

const PASSWORD = 'long enough pw'

/** A zip file. Data that is in it more than once is only compressed once, or this would take most of the time. */
function zip(files: Record<string, Uint8Array>): Buffer {
  const packed = new Map<Uint8Array, { data: Buffer; crc: number }>()
  const parts: Buffer[] = []
  const index: Buffer[] = []
  let at = 0
  for (const [name, data] of Object.entries(files)) {
    if (!packed.has(data)) packed.set(data, { data: deflateRawSync(data), crc: crc32(data) })
    const p = packed.get(data)!
    const about = Buffer.alloc(26)
    about.writeUInt16LE(20, 0)
    about.writeUInt16LE(8, 4)
    about.writeUInt32LE(p.crc, 10)
    about.writeUInt32LE(p.data.length, 14)
    about.writeUInt32LE(data.length, 18)
    about.writeUInt16LE(name.length, 22)
    const place = Buffer.alloc(14)
    place.writeUInt32LE(at, 10)
    const local = Buffer.concat([Buffer.from('PK\x03\x04'), about, Buffer.from(name), p.data])
    index.push(Buffer.concat([Buffer.from('PK\x01\x02'), Buffer.from([20, 0]), about, place, Buffer.from(name)]))
    parts.push(local)
    at += local.length
  }
  const all = Buffer.concat(index)
  const end = Buffer.alloc(18)
  end.writeUInt16LE(index.length, 4)
  end.writeUInt16LE(index.length, 6)
  end.writeUInt32LE(all.length, 8)
  end.writeUInt32LE(at, 12)
  return Buffer.concat([...parts, all, Buffer.from('PK\x05\x06'), end])
}
let mock: MockDav
let dir: string
let ctx: Awaited<ReturnType<typeof buildApp>>
let cookies: Record<string, string>
async function call(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: object | string, headers: Record<string, string> = {}, as = cookies) {
  const res = await ctx.app.inject({ method, url, payload, cookies: as, headers })
  if (as === cookies) for (const c of res.cookies) cookies[c.name] = c.value
  return { status: res.statusCode, body: res.headers['content-type']?.includes('json') ? res.json() : res.rawPayload, headers: res.headers }
}
beforeEach(async () => {
  mock = new MockDav()
  await mock.listen()
  mock.put('Note.md', 'private')
  dir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  ctx = await buildApp({ dataDir: dir, secureCookie: true })
  cookies = {}
  await call('POST', '/api/setup', { code: ctx.setupCode, username: 'sam', password: PASSWORD })
  await call('PUT', '/api/vault', { kind: 'nextcloud', url: mock.origin, username: mock.username, password: mock.password, folder: '' })
})
afterEach(async () => { await ctx.app.close(); await mock.close(); rmSync(dir, { recursive: true }) })

describe('without a login', () => {
  it('every address is closed that is not meant to be open', async () => {
    const srcDir = join(import.meta.dirname, '../src')
    const source = readdirSync(srcDir).filter(f => f.endsWith('.ts') && !/^(?:mock-|main|dev)/.test(f)).map(f => readFileSync(join(srcDir, f), 'utf8')).join('\n')
    const routes = [...source.matchAll(/app\.(get|post|put|patch|delete)(?:<.*>)?\('(\/api[^']*)'/g)].map(m => [m[1]!.toUpperCase(), m[2]!] as const)
    expect(routes.length).toBeGreaterThan(80)
    const open: string[] = []
    for (const [method, url] of routes) if ((await call(method as 'GET', url, method === 'GET' ? undefined : {}, {}, {})).status !== 401) open.push(url)
    expect([...new Set(open)].sort()).toEqual(['/api/invite', '/api/login', '/api/login/passkey', '/api/login/passkey/options', '/api/logout', '/api/session', '/api/setup', '/api/shared', '/api/shared/deck', '/api/shared/file'])
    // Those for people with a link give nothing without one.
    for (const secret of ['', 'Bearer ', 'Bearer made-up-made-up-made-up-made-up']) {
      for (const url of ['/api/shared', '/api/shared/deck', '/api/shared/file?target=a.png', '/api/invite']) expect((await call('GET', url, undefined, { authorization: secret }, {})).status).toBe(404)
      expect((await call('POST', '/api/invite', { username: 'new', password: PASSWORD }, { authorization: secret }, {})).status).toBe(404)
    }
  })
  it('refuses a large file before it is sent', async () => {
    await ctx.app.listen({ port: 0, host: '127.0.0.1' })
    const { port } = ctx.app.server.address() as { port: number }
    for (const url of ['/api/attachment?path=a.png', '/api/apkg/import']) {
      const answer = await new Promise<string>(resolve => {
        const s = connect(port, '127.0.0.1', () => s.write(`POST ${url} HTTP/1.1\r\nHost: x\r\nContent-Type: application/octet-stream\r\nContent-Length: 190000000\r\n\r\n`))
        s.once('data', d => { resolve(d.toString()); s.destroy() })
      })
      expect(answer).toMatch(/^HTTP\/1\.1 401 /)
    }
    expect((await call('POST', '/api/login', { username: 'sam', password: 'x'.repeat(100_000) }, {}, {})).status).toBe(413)
  })
})

it('refuses changes that another website asks for', async () => {
  for (const from of ['same-site', 'cross-site']) {
    for (const [method, url] of [['POST', '/api/logout-others'], ['POST', '/api/backup'], ['POST', '/api/logout'], ['PUT', '/api/file'], ['DELETE', '/api/tokens?id=1']] as const) {
      expect(await call(method, url, undefined, { 'sec-fetch-site': from })).toMatchObject({ status: 403, body: { error: 'This request came from another website' } })
    }
  }
  for (const from of ['same-origin', 'none']) expect((await call('POST', '/api/logout-others', undefined, { 'sec-fetch-site': from })).status).toBe(200)
  expect((await call('GET', '/api/tree', undefined, { 'sec-fetch-site': 'same-site' })).status).toBe(200)
  const { headers } = await call('GET', '/api/session')
  expect(headers['cross-origin-resource-policy']).toBe('same-origin')
  expect(headers['content-security-policy']).toContain("form-action 'self'")
})

it('says after a new password where encrypted copies still go', async () => {
  expect((await call('POST', '/api/password', { current: PASSWORD, next: PASSWORD + '2', removeKeys: true })).body).toEqual({ ok: true, copies: null })
  await call('PUT', '/api/backup/offsite', { kind: 'same', folder: '.copies', passphrase: 'made-up passphrase', keep: 3, every: 1, accountPassword: PASSWORD + '2' })
  expect((await call('POST', '/api/password', { current: PASSWORD + '2', next: PASSWORD })).body.copies).toBe(mock.baseUrl + '.copies/')
})

it('in development, copies go nowhere but to the test notes', async () => {
  const dev = await buildApp({ dataDir: join(dir, 'dev'), secureCookie: true, lockVault: true })
  const user = await dev.store.createUser('demo', PASSWORD)
  dev.store.setVault(user.id, { baseUrl: mock.baseUrl, username: mock.username, password: mock.password })
  const login = await dev.app.inject({ method: 'POST', url: '/api/login', payload: { username: 'demo', password: PASSWORD } })
  const put = async (more: object) => (await dev.app.inject({
    method: 'PUT', url: '/api/backup/offsite', cookies: { [login.cookies[0]!.name]: login.cookies[0]!.value },
    payload: { folder: '.copies', passphrase: 'made-up passphrase', keep: 3, every: 1, accountPassword: PASSWORD, ...more },
  })).statusCode
  expect(await put({ kind: 'webdav', url: 'http://192.0.2.1/', username: 'a', password: 'b' })).toBe(403)
  expect(await put({ kind: 'same' })).toBe(200)
  await dev.app.close()
})

it('still knows passwords from before, and stores new ones with more work', async () => {
  const salt = Buffer.alloc(16, 7)
  const read = () => { const db = new DatabaseSync(join(dir, 'topaz.db')); try { return (db.prepare('SELECT password FROM users').get() as { password: string }).password } finally { db.close() } }
  expect(read()).toMatch(/^scrypt:15:8:3:[0-9a-f]{32}:[0-9a-f]{128}$/)
  const db = new DatabaseSync(join(dir, 'topaz.db'))
  db.prepare('UPDATE users SET password = ?').run(`${salt.toString('hex')}:${scryptSync('an old password', salt, 64).toString('hex')}`)
  db.close()
  const login = async (username: string, password: string) => (await call('POST', '/api/login', { username, password }, {}, {})).status
  expect(await login('sam', 'an old password')).toBe(200)
  expect(await login('sam', 'an old passwore')).toBe(403)
  expect(await login('nobody', 'an old password')).toBe(403)
  await call('POST', '/api/password', { current: 'an old password', next: PASSWORD })
  expect(read()).toMatch(/^scrypt:15:/)
  expect(await login('sam', PASSWORD)).toBe(200)
  const empty = new Store(join(dir, 'empty'))
  expect(await empty.verifyUser('sam', PASSWORD)).toBeNull()
  empty.close()
})

it('leaves out names that lead out of the folder', async () => {
  mock.spoil = (_path, body) => body.replace('</d:multistatus>', ['a%2F..%2F..%2Fevil.md', '..%2Fevil.md', '..%5C..%5Cevil.md', 'a%2F%2Fb.md', 'a%2F.%2Fc.md'].map(name =>
    `<d:response><d:href>/remote.php/dav/files/demo/${name}</d:href><d:propstat><d:prop><d:getetag>"1"</d:getetag><d:resourcetype/></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`).join('') + '</d:multistatus>')
  expect((await call('GET', '/api/tree')).body.map((e: { path: string }) => e.path)).toEqual(['Note.md'])
})

it('does not treat prototype names or extensionless names as inline media types', () => {
  for (const name of ['constructor', 'foo.constructor', 'toString', 'svg', 'dir/png', 'mp4']) expect(mediaType(name), name).toBeNull()
  expect(mediaType('photo.png')).toBe('image/png')
})

it('refuses symlinks in local vaults', async () => {
  const outside = join(dir, 'outside.md')
  writeFileSync(outside, 'secret')
  const vaultDir = join(dir, 'local-vault')
  LocalVault.create(vaultDir)
  symlinkSync(outside, join(vaultDir, 'link.md'))
  const local = new LocalVault('local://test/', vaultDir)
  await expect(local.read('link.md')).rejects.toThrow(/does not allow/)
  await expect(local.stream('link.md')).rejects.toThrow(/does not allow/)
  await expect(local.write('link.md', 'x', null)).rejects.toThrow(/does not allow/)
})

describe('harmful Anki decks', () => {
  const NOTES = "CREATE TABLE notes (id, guid, mid, flds); INSERT INTO notes VALUES (1, 'g', 1, 'q' || char(31) || 'a');"
  function deck(notes: string, files: Record<string, Uint8Array> = {}, media: Record<string, string> = {}): Uint8Array {
    const path = join(dir, 'deck.db')
    rmSync(path, { force: true })
    const db = new DatabaseSync(path)
    db.exec(`CREATE TABLE col (crt, ver, models, decks); CREATE TABLE cards (nid, did, odid, ord, type, due, odue, ivl, factor); INSERT INTO cards VALUES (1, 1, 0, 0, 0, 0, 0, 0, 0);
      INSERT INTO col VALUES (0, 11, '{"1":{"type":0,"flds":[{"name":"Front"},{"name":"Back"}],"tmpls":[{"ord":0,"qfmt":"{{Front}}"}]}}', '{"1":{"name":"D"}}'); ${notes}`)
    db.close()
    return zip({ 'collection.anki2': readFileSync(path), media: Buffer.from(JSON.stringify(media)), ...files })
  }
  it('are refused if reading them would never end', () => {
    expect(readApkg(deck(NOTES)).notes).toHaveLength(1)
    const endless = 'WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c) SELECT x AS id, 1 AS mid, 1 AS flds FROM c WHERE x < 0'
    expect(() => readApkg(deck(`CREATE VIEW notes AS ${endless}`))).toThrow('could not be read')
    // The kind that is written down can be wrong. What counts is what the database makes of it.
    expect(() => readApkg(deck(`${NOTES} CREATE VIEW other AS ${endless};`))).toThrow('could not be read')
    expect(() => readApkg(deck("CREATE TABLE notes (id, guid, mid, flds AS (hex(zeroblob(100000000)))); INSERT INTO notes VALUES (1, 'g', 1);"))).toThrow('could not be read')
  })
  it('cannot fill the memory', () => {
    const zeros = new Uint8Array(90 * 2 ** 20)
    const names = Array.from({ length: 12 }, (_, i) => `f${i}.png`)
    const file = deck(NOTES, { 0: zeros, ...Object.fromEntries(names.slice(1).map((_, i) => [i + 1, zeros])) }, Object.fromEntries(names.map((n, i) => [i, n])))
    expect(file.length).toBeLessThan(2 ** 21)
    const { files } = readApkg(file)
    // One after the other, and not more than all of them may be together.
    const some = files(names.slice(0, 3))
    expect([...some].map(f => f.data.length)).toEqual([zeros.length, zeros.length, zeros.length])
    expect(() => files(names).next()).toThrow('This deck is too large')
  })
  it('are read quickly if a picture has no end', () => {
    const from = performance.now()
    readApkg(deck("CREATE TABLE notes (id, guid, mid, flds); INSERT INTO notes VALUES (1, 'g', 1, replace(hex(zeroblob(100000)), '00', '<img src') || replace(hex(zeroblob(100000)), '00', '[sound:'));"))
    expect(performance.now() - from).toBeLessThan(2500)
  })
})
