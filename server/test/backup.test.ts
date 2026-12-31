import { unzipSync } from 'fflate'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { buildApp } from '../src/app.ts'
import { checkZip } from '../src/backup.ts'
import { unlock } from '../src/age.ts'
import { LocalVault } from '../src/localVault.ts'
import { MockDav } from '../src/mock-dav.ts'
import { copiesIn, partNames, sendCopy } from '../src/offsite.ts'
import { Store } from '../src/store.ts'
import { WebDav } from '../src/webdav.ts'

const PASSWORD = 'long enough pw'
const HOUR = 3600_000
let mock: MockDav
let dir: string
let ctx: Awaited<ReturnType<typeof buildApp>>
let cookies: Record<string, string>
const NOISE = Buffer.from(Array.from({ length: 300_000 }, (_, i) => (i * 7919) % 251))
beforeEach(async () => {
  mock = new MockDav()
  await mock.listen()
  mock.put('Note.md', 'one\n'.repeat(5000))
  mock.put('Sub/Käse & Co.md', '')
  mock.put('Sub/picture.png', NOISE)
  mock.put('empty.bin', '')
  dir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  ctx = await buildApp({ dataDir: join(dir, 'data'), secureCookie: true, backup: { keep: 3 } })
  cookies = {}
  await call('POST', '/api/setup', { code: ctx.setupCode, username: 'sam', password: PASSWORD })
  await call('PUT', '/api/vault', { kind: 'nextcloud', url: mock.origin, username: mock.username, password: mock.password, folder: '' })
})
afterEach(async () => { await ctx.app.close(); await mock.close(); rmSync(dir, { recursive: true }) })
async function call(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: object, app = ctx.app) {
  const res = await app.inject({ method, url, payload, cookies })
  for (const c of res.cookies) cookies[c.name] = c.value
  return { status: res.statusCode, body: res.json() }
}
const status = async () => (await call('GET', '/api/backup')).body
const place = () => join(dir, 'data/backups')
const names = () => readdirSync(place()).sort()

