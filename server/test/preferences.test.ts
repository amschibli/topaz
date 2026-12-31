import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { readStyle, withStyle } from '../src/ai.ts'
import { buildApp } from '../src/app.ts'

let dataDir: string
let ctx: Awaited<ReturnType<typeof buildApp>>
type Cookies = Record<string, string>
beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  ctx = await buildApp({ dataDir, secureCookie: true })
})
afterEach(async () => { await ctx.app.close(); rmSync(dataDir, { recursive: true }) })
async function call(cookies: Cookies, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) {
  const res = await ctx.app.inject({ method, url, payload, cookies })
  for (const c of res.cookies) cookies[c.name] = c.value
  return { status: res.statusCode, body: res.json() }
}
const setup = (c: Cookies) => call(c, 'POST', '/api/setup', { code: ctx.setupCode, username: 'sam', password: 'long enough pw' })

it('merges settings key by key, and removes those set to null', async () => {
  const c: Cookies = {}
  expect((await call(c, 'GET', '/api/preferences')).status).toBe(401)
  expect((await call(c, 'PATCH', '/api/preferences', { a: 1 })).status).toBe(401)
  await setup(c)
  expect((await call(c, 'GET', '/api/preferences')).body).toEqual({ areasOff: ['issues', 'mail', 'runbooks'], simple: true, welcome: true, newCards: '20' })
  await call(c, 'PATCH', '/api/preferences', { theme: 'dark', pins: ['A.md'] })
  await call(c, 'PATCH', '/api/preferences', { accent: 'lapis', theme: null, areasOff: null, simple: null, welcome: null, newCards: null })
  expect((await call(c, 'GET', '/api/preferences')).body).toEqual({ accent: 'lapis', pins: ['A.md'] })
  expect((await call(c, 'PATCH', '/api/preferences', { 'bad key': 1 })).status).toBe(400)
  expect((await call(c, 'PATCH', '/api/preferences', { __proto__x: 1 })).status).toBe(400)
  expect((await call(c, 'PATCH', '/api/preferences', { big: 'x'.repeat(200_001) })).status).toBe(413)
  expect((await call(c, 'GET', '/api/preferences')).body).toEqual({ accent: 'lapis', pins: ['A.md'] })
})
it('keeps those logged in who use it, and ends unused logins', async () => {
  const days = (n: number) => vi.setSystemTime(Date.now() + n * 86_400_000)
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    const c: Cookies = {}
    await setup(c)
    const start = async () => { const r = await ctx.app.inject({ url: '/api/session', cookies: c }); return [r.json().state, r.cookies.length, r.cookies[0]?.maxAge] }
    expect(await start()).toEqual(['ready', 0, undefined])
    for (let i = 0; i < 3; i++) { days(20); expect(await start()).toEqual(['ready', 1, 30 * 86_400]) }
    days(31)
    expect(await start()).toEqual(['login', 0, undefined])
    expect((await call(c, 'GET', '/api/preferences')).status).toBe(401)
  } finally { vi.useRealTimers() }
})
it('changes the password and logs out the other devices', async () => {
  const pc: Cookies = {}
  const phone: Cookies = {}
  await setup(pc)
  await call(phone, 'POST', '/api/login', { username: 'sam', password: 'long enough pw' })
  expect((await call(pc, 'POST', '/api/password', { current: 'wrong', next: 'another long pw' })).status).toBe(403)
  expect((await call(pc, 'POST', '/api/password', { current: 'long enough pw', next: 'short' })).status).toBe(400)
  expect((await call(phone, 'GET', '/api/preferences')).status).toBe(200)
  expect((await call(pc, 'POST', '/api/password', { current: 'long enough pw', next: 'another long pw' })).status).toBe(200)
  expect((await call(pc, 'GET', '/api/preferences')).status).toBe(200)
  expect((await call(phone, 'GET', '/api/preferences')).status).toBe(401)
  expect((await call(phone, 'POST', '/api/login', { username: 'sam', password: 'long enough pw' })).status).toBe(403)
  expect((await call(phone, 'POST', '/api/login', { username: 'sam', password: 'another long pw' })).status).toBe(200)
  expect((await call(pc, 'POST', '/api/logout-others')).status).toBe(200)
  expect((await call(phone, 'GET', '/api/preferences')).status).toBe(401)
})
it('adds the wishes of the user to the instructions of the AI', () => {
  expect(withStyle('Rules', readStyle(undefined))).toBe('Rules')
  expect(readStyle({ effort: 'max', length: 5, language: 'x'.repeat(99) })).toEqual({ effort: 'medium', length: 'normal', language: 'x'.repeat(60), instructions: '', spoken: false })
  const s = withStyle('Rules', readStyle({ length: 'short', language: 'German', instructions: 'I study biology.' }))
  expect(s).toMatch(/^Rules\n[^]*very short[^]*German[^]*I study biology\.$/)
  expect(withStyle('Rules', readStyle({ length: 'short' }), true)).toBe('Rules')
  expect(withStyle('Rules', readStyle({ length: 'detailed', spoken: true }))).toMatch(/by voice(?![^]*thorough)/)
})
