import { unzipSync } from 'fflate'
import { chmodSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync, writeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { LocalVault } from '../src/localVault.ts'
import { saveNote } from '../src/save.ts'

let dir: string
let root: string
let ctx: Awaited<ReturnType<typeof buildApp>>
let cookies: Record<string, string>
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  root = join(dir, 'files/1')
  ctx = await buildApp({ dataDir: dir, secureCookie: true })
  cookies = {}
  await call('POST', '/api/setup', { code: ctx.setupCode, username: 'sam', password: 'long enough pw' })
  expect(await call('PUT', '/api/vault', { kind: 'local' })).toMatchObject({ status: 200 })
})
afterEach(async () => { await ctx.app.close(); rmSync(dir, { recursive: true }) })
async function call(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) {
  const res = await ctx.app.inject({ method, url, payload, cookies })
  for (const c of res.cookies) cookies[c.name] = c.value
  return { status: res.statusCode, body: res.json() }
}
const save = (path: string, content: string, base: { content: string; etag: string } | null = null) =>
  call('PUT', '/api/file', { path, content, baseEtag: base?.etag ?? null, baseContent: base?.content ?? '' })
const upload = (path: string, payload: Buffer) => ctx.app.inject({ method: 'POST', url: '/api/attachment?path=' + encodeURIComponent(path), payload, headers: { 'content-type': 'application/octet-stream' }, cookies })
const paths = async () => (await call('GET', '/api/tree')).body.map((e: { path: string }) => e.path).sort()
const disk = (path: string) => readFileSync(join(root, path), 'utf8')

it.skipIf(process.platform === 'win32')('goes on without names that cannot be used, and tells them', async () => {
  await save('a.md', 'one\n')
  mkdirSync(join(root, 'x\\y'))
  writeFileSync(join(root, 'b\\c.md'), 'x')
  expect((await call('GET', '/api/tree')).body.map((e: { path: string; type: string }) => [e.path, e.type]).sort()).toEqual([['a.md', 'file'], ['b\\c.md', 'skipped'], ['x\\y', 'skipped']])
})
it.skipIf(process.platform !== 'linux')('goes on without names that are no valid UTF-8', async () => {
  await save('a.md', 'one\n')
  const odd = (end: string) => Buffer.concat([Buffer.from(root + '/caf'), Buffer.from([0xe9]), Buffer.from(end)])
  writeFileSync(odd('.md'), 'x')
  mkdirSync(odd(''))
  expect((await call('GET', '/api/tree')).body.map((e: { path: string; type: string }) => [e.path, e.type]).sort()).toEqual([['a.md', 'file'], ['caf\uFFFD', 'skipped'], ['caf\uFFFD.md', 'skipped']])
})
it('leaves the rights of a file as they are', async () => {
  const one = (await save('a.md', 'one\n')).body
  for (const mode of [0o600, 0o664, 0o640]) {
    chmodSync(join(root, 'a.md'), mode)
    const now = (await call('POST', '/api/read', { paths: ['a.md'] })).body[0]
    expect((await save('a.md', `${one.content}${mode}\n`, now)).status).toBe(200)
    expect((statSync(join(root, 'a.md')).mode & 0o777).toString(8)).toBe(mode.toString(8))
  }
})
it('keeps notes, folders and files without any other server', async () => {
  expect((await call('GET', '/api/session')).body.vault.url).toMatch(/^local:\/\/1-[0-9a-f]{16}\/$/)
  expect(await paths()).toEqual([])
  const one = (await save('School/Bio/Käse & Co.md', 'one\n')).body
  expect(one).toMatchObject({ status: 'saved', content: 'one\n' })
  const picture = Buffer.from(Array.from({ length: 200_000 }, (_, i) => i % 251))
  expect((await upload('School/pics/a.png', picture)).json()).toEqual({ path: 'School/pics/a.png' })
  await call('POST', '/api/folder', { path: 'Empty/Deep' })
  expect(await paths()).toEqual(['Empty', 'Empty/Deep', 'School', 'School/Bio', 'School/Bio/Käse & Co.md', 'School/pics', 'School/pics/a.png'])
  expect(disk('School/Bio/Käse & Co.md')).toBe('one\n')
  const got = await ctx.app.inject({ url: '/api/attachment?path=School/pics/a.png', cookies })
  expect([got.rawPayload.equals(picture), got.headers['content-length']]).toEqual([true, '200000'])

  // The list, reading and saving agree about the version.
  const listed = (await call('GET', '/api/tree')).body.find((e: { path: string }) => e.path.endsWith('.md'))
  const read = (await call('POST', '/api/read', { paths: ['School/Bio/Käse & Co.md', 'gone.md'] })).body
  expect([listed.etag, read[0].etag, read[1].status]).toEqual([one.etag, one.etag, 404])

  expect((await call('POST', '/api/move', { from: 'School/Bio/Käse & Co.md', to: 'New/Cheese.md' })).status).toBe(200)
  expect((await call('POST', '/api/move-folder', { from: 'School', to: 'Old/School' })).status).toBe(200)
  expect((await call('DELETE', '/api/folder?path=Old')).status).toBe(409)
  expect((await call('DELETE', '/api/folder?path=Empty/Deep')).status).toBe(200)
  // Moving does not make another version.
  expect((await call('DELETE', `/api/file?path=New/Cheese.md&etag=${encodeURIComponent(one.etag)}`)).status).toBe(200)
  expect(await paths()).toEqual(['Empty', 'New', 'Old', 'Old/School', 'Old/School/Bio', 'Old/School/pics', 'Old/School/pics/a.png'])
  expect((await call('GET', '/api/deleted')).body).toHaveLength(1)
  expect(readdirSync(root).filter(n => n.startsWith('.'))).toEqual([])
})

