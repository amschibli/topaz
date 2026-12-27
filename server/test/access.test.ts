import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { entryOf, wallClock } from '../src/access.ts'
import { buildApp } from '../src/app.ts'
import { MockDav } from '../src/mock-dav.ts'

const PASSWORD = 'long enough pw'
let mock: MockDav
let dataDir: string
let ctx: Awaited<ReturnType<typeof buildApp>>
let cookies: Record<string, string>
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-25T23:30:00Z') })
  mock = new MockDav()
  await mock.listen()
  mock.put('Runbooks/Web/Restart.md', 'systemctl restart nginx')
  mock.put('Runbooks/Backup.md', 'how to')
  mock.put('Private/Diary.md', 'secret')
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
const make = async (o: object = {}): Promise<string> => {
  const r = await call('POST', '/api/tokens', { name: 'web01', add: true, read: false, note: '', folder: '', days: 30, zone: 'Europe/Zurich', password: PASSWORD, ...o })
  expect(r.status, JSON.stringify(r.body)).toBe(200)
  return r.body.token
}
/** As curl does it, without any login. */
const curl = async (token: string, method: 'GET' | 'POST', url: string, body?: string) => {
  const res = await ctx.app.inject({ method, url: '/api/v1' + url, headers: { authorization: `Bearer ${token}`, ...(body !== undefined && { 'content-type': 'application/x-www-form-urlencoded' }) }, body })
  return [res.statusCode, res.body] as const
}

describe('making tokens', () => {
  it('needs the password, and shows the token only once', async () => {
    expect((await call('POST', '/api/tokens', { name: 'x', add: true, days: 30, zone: 'UTC', password: 'wrong' })).status).toBe(403)
    const token = await make()
    expect(token).toMatch(/^tpz_[\w-]{43}$/)
    const list = await call('GET', '/api/tokens')
    expect(list.body).toEqual([{ id: 1, name: 'web01', add: true, read: false, note: '', folder: '', created: Date.now(), expires: Date.now() + 30 * 86_400_000, used: null, usedFrom: null }])
    expect(JSON.stringify(list.body)).not.toContain(token)
  })
  it('checks what is asked for', async () => {
    const bad = async (o: object) => (await call('POST', '/api/tokens', { name: 'web01', add: true, days: 30, zone: 'UTC', password: PASSWORD, ...o })).status
    expect(await bad({ name: 'a\n- [ ] b' })).toBe(400)
    expect(await bad({ add: false })).toBe(400)
    expect(await bad({ note: '../x' })).toBe(400)
    expect(await bad({ note: '.obsidian/app' })).toBe(400)
    expect(await bad({ read: true, folder: 'a/../b' })).toBe(400)
    expect(await bad({ zone: 'Nowhere/Town' })).toBe(400)
    expect(await bad({ days: -1 })).toBe(400)
  })
})

