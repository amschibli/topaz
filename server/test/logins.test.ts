import ece from 'http_ece'
import { createECDH, randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { buildApp } from '../src/app.ts'
import { deviceOf } from '../src/logins.ts'

type Cookies = Record<string, string>
const PC = 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0'
const PHONE = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36'
let dataDir: string
let service: Server
let origin: string
let got: { path: string; message: Record<string, string> }[]
let ctx: Awaited<ReturnType<typeof buildApp>>
const ecdh = createECDH('prime256v1')
const p256dh = ecdh.generateKeys('base64url')
const auth = randomBytes(16).toString('base64url')
beforeEach(async () => {
  got = []
  service = createServer((req, res) => {
    const parts: Buffer[] = []
    req.on('data', (d: Buffer) => parts.push(d)).on('end', () => {
      got.push({ path: req.url!, message: JSON.parse(ece.decrypt(Buffer.concat(parts), { version: 'aes128gcm', privateKey: ecdh, authSecret: auth }).toString()) })
      res.writeHead(201).end()
    })
  })
  await new Promise<void>(r => service.listen(0, '127.0.0.1', r))
  origin = `http://127.0.0.1:${(service.address() as AddressInfo).port}`
  dataDir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  ctx = await buildApp({ dataDir, secureCookie: false, pushTo: origin })
})
afterEach(async () => { await ctx.app.close(); service.close(); rmSync(dataDir, { recursive: true }) })
async function call(cookies: Cookies, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object, agent = PC, remoteAddress = '192.0.2.7') {
  const res = await ctx.app.inject({ method, url, payload, cookies, headers: { 'user-agent': agent }, remoteAddress })
  for (const c of res.cookies) cookies[c.name] = c.value
  return { status: res.statusCode, body: res.json() }
}
const login = { username: 'sam', password: 'long enough pw' }
const setup = (c: Cookies) => call(c, 'POST', '/api/setup', { code: ctx.setupCode, ...login })
const enter = (c: Cookies, agent = PHONE) => call(c, 'POST', '/api/login', login, agent, '192.0.2.9')
const device = (c: Cookies, name: string, language: string) => call(c, 'PUT', '/api/reminders/device', { endpoint: `${origin}/${name}`, p256dh, auth, language })

it('knows devices by what their browser says', () => {
  expect(deviceOf(PC)).toBe('Firefox · Linux')
  expect(deviceOf(PHONE)).toBe('Chrome · Android')
  expect(deviceOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1')).toBe('Safari · iPhone')
  expect(deviceOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0')).toBe('Edge · Windows')
  expect(deviceOf('curl/8.0')).toBe('')
  expect(deviceOf(undefined)).toBe('')
})
it('lists every device, asks about new ones, and logs them out one by one', async () => {
  const [pc, phone]: [Cookies, Cookies] = [{}, {}]
  await setup(pc)
  await enter(phone)
  const { body } = await call(pc, 'GET', '/api/logins')
  expect(body).toHaveLength(2)
  // The first one is the owner. Nobody else was there who could say so.
  expect(body.find((l: { here: boolean }) => l.here)).toMatchObject({ device: 'Firefox · Linux', address: '192.0.2.7', how: 'password', known: true })
  const other = body.find((l: { here: boolean }) => !l.here)
  expect(other).toMatchObject({ device: 'Chrome · Android', address: '192.0.2.9', known: false })
  // The cookie must not be found in it, nor its fingerprint in full.
  expect(JSON.stringify(body)).not.toContain(phone.samidian_session)
  expect(other.id).toMatch(/^[0-9a-f]{16}$/)

  // A thief cannot wave himself through, nor someone without a login.
  expect((await call(phone, 'POST', '/api/logins/known', { id: other.id }, PHONE)).status).toBe(403)
  expect((await call({}, 'GET', '/api/logins')).status).toBe(401)
  expect((await call(pc, 'POST', '/api/logins/known', { id: other.id })).status).toBe(200)
  expect((await call(pc, 'GET', '/api/logins')).body.every((l: { known: boolean }) => l.known)).toBe(true)

  const own = body.find((l: { here: boolean }) => l.here).id
  expect((await call(pc, 'DELETE', `/api/logins?id=${own}`)).status).toBe(400)
  expect((await call(pc, 'DELETE', `/api/logins?id=${other.id}`)).status).toBe(200)
  expect((await call(phone, 'GET', '/api/logins', undefined, PHONE)).status).toBe(401)
  expect((await call(pc, 'GET', '/api/logins')).body).toHaveLength(1)
  // Once more does no harm.
  expect((await call(pc, 'DELETE', `/api/logins?id=${other.id}`)).status).toBe(200)
})
it('tells the other devices at once, in their language', async () => {
  const [pc, tablet, phone]: [Cookies, Cookies, Cookies] = [{}, {}, {}]
  await setup(pc)
  await device(pc, 'pc', 'de')
  await enter(tablet)
  await vi.waitFor(() => expect(got).toHaveLength(1))
  await device(tablet, 'tablet', 'en')
  got = []
  await enter(phone)
  await vi.waitFor(() => expect(got).toHaveLength(2))
  const by = Object.fromEntries(got.map(g => [g.path, g.message]))
  expect(by['/pc']).toMatchObject({ title: 'Neue Anmeldung bei Topaz', url: '#home' })
  expect(by['/pc']!.body).toContain('Chrome · Android, von 192.0.2.9')
  expect(by['/tablet']).toMatchObject({ title: 'New login to Topaz' })
  // A wrong password is no login.
  got = []
  await call({}, 'POST', '/api/login', { ...login, password: 'wrong wrong' })
  await new Promise(r => setTimeout(r, 100))
  expect(got).toEqual([])
})
it('knows devices that logged in before there was a list, and forgets ended ones', async () => {
  const [pc, phone]: [Cookies, Cookies] = [{}, {}]
  await setup(pc)
  await enter(phone)
  // As an older version left it.
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(join(dataDir, 'samidian.db'))
  db.exec('DELETE FROM logins')
  const list = (await call(pc, 'GET', '/api/logins')).body
  expect(list.map((l: { created: number; known: boolean }) => [l.created, l.known])).toEqual([[0, true], [0, true]])
  await call(pc, 'POST', '/api/logout-others')
  expect((await call(pc, 'GET', '/api/logins')).body).toHaveLength(1)
  await call(pc, 'POST', '/api/logout')
  expect(db.prepare('SELECT count(*) n FROM logins').get()).toMatchObject({ n: 0 })
  db.close()
})
it('does not let a stranger who knows the password wave himself through with two logins', async () => {
  const [pc, a, b]: Cookies[] = [{}, {}, {}]
  await setup(pc!)
  await enter(a!)
  await enter(b!)
  const others = async (c: Cookies) => (await call(c, 'GET', '/api/logins')).body.filter((l: { here: boolean }) => !l.here)
  for (const [from, to] of [[a!, b!], [b!, a!]] as const) {
    const id = (await call(to, 'GET', '/api/logins')).body.find((l: { here: boolean }) => l.here).id
    expect((await call(from, 'POST', '/api/logins/known', { id })).status).toBe(403)
  }
  expect((await others(pc!)).map((l: { known: boolean }) => l.known)).toEqual([false, false])
  // Once the owner has confirmed a device, that one may confirm others, too. A new password does the same.
  const ids = (await others(pc!)).map((l: { id: string }) => l.id)
  expect((await call(pc!, 'POST', '/api/logins/known', { id: ids[0] })).status).toBe(200)
  const next = {}
  await enter(next)
  expect((await call(next, 'POST', '/api/password', { current: login.password, next: 'another long pw' })).status).toBe(200)
  expect((await call(next, 'GET', '/api/logins')).body).toMatchObject([{ here: true, known: true }])
})