it('makes a backup from which everything can be brought back', async () => {
  expect(await status()).toEqual({ on: true, running: false, last: null, kept: 0, problem: null, offsite: null, whole: 'always' })
  await ctx.backups.run(new Date(2026, 11, 26, 3))
  expect(names()).toEqual(['2026-12-26'])
  const files = join(place(), '2026-12-26')
  expect(await status()).toEqual({ on: true, running: false, last: { at: new Date(2026, 11, 26, 3).getTime(), notes: 2, others: 2, bytes: expect.any(Number) }, kept: 1, problem: null, offsite: null, whole: 'always' })
  for (const f of readdirSync(files)) expect(statSync(join(files, f)).mode & 0o077, f).toBe(0)
  const zip = unzipSync(readFileSync(join(files, 'vault-1.zip')))
  expect(Object.keys(zip).sort()).toEqual(['Note.md', 'Sub/Käse & Co.md', 'Sub/picture.png', 'empty.bin'])
  expect(Buffer.from(zip['Sub/picture.png']!).equals(NOISE)).toBe(true)

  // On a new server: only these two files, as the README says.
  const restored = join(dir, 'restored')
  mkdirSync(restored)
  for (const f of ['topaz.db', 'secret.key']) cpSync(join(files, f), join(restored, f))
  const other = await buildApp({ dataDir: restored, secureCookie: true })
  try {
    // Old logins are not in it. The password is, and the connection to the vault works.
    expect((await call('GET', '/api/tree', undefined, other.app)).status).toBe(401)
    expect((await call('POST', '/api/login', { username: 'sam', password: PASSWORD }, other.app)).status).toBe(200)
    expect((await call('POST', '/api/read', { paths: ['Note.md'] }, other.app)).body[0].content).toBe('one\n'.repeat(5000))
  } finally { await other.app.close() }
})
it('leaves out images, or everything, if the user wants that', async () => {
  await call('PATCH', '/api/preferences', { backup: 'notes' })
  await ctx.backups.run(new Date(2026, 11, 26, 3))
  expect((await status()).last).toMatchObject({ notes: 2, others: 0 })
  await call('PATCH', '/api/preferences', { backup: 'off' })
  expect(ctx.backups.due(new Date(2027, 0, 26, 3))).toBe(false)
})
it('starts the list again if a folder is moved meanwhile', async () => {
  const look = WebDav.prototype.look
  let moved = false
  const spy = vi.spyOn(WebDav.prototype, 'look').mockImplementation(async function (this: WebDav, folder, depth) {
    if (folder === 'Sub' && !moved) { moved = true; await this.move('Sub', 'Elsewhere') }
    return look.call(this, folder, depth)
  })
  try { await ctx.backups.run(new Date(2026, 11, 26, 3)) } finally { spy.mockRestore() }
  expect(moved).toBe(true)
  expect((await status()).problem).toBeNull()
  expect(Object.keys(unzipSync(readFileSync(join(place(), '2026-12-26/vault-1.zip')))).sort()).toEqual(['Elsewhere/Käse & Co.md', 'Elsewhere/picture.png', 'Note.md', 'empty.bin'])
})
it('keeps some days and removes nothing else', async () => {
  for (let day = 20; day <= 24; day++) await ctx.backups.run(new Date(2026, 11, day, 3))
  mkdirSync(join(place(), 'my own folder'))
  await ctx.backups.run(new Date(2026, 11, 24, 15))
  expect(names()).toEqual(['2026-12-22', '2026-12-23', '2026-12-24', 'my own folder'])
  expect((await status()).last.at).toBe(new Date(2026, 11, 24, 15).getTime())
})
it('keeps the last good one when something fails, tells why, and tries again', async () => {
  await ctx.backups.run(new Date(2026, 11, 24, 3))
  const night = new Date(2026, 11, 25, 3)
  expect(ctx.backups.due(night)).toBe(true)
  await mock.close()
  await expect(ctx.backups.run(night)).rejects.toThrow()
  expect(names()).toEqual(['2026-12-24'])
  expect(await status()).toMatchObject({ kept: 1, problem: 'Could not reach the WebDAV server' })
  expect(ctx.backups.due(new Date(night.getTime() + HOUR / 2))).toBe(false)
  expect(ctx.backups.due(new Date(night.getTime() + HOUR))).toBe(true)
  mock = new MockDav()
  await mock.listen()
})
it('goes on for the others if one vault fails, and keeps the last good notes of that one', async () => {
  const { id } = await ctx.store.createUser('eva', 'a-long-password')
  const vaults = join(dir, 'eva')
  mkdirSync(vaults)
  writeFileSync(join(vaults, 'Eva.md'), 'hers')
  const open = ctx.store.openVault.bind(ctx.store)
  let broken = false
  vi.spyOn(ctx.store, 'vaultUsers').mockReturnValue([1, id])
  vi.spyOn(ctx.store, 'openVault').mockImplementation(user => (user === id ? (broken ? new WebDav({ baseUrl: 'http://127.0.0.1:9/', username: 'x', password: 'x' }) : new LocalVault('topaz:eva', vaults)) : open(user)))
  const day = (n: number, hour = 3) => new Date(2026, 11, n, hour)
  await ctx.backups.run(day(20))
  broken = true
  for (let n = 21; n <= 25; n++) await ctx.backups.run(day(n))
  // Hers would be gone by now, because only three days are kept.
  expect(names()).toEqual(['2026-12-23', '2026-12-24', '2026-12-25'])
  expect(Object.keys(unzipSync(readFileSync(join(place(), `2026-12-25/vault-${id}.zip`))))).toEqual(['Eva.md'])
  expect(ctx.backups.status(id)).toMatchObject({ kept: 1, last: { at: day(20).getTime(), notes: 1 }, problem: 'Could not reach the WebDAV server' })
  expect(await status()).toMatchObject({ kept: 3, last: { at: day(25).getTime() }, problem: null })
  // It tries again some times, but not all day.
  expect([ctx.backups.due(new Date(day(25).getTime() + HOUR / 2)), ctx.backups.due(day(25, 4))]).toEqual([false, true])
  await ctx.backups.run(day(25, 4))
  await ctx.backups.run(day(25, 5))
  expect(ctx.backups.due(day(25, 9))).toBe(false)
  broken = false
  await ctx.backups.run(day(26))
  expect(ctx.backups.status(id)).toMatchObject({ last: { at: day(26).getTime() }, problem: null })
})
it('goes on without a file that nobody can read, and says so', async () => {
  mock.before = (method, path) => (method === 'GET' && path.includes('picture') ? 403 : undefined)
  await ctx.backups.run(new Date(2026, 11, 26, 3))
  expect(await status()).toMatchObject({ last: { notes: 2, others: 1 }, problem: 'This file could not be read and is missing in the backup: Sub/picture.png' })
  mock.before = method => (method === 'GET' ? 403 : undefined)
  await expect(ctx.backups.run(new Date(2026, 11, 27, 3))).rejects.toThrow()
  expect(names()).toEqual(['2026-12-26'])
})
it('says which files are missing because of their names', async () => {
  mock.put('Sub/a\\b.md', 'x')
  await ctx.backups.run(new Date(2026, 11, 26, 3))
  expect(await status()).toMatchObject({ last: { notes: 2, others: 2 }, problem: 'This file could not be read and is missing in the backup: Sub/a\\b.md' })
})
it('finds out before it begins that a file on the disk cannot be read', async () => {
  const at = join(dir, 'closed')
  mkdirSync(at)
  writeFileSync(join(at, 'a.md'), 'x', { mode: 0o000 })
  // Root may read everything.
  if (process.getuid?.() !== 0) await expect(new LocalVault('topaz:a', at).stream('a.md')).rejects.toMatchObject({ status: 403 })
  if (process.getuid?.() !== 0) await expect(new LocalVault('topaz:a', at).read('a.md')).rejects.toMatchObject({ status: 403 })
})
it('runs at night, or later if the server was off', async () => {
  const at = (day: number, hour: number) => ctx.backups.due(new Date(2026, 11, day, hour))
  expect(at(24, 14)).toBe(true)
  await ctx.backups.run(new Date(2026, 11, 24, 14))
  expect(at(24, 16)).toBe(false)
  expect(at(25, 1)).toBe(false)
  expect(at(25, 3)).toBe(true)
  await ctx.backups.run(new Date(2026, 11, 25, 3))
  expect(at(25, 4)).toBe(false)
  expect(at(26, 1)).toBe(false)
  expect(at(26, 2)).toBe(true)
  expect(at(26, 6)).toBe(true)
})
it('notices damage: when it is made, and later when a file is missing or cut off', async () => {
  await ctx.backups.run(new Date(2026, 11, 26, 3))
  const zip = join(place(), '2026-12-26/vault-1.zip')
  const all = ['Note.md', 'Sub/Käse & Co.md', 'Sub/picture.png', 'empty.bin']
  await checkZip(zip, all)
  await expect(checkZip(zip, [...all, 'More.md'])).rejects.toThrow('read back')
  await expect(checkZip(zip, all.slice(1))).rejects.toThrow('read back')
  const good = readFileSync(zip)
  const copy = join(dir, 'copy.zip')
  // One wrong byte anywhere in the contents.
  for (const at of [60, 5000, 150_000, good.length - 400, good.length - 10]) {
    const bad = Buffer.from(good)
    bad[at] = bad[at]! ^ 0xff
    writeFileSync(copy, bad)
    await expect(checkZip(copy, all), String(at)).rejects.toThrow()
  }
  truncateSync(zip, good.length - 1)
  expect((await status()).last).toBeNull()
})
it('puts off the warning with each good backup', async () => {
  const reminder = (at: number) => ({ at, tag: 'backup', title: 'No backup', body: 'Since two days', url: '#home' })
  const now = Date.now()
  await call('PUT', '/api/reminders', { group: 'backup', list: [reminder(now + 1000)] })
  await ctx.backups.run(new Date(now))
  expect(ctx.store.dueReminders(now + 47 * HOUR)).toEqual([])
  expect(ctx.store.dueReminders(now + 49 * HOUR)).toMatchObject([{ group: 'backup', title: 'No backup' }])
  // The hour stays, because the app chose one that is not at night. A later time stays altogether.
  await call('PUT', '/api/reminders', { group: 'backup', list: [reminder(now + 5 * HOUR)] })
  await ctx.backups.run(new Date(now))
  expect(ctx.store.dueReminders(now + 53 * HOUR - 1)).toEqual([])
  expect(ctx.store.dueReminders(now + 53 * HOUR)).toHaveLength(1)
  await call('PUT', '/api/reminders', { group: 'backup', list: [reminder(now + 200 * HOUR)] })
  await ctx.backups.run(new Date(now))
  expect(ctx.store.dueReminders(now + 199 * HOUR)).toEqual([])
})
it('takes over a database from before the time of reviews was kept', async () => {
  const old = join(dir, 'old')
  const first = new Store(old)
  const user = await first.createUser('old', 'a-long-password')
  first.close()
  const db = new DatabaseSync(join(old, 'topaz.db'))
  db.exec('ALTER TABLE reviews DROP COLUMN seconds')
  db.prepare('INSERT INTO reviews VALUES (?, ?, ?, ?, ?)').run(user.id, 'a'.repeat(16), '2026-01-01', 4, 1)
  db.close()
  const store = new Store(old)
  expect(store.otherReviews(user.id, 'b')).toEqual({ '2026-01-01': [4, 1, 0] })
  store.close()
})
it('can be started by hand, and turned off on the server', async () => {
  expect((await call('POST', '/api/backup')).body.running).toBe(true)
  await expect.poll(async () => { const s = await status(); return !s.running && s.last?.notes }).toBe(2)
  const off = await buildApp({ dataDir: join(dir, 'off'), secureCookie: true, backup: { keep: 0 } })
  expect(off.backups.due()).toBe(false)
  await off.app.close()
  expect(existsSync(join(dir, 'off/backups'))).toBe(false)
  await expect(buildApp({ dataDir: join(dir, 'bad'), secureCookie: true, backup: { keep: Number('x') } })).rejects.toThrow('TOPAZ_BACKUP_KEEP')
})