describe('what a token opens', () => {
  it('nothing but its own few addresses, and a login does not open those', async () => {
    const token = await make({ read: true })
    for (const url of ['/api/tree', '/api/preferences', '/api/tokens', '/api/backup', '/api/export', '/api/passkeys']) {
      expect((await ctx.app.inject({ url, headers: { authorization: `Bearer ${token}` } })).statusCode, url).toBe(401)
      expect((await ctx.app.inject({ url, cookies: { topaz_session: token } })).statusCode, url).toBe(401)
    }
    expect((await ctx.app.inject({ url: '/api/v1/notes', cookies })).statusCode).toBe(401)
    for (const start of ['abc_', 'tpz_']) expect((await curl(start + 'x'.repeat(43), 'GET', '/'))[0]).toBe(401)
    // The rest of the app still reads JSON.
    expect((await call('PATCH', '/api/preferences', { theme: 'dark' })).status).toBe(200)
  })
  it('only what it was made for', async () => {
    const [add, read] = [await make(), await make({ add: false, read: true, folder: 'Runbooks' })]
    expect((await curl(add, 'GET', '/notes'))[0]).toBe(403)
    expect((await curl(add, 'GET', '/note?name=Diary'))[0]).toBe(403)
    expect((await curl(read, 'POST', '/add', 'x'))[0]).toBe(403)
    expect(await curl(read, 'GET', '/notes')).toEqual([200, 'Runbooks/Backup\nRunbooks/Web/Restart\n'])
    expect(await curl(read, 'GET', '/notes?q=web%20REST')).toEqual([200, 'Runbooks/Web/Restart\n'])
    expect(await curl(read, 'GET', '/note?name=restart.md')).toEqual([200, 'systemctl restart nginx'])
    expect(await curl(read, 'GET', '/note?name=Backup')).toEqual([200, 'how to'])
    for (const name of ['Diary', 'Private/Diary', 'Runbooks/../Private/Diary', '../Diary', '']) expect((await curl(read, 'GET', '/note?name=' + encodeURIComponent(name)))[0], name).toBeGreaterThanOrEqual(400)
    const all = await make({ read: true })
    expect(await curl(all, 'GET', '/note?name=Backup')).toEqual([409, 'There are several notes with this name:\nPrivate/Backup\nRunbooks/Backup\n'])
    expect(await curl(all, 'GET', '/note?name=Private/Backup')).toEqual([200, 'other'])
  })
  it('no passwords, unless they are not to be hidden', async () => {
    mock.put('Router.md', 'Address 10.0.0.1\npassword: Zk4-made-up-9Qx\n')
    const token = await make({ read: true })
    const [status, text] = await curl(token, 'GET', '/note?name=Router')
    expect([status, text]).toEqual([200, expect.stringContaining('Address 10.0.0.1')])
    expect(text).not.toContain('Zk4-made-up-9Qx')
    expect((await call('PATCH', '/api/preferences', { aiHideSecrets: false })).status).toBe(200)
    expect((await curl(token, 'GET', '/note?name=Router'))[1]).toContain('Zk4-made-up-9Qx')
  })
  it('until it ends, is removed, or all keys are', async () => {
    const [a, b, c] = [await make(), await make({ days: 0 }), await make({ days: 0 })]
    expect(await curl(a, 'GET', '/')).toEqual([200, 'Access token “web01”, valid until 2027-01-24\nMay add to the daily note\n'])
    vi.setSystemTime(Date.now() + 29 * 86_400_000)
    expect((await curl(a, 'GET', '/'))[0]).toBe(200)
    vi.setSystemTime(Date.now() + 86_400_000)
    expect((await curl(a, 'GET', '/'))[0]).toBe(401)
    cookies = {}
    await call('POST', '/api/login', { username: 'sam', password: PASSWORD })
    expect((await curl(b, 'GET', '/'))[0]).toBe(200)
    await call('DELETE', '/api/tokens?id=2')
    expect((await curl(b, 'GET', '/'))[0]).toBe(401)
    await call('POST', '/api/password', { current: PASSWORD, next: PASSWORD + '2' })
    expect((await curl(c, 'GET', '/'))[0]).toBe(200)
    expect((await call('GET', '/api/tokens')).body.find((k: { id: number }) => k.id === 3)).toMatchObject({ used: Date.now(), usedFrom: '127.0.0.1' })
    await call('POST', '/api/password', { current: PASSWORD + '2', next: PASSWORD, removeKeys: true })
    expect((await curl(c, 'GET', '/'))[0]).toBe(401)
  })
})

