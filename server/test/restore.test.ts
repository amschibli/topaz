import { Decrypter } from 'age-encryption'
import { unzipSync } from 'fflate'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { MockDav } from '../src/mock-dav.ts'

// A backup is only worth something if it can be put back, and only with what the README says.
const readme = readFileSync(join(import.meta.dirname, '../../README.md'), 'utf8')
const [fromBackup, fromCopy] = [...readme.matchAll(/docker compose run --rm --no-deps (?:-T )?samidian sh -c '([^']+)'/g)].map(m => m[1]!)
const account = { username: 'sam', password: 'long enough pw' }
const passphrase = 'made-up passphrase'
let box: string
let dav: MockDav
let away: MockDav
let ctx: Awaited<ReturnType<typeof buildApp>>
let cookies: Record<string, string>
beforeEach(async () => { box = mkdtempSync(join(tmpdir(), 'topaz-test-')); dav = new MockDav(); away = new MockDav(); await dav.listen(); await away.listen() })
afterEach(async () => { await ctx.app.close(); await dav.close(); await away.close(); rmSync(box, { recursive: true }) })
const start = async (dir: string) => { mkdirSync(join(box, dir), { recursive: true }); cookies = {}; ctx = await buildApp({ dataDir: join(box, dir), secureCookie: false }) }
async function call(method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, payload?: object) {
  const res = await ctx.app.inject({ method, url, payload, cookies })
  for (const c of res.cookies) cookies[c.name] = c.value
  return { status: res.statusCode, body: res.json() }
}
const shell = (command: string, dir: string, input?: Buffer) => execFileSync('sh', ['-c', command.replaceAll('/data', join(box, dir))], { input })
async function isBack(oldCookies: Record<string, string>) {
  cookies = { ...oldCookies }
  expect((await call('GET', '/api/preferences')).status).toBe(401)
  cookies = {}
  expect((await call('POST', '/api/login', account)).status).toBe(200)
  expect((await call('GET', '/api/preferences')).body).toMatchObject({ theme: 'dark' })
  // Needs the password of Nextcloud, and with it the right key file.
  expect((await call('GET', '/api/tree')).body.map((e: { path: string }) => e.path)).toContain('Note.md')
  expect((await call('GET', '/api/file-texts')).body.texts[0].pages).toEqual(['On the board'])
  expect((await call('GET', '/api/logins')).body).toHaveLength(1)
}

it('comes back from the backup of the day, and from the encrypted copy on a new server', async () => {
  dav.put('Note.md', '# Note\n')
  await start('data')
  await call('POST', '/api/setup', { code: ctx.setupCode, ...account })
  await call('PUT', '/api/vault', { kind: 'nextcloud', url: dav.origin, username: dav.username, password: dav.password, folder: '' })
  await call('PATCH', '/api/preferences', { theme: 'dark' })
  await call('PUT', '/api/file-texts', { path: 'a.jpg', etag: 'e', size: 1, pages: ['On the board'] })
  const place = { kind: 'nextcloud', url: away.origin, username: away.username, password: away.password, folder: 'Copies', passphrase, keep: 7, every: 1, accountPassword: account.password }
  expect((await call('PUT', '/api/backup/offsite', place)).status).toBe(200)
  await ctx.backups.run()
  await ctx.backups.send([1])
  // This came later, so it is lost.
  await call('PATCH', '/api/preferences', { theme: 'light' })
  await call('POST', '/api/file-texts/forget', {})
  const before = { ...cookies }
  await ctx.app.close()

  const day = readdirSync(join(box, 'data/backups')).find(d => /^\d{4}-\d\d-\d\d$/.test(d))!
  shell(fromBackup!.replace(/\d{4}-\d\d-\d\d/g, day), 'data')
  await start('data')
  await isBack(before)
  await ctx.app.close()

  const files = [...away.files.keys()].filter(f => /\.tar\.age/.test(f)).sort()
  const age = new Decrypter()
  age.addPassphrase(passphrase)
  const tar = Buffer.from(await age.decrypt(new Uint8Array(Buffer.concat(files.map(f => away.files.get(f)!.body)))))
  const name = files[0]!.split('/').at(-1)!.replace(/\.tar\.age.*/, '')
  execFileSync('tar', ['x'], { input: tar, cwd: box })
  expect(Buffer.from(unzipSync(readFileSync(join(box, name, 'vault-1.zip')))['Note.md']!).toString()).toBe('# Note\n')
  mkdirSync(join(box, 'fresh'))
  shell(fromCopy!.replace(/topaz-\d{4}-\d\d-\d\d-\d{4}/g, name), 'fresh', tar)
  await start('fresh')
  await isBack(before)
}, 60_000)
