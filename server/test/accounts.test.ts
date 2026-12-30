import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildApp } from '../src/app.ts'

const PASSWORD = 'long enough pw'
let dataDir: string
let ctx: Awaited<ReturnType<typeof buildApp>>
class Browser {
  cookies: Record<string, string> = {}
  async call(method: 'GET' | 'POST' | 'DELETE' | 'PUT', url: string, payload?: object | Buffer, secret?: string) {
    const headers = { ...(secret && { authorization: 'Bearer ' + secret }), ...(Buffer.isBuffer(payload) && { 'content-type': 'application/octet-stream' }) }
    const res = await ctx.app.inject({ method, url, payload, cookies: this.cookies, headers })
    for (const c of res.cookies) this.cookies[c.name] = c.value
    return { status: res.statusCode, body: res.json() }
  }
}
let sam: Browser
const invite = async (user?: number) => (await sam.call('POST', '/api/invites', { password: PASSWORD, user })).body.secret as string
const join_ = async (username: string) => {
  const b = new Browser()
  expect((await b.call('POST', '/api/invite', { username, password: 'their own password' }, await invite())).status).toBe(200)
  await b.call('PUT', '/api/vault', { kind: 'local' })
  return b
}
const users = async () => (await sam.call('GET', '/api/users')).body.users as { id: number; username: string; here: boolean }[]
const write = (b: Browser, path: string, content: string) => b.call('PUT', '/api/file', { path, content, baseEtag: null, baseContent: '' })
const names = async (b: Browser) => ((await b.call('GET', '/api/tree')).body as { path: string }[]).map(e => e.path)

beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  ctx = await buildApp({ dataDir, secureCookie: true })
  sam = new Browser()
  await sam.call('POST', '/api/setup', { code: ctx.setupCode, username: 'sam', password: PASSWORD })
  await sam.call('PUT', '/api/vault', { kind: 'local' })
})
it('starts a new account without the areas that few people need, and leaves the others alone', async () => {
  const areas = async (b: Browser) => (await b.call('GET', '/api/preferences')).body.areasOff
  ctx.store.changePreferences(1, { areasOff: null })
  const kim = await join_('kim')
  expect(await areas(kim)).toEqual(['issues', 'mail', 'runbooks'])
  expect(await areas(sam)).toBeUndefined()
  // A new password for an account that is there changes nothing.
  ctx.store.changePreferences(2, { areasOff: [] })
  expect((await new Browser().call('POST', '/api/invite', { username: 'kim', password: 'another password' }, await invite(2))).status).toBe(200)
  expect(ctx.store.getPreferences(2).areasOff).toEqual([])
})

afterEach(async () => { vi.useRealTimers(); await ctx.app.close(); rmSync(dataDir, { recursive: true }) })