it('never replaces or deletes what somebody has not seen', async () => {
  const base = (await save('Note.md', 'one\ntwo\nthree\n')).body
  await save('Note.md', 'ONE\ntwo\nthree\n', base)
  // Another device started from the older text: both changes stay.
  expect((await save('Note.md', 'one\ntwo\nTHREE\n', base)).body).toMatchObject({ status: 'merged', content: 'ONE\ntwo\nTHREE\n' })
  const clash = (await save('Note.md', 'uno\ntwo\nthree\n', base)).body
  expect(clash).toMatchObject({ status: 'conflict', content: 'ONE\ntwo\nTHREE\n' })
  expect(disk(clash.conflictPath)).toBe('uno\ntwo\nthree\n')
  expect((await call('DELETE', `/api/file?path=Note.md&etag=${encodeURIComponent(base.etag)}`)).status).toBe(409)
  await save('Other.md', 'other')
  expect((await call('POST', '/api/move', { from: 'Other.md', to: 'Note.md' })).status).toBe(409)
  expect([disk('Note.md'), disk('Other.md')]).toEqual(['ONE\ntwo\nTHREE\n', 'other'])
  // A change made on the server itself counts like any other.
  const seen = (await call('POST', '/api/read', { paths: ['Other.md'] })).body[0]
  writeFileSync(join(root, 'Other.md'), 'from outside')
  expect((await save('Other.md', 'mine', seen)).body.status).toBe('conflict')
  expect(disk('Other.md')).toBe('from outside')
})

it('loses nothing if many devices write at the same moment', async () => {
  const vault = new LocalVault('local://x/', root)
  const base = await saveNote(vault, { path: 'Log.md', content: 'start\n', baseContent: '', baseEtag: null })
  const all = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => vault.write('Log.md', `writer ${i}\n`, base.etag)))
  expect(all.filter(r => r.status === 'fulfilled')).toHaveLength(1)
  const made = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => vault.write('New.md', `writer ${i}\n`, null)))
  expect(made.filter(r => r.status === 'fulfilled')).toHaveLength(1)
  expect(readdirSync(root).sort()).toEqual(['Log.md', 'New.md'])
})

