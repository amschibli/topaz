import ece from 'http_ece'
import { createECDH, createPublicKey, randomBytes, verify } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { MockDav } from '../src/mock-dav.ts'
import { checkReminders, isPushService } from '../src/reminders.ts'

type Cookies = Record<string, string>
let dataDir: string
let service: Server
let origin: string
let answer = 201
let got: { path: string; headers: Record<string, unknown>; message: unknown }[] = []
let ctx: Awaited<ReturnType<typeof buildApp>>
const ecdh = createECDH('prime256v1')
const p256dh = ecdh.generateKeys('base64url')
const auth = randomBytes(16).toString('base64url')

beforeEach(async () => {
  answer = 201
  got = []
  service = createServer((req, res) => {
    const parts: Buffer[] = []
    req.on('data', (d: Buffer) => parts.push(d)).on('end', () => {
      const plain = ece.decrypt(Buffer.concat(parts), { version: 'aes128gcm', privateKey: ecdh, authSecret: auth })
      got.push({ path: req.url!, headers: req.headers, message: JSON.parse(plain.toString()) })
      res.writeHead(answer).end()
    })
  })
  await new Promise<void>(r => service.listen(0, '127.0.0.1', r))
  origin = `http://127.0.0.1:${(service.address() as AddressInfo).port}`
  dataDir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  ctx = await buildApp({ dataDir, secureCookie: false, pushTo: origin })
})
afterEach(async () => { await ctx.app.close(); service.close(); rmSync(dataDir, { recursive: true }) })
async function call(cookies: Cookies, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) {
  const res = await ctx.app.inject({ method, url, payload, cookies })
  for (const c of res.cookies) cookies[c.name] = c.value
  return { status: res.statusCode, body: res.json() }
}
const login = { username: 'sam', password: 'long enough pw' }
const setup = (c: Cookies) => call(c, 'POST', '/api/setup', { code: ctx.setupCode, ...login })
const device = (c: Cookies, name: string) => call(c, 'PUT', '/api/reminders/device', { endpoint: `${origin}/${name}`, p256dh, auth })
const at = 1_800_000_000_000
const reminder = { at, tag: 'daily', title: 'Your day', body: 'Grüße: 3 cards', url: '#learn' }