describe('adding', () => {
  it('starts the daily note from its template, by the clock of the user', async () => {
    mock.put('.obsidian/daily-notes.json', JSON.stringify({ folder: 'Daily', format: 'YYYY/YYYY-MM-DD', template: 'Templates/Day' }))
    mock.put('Templates/Day.md', '# {{title}} at {{time}}\n')
    const token = await make()
    // Half past midnight in Zurich, although it is still the day before in UTC.
    expect(await curl(token, 'POST', '/add', 'Disk 91% full')).toEqual([200, 'Added\n'])
    expect(mock.text('Daily/2026/2026-12-26.md')).toBe('# 2026-12-26 at 00:30\n- 00:30 web01: Disk 91% full\n')
    await curl(token, 'POST', '/add?as=task&due=2027-01-10', 'Renew certificate')
    await curl(token, 'POST', '/add?as=code&title=df%20-h', 'Filesystem  Use%\n/dev/sda1   91%\n')
    expect(mock.text('Daily/2026/2026-12-26.md')).toBe('# 2026-12-26 at 00:30\n- 00:30 web01: Disk 91% full\n- [ ] web01: Renew certificate 📅 2027-01-10\n- 00:30 web01: df -h\n\t```\n\tFilesystem  Use%\n\t/dev/sda1   91%\n\t```\n')
    // The old text is in the history.
    expect((await call('GET', '/api/versions?path=Daily/2026/2026-12-26.md')).body.length).toBeGreaterThan(0)
  })
  it('follows the own settings of the user, and stays in the one note it is made for', async () => {
    await call('PATCH', '/api/preferences', { ownFolders: true, dailyFolder: 'Log', dailyFormat: 'YYYY-MM-DD', captureTime: false })
    await curl(await make(), 'POST', '/add', 'one\ntwo')
    expect(mock.text('Log/2026-12-26.md')).toBe('- web01: one\n\ttwo\n')
    await curl(await make({ note: 'Servers/web01' }), 'POST', '/add', 'x')
    expect(mock.text('Servers/web01.md')).toBe('- web01: x\n')
  })
  it('loses nothing when many add at once, and someone else is writing', async () => {
    const token = await make()
    let n = 0
    mock.before = (method, path) => { if (method === 'PUT' && path === '2026-12-26.md' && n++ < 3) { const old = mock.text(path) ?? ''; mock.put(path, old + `elsewhere ${n}\n`) } }
    const all = await Promise.all(Array.from({ length: 12 }, (_, i) => curl(token, 'POST', '/add', `job ${i}`)))
    expect(all.map(r => r[0])).toEqual(Array(12).fill(200))
    const text = mock.text('2026-12-26.md')!
    for (let i = 0; i < 12; i++) expect(text.split(`job ${i}\n`)).toHaveLength(2)
    for (let i = 1; i <= 3; i++) expect(text).toContain(`elsewhere ${i}\n`)
  })
  it('refuses what makes no sense', async () => {
    const token = await make()
    expect((await curl(token, 'POST', '/add', ' \n\x1b[0m'))[0]).toBe(400)
    expect((await curl(token, 'POST', '/add?as=heading', 'x'))[0]).toBe(400)
    expect((await curl(token, 'POST', '/add?as=task&due=tomorrow', 'x'))[0]).toBe(400)
    expect((await curl(token, 'POST', '/add', 'x'.repeat(70_000)))[0]).toBe(413)
  })
})

it('writes entries that cannot hide or change anything else', () => {
  expect(entryOf('w', 'line', '\x1b[31mred\x1b[0m\x07 text\r\n\r\nmore  \n')).toBe('w: red text\n\nmore')
  expect(entryOf('w', 'line', 'a <!-- b %% c')).toBe('w: a \\<!-- b \\%\\% c')
  expect(entryOf('w', 'line', 'kill $$ now, $HOME')).toBe('w: kill \\$\\$ now, $HOME')
  // An open code block becomes a closed one, whatever it contains.
  expect(entryOf('w', 'line', 'x\n```sh\n````')).toBe('w:\n`````\nx\n```sh\n````\n`````')
  expect(entryOf('w', 'code', '  indented\n', { title: 'a\nb <!--' })).toBe('w: a b \\<!--\n```\n  indented\n```')
  expect(entryOf('w', 'task', 'do\nit', { due: '2027-01-01' })).toBe('[ ] w: do 📅 2027-01-01\nit')
})
it('knows the time elsewhere', () => {
  const at = (zone: string, utc: string) => { const d = wallClock(zone, new Date(utc)); return [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()] }
  expect(at('Europe/Zurich', '2026-12-31T23:05:00Z')).toEqual([2027, 1, 1, 0, 5])
  expect(at('Europe/Zurich', '2026-07-01T21:05:00Z')).toEqual([2026, 7, 1, 23, 5])
  expect(at('America/New_York', '2026-07-01T02:05:00Z')).toEqual([2026, 6, 30, 22, 5])
})