it('stays inside its folder', async () => {
  writeFileSync(join(dir, 'outside.md'), 'secret')
  symlinkSync(dir, join(root, 'way out'))
  expect(await paths()).toEqual([])
  const vault = new LocalVault('local://x/', root)
  for (const path of ['../../outside.md', 'a/../../../outside.md', '/etc/passwd', 'a//b.md', './x.md', 'a\0.md']) {
    await expect(vault.read(path)).rejects.toMatchObject({ status: 403 })
    await expect(vault.write(path, 'x', null)).rejects.toMatchObject({ status: 403 })
    await expect(vault.move('x.md', path)).rejects.toThrow()
  }
  expect((await call('PUT', '/api/file', { path: '../../x.md', content: 'x', baseEtag: null, baseContent: '' })).status).toBe(400)
  expect(readFileSync(join(dir, 'outside.md'), 'utf8')).toBe('secret')
})

it('does not take a missing folder for an empty one', async () => {
  const { etag } = (await save('Note.md', 'one')).body
  renameSync(root, root + ' away')
  const list = await call('GET', '/api/tree')
  expect([list.status, list.body.error]).toEqual([502, expect.stringContaining('missing on the server')])
  expect((await save('Sub/New.md', 'x')).status).toBe(502)
  expect(existsSync(root)).toBe(false)
  renameSync(root + ' away', root)
  expect((await call('GET', '/api/tree')).body[0]).toMatchObject({ path: 'Note.md', etag })
})

it('is part of the backup, and still there after another choice and a restart', async () => {
  await save('Sub/Note.md', 'one')
  await ctx.backups.run(new Date(2026, 11, 26, 3))
  const zip = unzipSync(readFileSync(join(dir, 'backups/2026-12-26/vault-1.zip')))
  expect(Object.keys(zip)).toEqual(['Sub/Note.md'])
  const copy = { kind: 'same', url: '', folder: 'Copies', keep: 7, every: 1, passphrase: 'a long passphrase', accountPassword: 'long enough pw' }
  expect((await call('PUT', '/api/backup/offsite', copy)).status).toBe(400)

  const { url } = (await call('GET', '/api/session')).body.vault
  for (const n of ['.topaz-0123456789abcdef.tmp', '.~topaz-0123456789abcdef.tmp']) { writeFileSync(join(root, n), 'half'); utimesSync(join(root, n), 1, 1) }
  await ctx.app.close()
  ctx = await buildApp({ dataDir: dir, secureCookie: true })
  await call('PUT', '/api/vault', { kind: 'local' })
  expect((await call('GET', '/api/session')).body.vault.url).toBe(url)
  expect(await paths()).toEqual(['Sub', 'Sub/Note.md'])
  expect(readdirSync(root)).toEqual(['Sub'])
})

it('can be read through a link and by an access token like any other vault', async () => {
  await save('Trip.md', 'We leave at nine.')
  const made = await call('POST', '/api/shares', { path: 'Trip.md', days: 7 })
  expect(made.status, JSON.stringify(made.body)).toBe(200)
  const secret = JSON.stringify(made.body).match(/[\w-]{43}/)![0]
  const seen = await ctx.app.inject({ url: '/api/shared', headers: { authorization: 'Bearer ' + secret } })
  expect(seen.json().text).toContain('We leave at nine.')
})

it('says so if a file is where a folder should be', async () => {
  mkdirSync(join(root, 'Folder.md'))
  expect((await save('Folder.md', 'x')).status).toBe(409)
  await save('a.md', 'x')
  expect((await save('a.md/b.md', 'x')).status).toBe(409)
  expect(disk('a.md')).toBe('x')
})

it('deletes nothing that another program has just written', async () => {
  const one = (await save('a.md', 'seen\n')).body
  const vault = new LocalVault('local://1/', root)
  const other = openSync(join(root, 'a.md'), 'a')
  writeSync(other, 'not seen\n')
  await expect(vault.remove('a.md', one.etag)).rejects.toThrow('changed')
  closeSync(other)
  expect([disk('a.md'), readdirSync(root)]).toEqual(['seen\nnot seen\n', ['a.md']])
})