it('sends encrypted, signed messages once, to all devices', async () => {
  const phone: Cookies = {}
  const pc: Cookies = {}
  await setup(phone)
  await call(pc, 'POST', '/api/login', login)
  await device(phone, 'phone')
  await device(pc, 'pc')
  const { body } = await call(phone, 'GET', '/api/reminders')
  expect(body).toMatchObject({ devices: 2, on: true })
  expect((await call(phone, 'PUT', '/api/reminders', { group: 'plan', list: [reminder, { ...reminder, at: at + 86_400_000 }] })).status).toBe(200)
  await ctx.reminders.sendDue(at - 1)
  expect(got).toEqual([])
  await ctx.reminders.sendDue(at + 1000)
  await ctx.reminders.sendDue(at + 7000)
  expect(got.map(g => g.path).sort()).toEqual(['/pc', '/phone'])
  const { at: _, ...message } = reminder
  expect(got[0]!.message).toEqual(message)
  expect(got[0]!.headers).toMatchObject({ ttl: String(3 * 3600 - 1), topic: 'daily', urgency: 'high' })
  // The signature belongs to the public key that the browser got.
  const [, token, key] = /^vapid t=([^,]+), k=(.+)$/.exec(String(got[0]!.headers.authorization))!
  expect(key).toBe(body.publicKey)
  const raw = Buffer.from(key!, 'base64url')
  const publicKey = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') } })
  const [head, claims, signature] = token!.split('.')
  expect(verify('sha256', Buffer.from(`${head}.${claims}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature!, 'base64url'))).toBe(true)
  expect(JSON.parse(Buffer.from(claims!, 'base64url').toString()).aud).toBe(origin)
})
it('replaces only reminders of the same kind', async () => {
  const c: Cookies = {}
  await setup(c)
  await device(c, 'phone')
  const put = (group: string, list: object[]) => call(c, 'PUT', '/api/reminders', { group, list })
  await put('plan', [reminder])
  await put('focus', [{ ...reminder, tag: 'focus' }])
  await put('plan', [])
  await ctx.reminders.sendDue(at)
  expect(got.map(g => g.headers.topic)).toEqual(['focus'])
  expect((await put('other', [])).status).toBe(400)
})
it('tries again when the service is down, but does not send old news', async () => {
  const c: Cookies = {}
  await setup(c)
  await device(c, 'phone')
  await call(c, 'PUT', '/api/reminders', { group: 'plan', list: [reminder] })
  answer = 503
  await ctx.reminders.sendDue(at)
  await ctx.reminders.sendDue(at + 5000)
  expect(got.length).toBe(1)
  answer = 201
  await ctx.reminders.sendDue(at + 61_000)
  await ctx.reminders.sendDue(at + 200_000)
  expect(got.length).toBe(2)
  await call(c, 'PUT', '/api/reminders', { group: 'plan', list: [reminder] })
  await ctx.reminders.sendDue(at + 3 * 3600_000)
  expect(got.length).toBe(2)
  expect(ctx.store.dueReminders(at * 2)).toEqual([])
})
it('looks at the calendar before it reminds of an event', async () => {
  const c: Cookies = {}
  await setup(c)
  await device(c, 'phone')
  const versions: Record<string, string | null | Error> = {}
  const asked: string[] = []
  ctx.reminders.look = async (_, calendar, id) => { asked.push(`${calendar}/${id}`); const v = versions[id]; if (v instanceof Error) throw v; return v ?? null }
  const event = (id: string, more = {}) => ({ at, tag: 'event', title: id, body: '10:00', url: '#event/2026-12-28/' + id, events: [{ calendar: '1/school', id, etag: '"1"' }], changed: 'Look again.', ...more })
  Object.assign(versions, { same: '"1"', changed: '"2"', gone: null, away: new Error('offline') })
  expect((await call(c, 'PUT', '/api/reminders', { group: 'events', list: [...Object.keys(versions).map(id => event(id)), event('two', { events: ['gone', 'same'].map(id => ({ calendar: '1/school', id, etag: '"1"' })) })] })).status).toBe(200)
  await ctx.reminders.sendDue(at)
  expect(asked).toHaveLength(6)
  expect(Object.fromEntries(got.map(g => { const m = g.message as Record<string, string>; return [m.title, m.body] }))).toEqual({ same: '10:00', changed: '10:00\nLook again.', away: '10:00', two: '10:00\nLook again.' })
  // The push service and the device get no more than the text.
  expect(Object.keys(got[0]!.message as object).sort()).toEqual(['body', 'tag', 'title', 'url'])
  for (const bad of [{ events: 'x' }, { events: [{ calendar: 'a', id: '', etag: 'b' }] }, { changed: 5 }]) expect(checkReminders([event('x', bad)])).toBeNull()
})
it('finds the event of a reminder in the calendar of its user only', async () => {
  const cloud = new MockDav()
  await cloud.listen()
  cloud.calendars.add('personal', 'Mine', '#111111')
  cloud.calendars.put('personal', 'a.ics', 'BEGIN:VCALENDAR\r\nEND:VCALENDAR')
  const c: Cookies = {}
  await setup(c)
  expect((await call(c, 'PUT', '/api/vault', { kind: 'nextcloud', url: cloud.origin, username: cloud.username, password: cloud.password, folder: '' })).status).toBe(200)
  expect(await ctx.reminders.look!(1, 'personal', 'a.ics')).toMatch(/^"/)
  expect(await ctx.reminders.look!(1, 'personal', 'b.ics')).toBeNull()
  await expect(ctx.reminders.look!(2, 'personal', 'a.ics')).rejects.toThrow(/No vault/)
  await expect(ctx.reminders.look!(1, '7/personal', 'a.ics')).rejects.toThrow()
  await expect(ctx.reminders.look!(1, 'personal', '../x')).rejects.toThrow()
  await cloud.close()
})
it('ends the reminders of a device with its login, and when the browser is gone', async () => {
  const phone: Cookies = {}
  const pc: Cookies = {}
  await setup(phone)
  await call(pc, 'POST', '/api/login', login)
  await device(phone, 'phone')
  await device(pc, 'pc')
  await call({ ...phone }, 'POST', '/api/logout')
  expect((await call(pc, 'GET', '/api/reminders')).body).toMatchObject({ devices: 1, on: true })
  answer = 410
  const { at: _, ...test } = reminder
  expect((await call(pc, 'POST', '/api/reminders/test', test)).status).toBe(409)
  expect((await call(pc, 'GET', '/api/reminders')).body).toMatchObject({ devices: 0, on: false })
  await device(pc, 'pc')
  answer = 201
  expect((await call(pc, 'POST', '/api/reminders/test', test)).status).toBe(200)
  await call(pc, 'DELETE', '/api/reminders/device')
  expect((await call(pc, 'POST', '/api/reminders/test', test)).status).toBe(409)
})
it('keeps texts and keys unreadable in the database', async () => {
  const c: Cookies = {}
  await setup(c)
  await device(c, 'phone')
  await call(c, 'PUT', '/api/reminders', { group: 'plan', list: [{ ...reminder, body: 'Networks exam' }] })
  const files = ['samidian.db', 'samidian.db-wal'].map(f => readFileSync(join(dataDir, f), 'latin1')).join('')
  expect(files).toContain('push_devices')
  expect(files).not.toContain('Networks exam')
  expect(files).not.toContain(auth)
})
it('only talks to known push services', async () => {
  for (const ok of ['https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://db5p.notify.windows.com/w/?token=x', 'https://web.push.apple.com/x']) expect(isPushService(ok), ok).toBe(true)
  for (const bad of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'https://a@fcm.googleapis.com/x', 'https://fcm.googleapis.com.example.org/x', 'https://evilfcm.googleapis.com/x', 'https://xpush.apple.com/x', 'https://10.0.0.5/', 'file:///etc/passwd', 'x']) expect(isPushService(bad), bad).toBe(false)
  const c: Cookies = {}
  expect((await device(c, 'phone')).status).toBe(401)
  await setup(c)
  expect((await call(c, 'PUT', '/api/reminders/device', { endpoint: 'https://10.0.0.5/x', p256dh, auth })).status).toBe(400)
  expect((await call(c, 'PUT', '/api/reminders/device', { endpoint: origin + '/x', p256dh: 'short', auth })).status).toBe(400)
})
it('checks reminders', () => {
  expect(checkReminders([{ ...reminder, extra: 1 }])).toEqual([reminder])
  for (const bad of [{ at: 'x' }, { tag: 'A b' }, { title: '' }, { url: 'https://example.org' }, { url: '#a"b' }, { body: 'x'.repeat(1001) }]) expect(checkReminders([{ ...reminder, ...bad }])).toBeNull()
  expect(checkReminders(Array(61).fill(reminder))).toBeNull()
  expect(checkReminders([null])).toBeNull()
})