describe('several accounts', () => {
  it('invites someone, whose notes are apart', async () => {
    await write(sam, 'Diary.md', 'mine')
    const secret = await invite()
    const kim = new Browser()
    expect((await kim.call('GET', '/api/invite', undefined, secret)).body).toEqual({ username: null })
    expect((await kim.call('POST', '/api/invite', { username: 'kim', password: 'short' }, secret)).status).toBe(400)
    expect((await kim.call('POST', '/api/invite', { username: 'SAM', password: 'long enough too' }, secret)).status).toBe(409)
    expect((await kim.call('POST', '/api/invite', { username: ' kim ', password: 'long enough too' }, secret)).status).toBe(200)
    expect((await kim.call('GET', '/api/session')).body).toMatchObject({ state: 'ready', username: 'kim', manages: false, vault: null })
    // The link works once.
    expect((await new Browser().call('GET', '/api/invite', undefined, secret)).status).toBe(404)
    expect((await new Browser().call('POST', '/api/invite', { username: 'x', password: 'long enough too' }, secret)).status).toBe(404)
    await kim.call('PUT', '/api/vault', { kind: 'local' })
    expect(await names(kim)).toEqual([])
    await write(kim, 'Kim.md', 'hers')
    expect(await names(sam)).toEqual(['Diary.md'])
    expect((await users()).map(u => [u.username, u.here])).toEqual([['sam', true], ['kim', false]])
  })
  it('lets only one of two take the same link', async () => {
    const secret = await invite()
    const got = await Promise.all(['a', 'b'].map(username => new Browser().call('POST', '/api/invite', { username, password: 'long enough too' }, secret)))
    expect(got.map(r => r.status).sort()).toEqual([200, 404])
    expect(await users()).toHaveLength(2)
  })
  it('lets only the first account manage the others, and asks for the password', async () => {
    const kim = await join_('kim')
    const [first] = await users()
    for (const [m, u, b] of [['GET', '/api/users'], ['POST', '/api/invites', { password: 'their own password' }], ['DELETE', '/api/invites?id=1'], ['POST', '/api/users/remove', { id: first!.id, password: 'their own password' }]] as const) {
      expect((await kim.call(m, u, b)).status, u).toBe(403)
      expect((await new Browser().call(m, u, b)).status, u).toBe(401)
    }
    expect((await sam.call('POST', '/api/invites', { password: 'wrong' })).status).toBe(403)
    expect((await sam.call('POST', '/api/users/remove', { id: 2, password: 'wrong' })).status).toBe(403)
    expect((await sam.call('POST', '/api/users/remove', { id: first!.id, password: PASSWORD })).status).toBe(404)
    expect(await users()).toHaveLength(2)
  })
  it('ends open invitations with all other keys', async () => {
    await join_('kim')
    const kim = new Browser()
    await kim.call('POST', '/api/login', { username: 'kim', password: 'their own password' })
    const works = async (secret: string) => (await new Browser().call('GET', '/api/invite', undefined, secret)).status === 200
    let [open, forKim] = [await invite(), await invite(2)]
    // Kim ends only what leads into their own account.
    expect((await kim.call('POST', '/api/password', { current: 'their own password', next: 'their new password', removeKeys: true })).status).toBe(200)
    expect([await works(open), await works(forKim)]).toEqual([true, false])
    forKim = await invite(2)
    await sam.call('POST', '/api/password', { current: PASSWORD, next: PASSWORD + '2' })
    expect([await works(open), await works(forKim)]).toEqual([true, true])
    await sam.call('POST', '/api/password', { current: PASSWORD + '2', next: PASSWORD, removeKeys: true })
    expect([await works(open), await works(forKim)]).toEqual([false, false])
  })
  it('ends invitations after a week, or at once', async () => {
    const [a, b] = [await invite(), await invite()]
    const open = (await sam.call('GET', '/api/users')).body.invites as { id: number }[]
    await sam.call('DELETE', `/api/invites?id=${open[0]!.id}`)
    expect((await sam.call('GET', '/api/invite', undefined, a)).status).toBe(404)
    expect((await sam.call('GET', '/api/invite', undefined, b)).status).toBe(200)
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 8 * 86_400_000 })
    expect((await sam.call('GET', '/api/invite', undefined, b)).status).toBe(404)
  })
  it('gives someone a new password by link, and logs out their devices', async () => {
    const kim = await join_('kim')
    const old = await invite(2)
    const secret = await invite(2)
    expect((await new Browser().call('GET', '/api/invite', undefined, old)).status).toBe(404)
    const again = new Browser()
    expect((await again.call('GET', '/api/invite', undefined, secret)).body).toEqual({ username: 'kim' })
    expect((await again.call('POST', '/api/invite', { username: 'sam', password: 'a new password' }, secret)).status).toBe(200)
    expect((await again.call('GET', '/api/session')).body.username).toBe('kim')
    expect((await kim.call('GET', '/api/tree')).status).toBe(401)
    expect((await new Browser().call('POST', '/api/login', { username: 'kim', password: 'a new password' })).status).toBe(200)
    expect((await new Browser().call('POST', '/api/login', { username: 'sam', password: PASSWORD })).status).toBe(200)
  })
  it('puts the notes of a removed account aside, and never gives its number to someone else', async () => {
    const kim = await join_('kim')
    await write(kim, 'Kim.md', 'hers')
    const { body } = await sam.call('POST', '/api/users/remove', { id: 2, password: PASSWORD })
    expect(readFileSync(join(dataDir, body.kept, 'Kim.md'), 'utf8')).toBe('hers')
    expect((await kim.call('GET', '/api/tree')).status).toBe(401)
    expect(existsSync(join(dataDir, 'files/2'))).toBe(false)
    const lee = await join_('lee')
    expect((await users()).map(u => u.id)).toEqual([1, 3])
    expect(await names(lee)).toEqual([])
    expect(readdirSync(join(dataDir, 'files')).length).toBe(3)
  })
})

it('gives a new password on the server', async () => {
  const run = (...args: string[]) => execFileSync(process.execPath, [join(import.meta.dirname, '../src/password.ts'), ...args], { env: { ...process.env, TOPAZ_DATA: dataDir }, encoding: 'utf8', stdio: 'pipe' })
  const password = /^New password for sam: ([a-z2-9]{5}(?:-[a-z2-9]{5}){3})$/m.exec(run())![1]!
  expect((await sam.call('GET', '/api/tree')).status).toBe(401)
  expect((await sam.call('POST', '/api/login', { username: 'sam', password: PASSWORD })).status).toBe(403)
  expect((await sam.call('POST', '/api/login', { username: 'sam', password })).status).toBe(200)
  expect(() => run('nobody')).toThrow(/There is no account "nobody"/)
  await ctx.store.createUser('kim', PASSWORD)
  expect(() => run()).toThrow(/Accounts: sam, kim/)
  expect(run('KIM')).toContain('New password for kim')
})