// ---- The encrypted copy in another place ----
const PASSPHRASE = 'made-up passphrase 1'
const PLACE = { kind: 'same', folder: '.topaz-backup', passphrase: PASSPHRASE, keep: 3, every: 1, accountPassword: PASSWORD }
const copies = () => [...mock.files.keys()].filter(f => f.startsWith('.topaz-backup/')).map(f => f.slice(14)).sort()
/** What is in an encrypted copy, as someone without Topaz would get at it. */
async function unpack(names: string[], passphrase = PASSPHRASE) {
  const out: Buffer[] = []
  async function* parts() { for (const n of names) yield mock.files.get('.topaz-backup/' + n)!.body }
  for await (const c of unlock(parts(), passphrase)) out.push(c)
  const to = mkdtempSync(join(dir, 'unpacked-'))
  writeFileSync(join(to, 'a.tar'), Buffer.concat(out))
  execFileSync('tar', ['xf', 'a.tar', '--strip-components=1', '--warning=no-timestamp'], { cwd: to })
  return to
}
it('sends an encrypted copy from which a new server can be started', async () => {
  const saved = await call('PUT', '/api/backup/offsite', PLACE)
  expect(saved.body.offsite).toEqual({ place: mock.baseUrl + '.topaz-backup/', form: { kind: 'same', url: '', folder: '.topaz-backup' }, username: 'demo', keep: 3, every: 1, whole: true, running: false, last: null, problem: null })
  expect(JSON.stringify(saved.body)).not.toMatch(/passphrase|demo-app-password/)
  expect(copies()).toEqual([])
  const night = new Date(2026, 11, 26, 3)
  await ctx.backups.run(night)
  expect(ctx.backups.sendDue(night)).toEqual([1])
  await ctx.backups.send([1], new Date(2026, 11, 26, 3, 7))
  expect(copies()).toEqual(['topaz-2026-12-26-0307.tar.age'])
  const { body } = mock.files.get('.topaz-backup/topaz-2026-12-26-0307.tar.age')!
  expect((await status()).offsite.last).toEqual({ at: night.getTime(), bytes: body.length, name: 'topaz-2026-12-26-0307.tar.age' })
  for (const word of ['Note.md', 'SQLite', 'topaz.db']) expect(body.includes(word), word).toBe(false)
  await expect(unpack(copies(), 'something else 1')).rejects.toThrow('passphrase')

  const to = await unpack(copies())
  expect(readdirSync(to).sort()).toEqual(['README.txt', 'a.tar', 'secret.key', 'topaz.db', 'vault-1.zip'])
  expect(Object.keys(unzipSync(readFileSync(join(to, 'vault-1.zip'))))).toContain('Sub/Käse & Co.md')
  const other = await buildApp({ dataDir: to, secureCookie: true })
  try {
    expect((await call('POST', '/api/login', { username: 'sam', password: PASSWORD }, other.app)).status).toBe(200)
    // Also this setting comes along, so the new server goes on with it.
    expect((await call('GET', '/api/backup', undefined, other.app)).body.offsite.place).toContain('.topaz-backup')
  } finally { await other.app.close() }
})
it('says that a copy has only the notes once there are several accounts, and has all of them if the first account wants that', async () => {
  await call('PUT', '/api/backup/offsite', PLACE)
  const eva = await ctx.store.createUser('eva', 'a-long-password')
  const vaults = join(dir, 'eva')
  mkdirSync(vaults)
  writeFileSync(join(vaults, 'Eva.md'), 'hers')
  const open = ctx.store.openVault.bind(ctx.store)
  vi.spyOn(ctx.store, 'vaultUsers').mockReturnValue([1, eva.id])
  vi.spyOn(ctx.store, 'openVault').mockImplementation(user => (user === eva.id ? new LocalVault('topaz:eva', vaults) : open(user)))
  const sent = async (hour: number, user = 1) => {
    for (const f of copies()) mock.files.delete('.topaz-backup/' + f)
    await ctx.backups.send([user], new Date(2026, 11, 26, hour))
    return readdirSync(await unpack(copies())).filter(f => f !== 'a.tar').sort()
  }
  await ctx.backups.run(new Date(2026, 11, 26, 3))
  // Nobody was asked yet.
  expect(await status()).toMatchObject({ whole: 'choice', offsite: { whole: null } })
  expect(await sent(4)).toEqual(['vault-1.zip'])

  await call('PUT', '/api/backup/offsite', { ...PLACE, whole: false })
  expect((await status()).offsite.whole).toBe(false)
  expect(await sent(5)).toEqual(['vault-1.zip'])

  await call('PUT', '/api/backup/offsite', { ...PLACE, whole: true })
  expect((await status()).offsite.whole).toBe(true)
  expect(await sent(6)).toEqual(['README.txt', 'secret.key', 'topaz.db', 'vault-1.zip', `vault-${eva.id}.zip`])

  // Anybody else only ever gets their own, whatever is stored for them.
  ctx.store.setOffsite(eva.id, { ...ctx.store.getOffsite(1)!, whole: true })
  expect(ctx.backups.status(eva.id)).toMatchObject({ whole: 'never', offsite: { whole: false } })
  expect(await sent(7, eva.id)).toEqual([`vault-${eva.id}.zip`])
})
it('keeps some copies, and tries again after a failure', async () => {
  await call('PUT', '/api/backup/offsite', PLACE)
  mock.put('.topaz-backup/holiday.jpg', 'mine')
  mock.put('.topaz-backup/topaz-2026-12-01-0300.tar.age.1of3', 'left over')
  const night = (day: number, minute = 0) => new Date(2026, 11, day, 3, minute)
  for (let day = 20; day <= 24; day++) { await ctx.backups.run(night(day)); await ctx.backups.send(ctx.backups.sendDue(night(day)), night(day)) }
  const three = ['holiday.jpg', 'topaz-2026-12-22-0300.tar.age', 'topaz-2026-12-23-0300.tar.age', 'topaz-2026-12-24-0300.tar.age']
  expect(copies()).toEqual(three)
  // The place is full. The backup itself is good all the same.
  await ctx.backups.run(night(25))
  mock.before = (method, path) => (method === 'PUT' && path.includes('.tar.age') ? 507 : undefined)
  await expect(ctx.backups.send(ctx.backups.sendDue(night(25)), night(25))).rejects.toThrow()
  expect(await status()).toMatchObject({ problem: null, last: { at: night(25).getTime() }, offsite: { last: { at: night(24).getTime() }, problem: 'The WebDAV server answered 507' } })
  expect(copies()).toEqual(three)
  mock.before = undefined
  expect(ctx.backups.sendDue(night(25, 30))).toEqual([])
  const later = new Date(2026, 11, 25, 9)
  expect(ctx.backups.sendDue(later)).toEqual([1])
  await ctx.backups.send([1], later)
  expect((await status()).offsite).toMatchObject({ problem: null, last: { name: 'topaz-2026-12-25-0900.tar.age' } })
  expect(ctx.backups.sendDue(later)).toEqual([])
})
it('notices if the place gives back something else', async () => {
  await call('PUT', '/api/backup/offsite', PLACE)
  await ctx.backups.run(new Date(2026, 11, 26, 3))
  // Any fixed value could be there already, because encrypted data is random.
  const spoiled = new Set<string>()
  mock.before = (method, path) => {
    if (method !== 'GET' || !path.endsWith('.tar.age') || spoiled.has(path)) return
    spoiled.add(path)
    const f = mock.files.get(path)!
    f.body = Buffer.concat([f.body.subarray(0, -1), Buffer.from([f.body.at(-1)! ^ 1])])
  }
  await expect(ctx.backups.send([1])).rejects.toThrow('read back')
  expect(spoiled.size).toBe(1)
  expect(copies()).toEqual([])
})
it('sends one a week if that is enough', async () => {
  await call('PUT', '/api/backup/offsite', { ...PLACE, every: 7 })
  const sent: number[] = []
  for (let day = 1; day <= 16; day++) {
    const night = new Date(2026, 11, day, 3, day % 5)
    await ctx.backups.run(night)
    const due = ctx.backups.sendDue(night)
    if (due.length) { sent.push(day); await ctx.backups.send(due, night) }
  }
  expect(sent).toEqual([1, 8, 15])
})
it('cuts a large copy into parts that fit together again', async () => {
  await ctx.backups.run(new Date(2026, 11, 26, 3))
  mock.folders.add('.topaz-backup')
  const from = join(place(), '2026-12-26')
  const { files } = JSON.parse(readFileSync(join(from, 'info.json'), 'utf8'))
  const o = { baseUrl: mock.baseUrl + '.topaz-backup/', username: mock.username, password: mock.password, passphrase: PASSPHRASE, keep: 3, every: 1 }
  await sendCopy(o, from, files, new Date(2026, 11, 26, 3), 40_000)
  const names = copies()
  expect(names.length).toBeGreaterThan(9)
  expect(names[0]).toBe(`topaz-2026-12-26-0300.tar.age.01of${names.length}`)
  expect(copiesIn(names)).toEqual([{ name: 'topaz-2026-12-26-0300.tar.age', files: names, complete: true }])
  expect(readFileSync(join(await unpack(names), 'vault-1.zip')).equals(readFileSync(join(from, 'vault-1.zip')))).toBe(true)
  expect(copiesIn(names.slice(1))[0]!.complete).toBe(false)
  expect(partNames('x', 2)).toEqual(['x.1of2', 'x.2of2'])
})
it('only accepts a place that works and does not contain itself', async () => {
  const put = async (change: object) => { const r = await call('PUT', '/api/backup/offsite', { ...PLACE, ...change }); return r.status === 200 ? 'ok' : r.body.error as string }
  // It holds everything, so a stolen login is not enough.
  expect(await put({ accountPassword: undefined })).toMatch(/Current password is missing/)
  expect(await put({ accountPassword: 'something else' })).toBe('The current password is wrong')
  expect(await put({ folder: 'Backup' })).toMatch(/inside your notes/)
  expect(await put({ folder: '' })).toMatch(/folder/)
  expect(await put({ passphrase: 'short' })).toMatch(/12 characters/)
  expect(await put({ folder: '../other' })).toMatch(/Invalid path/)
  expect(await put({ keep: 1000 })).toMatch(/invalid/)
  expect(await put({ folder: '.a/.b' })).toMatch(/does not exist/)
  const away = { kind: 'nextcloud', url: mock.origin, username: 'demo', folder: '.other' }
  expect(await put(away)).toMatch(/password is missing/)
  expect(await put({ ...away, password: 'wrong' })).toMatch(/refused/)
  expect((await status()).offsite).toBeNull()
  expect(await put({ ...away, password: mock.password })).toBe('ok')
  // Both secrets are kept if the place stays the same, and only then.
  expect(await put({ ...away, passphrase: '', keep: 30 })).toBe('ok')
  expect(await put({ ...away, passphrase: '', username: 'someone' })).toMatch(/password is missing/)
  expect((await status()).offsite).toMatchObject({ keep: 30, last: null, form: { kind: 'nextcloud', url: mock.origin, folder: '.other' } })
  expect((await call('DELETE', '/api/backup/offsite')).body.offsite).toBeNull()
  expect([...mock.files.keys()].some(f => f.includes('topaz-test'))).toBe(false)
})
