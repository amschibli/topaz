import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { passkeyOrigin } from '../src/passkeys.ts'

const PASSWORD = 'long enough pw'
const ORIGIN = 'https://notes.example.org'
let dataDir: string
let ctx: Awaited<ReturnType<typeof buildApp>>
beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  ctx = await buildApp({ dataDir, secureCookie: true })
})
afterEach(async () => { await ctx.app.close(); rmSync(dataDir, { recursive: true }) })

type Cookies = Record<string, string>
async function call(cookies: Cookies, method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object, origin = ORIGIN) {
  const res = await ctx.app.inject({ method, url, payload, cookies, headers: { origin } })
  for (const c of res.cookies) cookies[c.name] = c.value
  return { status: res.statusCode, body: res.json() }
}

const sha = (b: Buffer | string) => createHash('sha256').update(b).digest()
/** Just enough CBOR for a passkey. */
function cbor(v: unknown): Buffer {
  const head = (type: number, n: number) => (n < 24 ? Buffer.from([type << 5 | n]) : n < 256 ? Buffer.from([type << 5 | 24, n]) : Buffer.from([type << 5 | 25, n >> 8, n & 255]))
  if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v)
  if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v])
  if (typeof v === 'string') return Buffer.concat([head(3, Buffer.byteLength(v)), Buffer.from(v)])
  const entries = [...(v as Map<unknown, unknown>)]
  return Buffer.concat([head(5, entries.length), ...entries.flatMap(([k, x]) => [cbor(k), cbor(x)])])
}
/** A phone that has passkeys, but does what the test wants. */
class Device {
  id = randomBytes(16)
  counter = 0
  key: KeyObject
  jwk: { x?: string; y?: string }
  constructor() { const k = generateKeyPairSync('ec', { namedCurve: 'P-256' }); this.key = k.privateKey; this.jwk = k.publicKey.export({ format: 'jwk' }) }
  #data(rpID: string, flags: number, rest = Buffer.alloc(0)) { const n = Buffer.alloc(4); n.writeUInt32BE(++this.counter); return Buffer.concat([sha(rpID), Buffer.from([flags]), n, rest]) }
  create(challenge: string, o: { origin?: string; rpID?: string; flags?: number } = {}) {
    const cose = cbor(new Map<number, unknown>([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(this.jwk.x!, 'base64url')], [-3, Buffer.from(this.jwk.y!, 'base64url')]]))
    const authData = this.#data(o.rpID ?? 'notes.example.org', o.flags ?? 0x45, Buffer.concat([Buffer.alloc(16), Buffer.from([0, this.id.length]), this.id, cose]))
    const id = this.id.toString('base64url')
    return { id, rawId: id, type: 'public-key', clientExtensionResults: {}, response: {
      clientDataJSON: Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge, origin: o.origin ?? ORIGIN })).toString('base64url'),
      attestationObject: cbor(new Map<string, unknown>([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]])).toString('base64url'), transports: ['internal'],
    } }
  }
  get(challenge: string, o: { origin?: string; rpID?: string; flags?: number; key?: KeyObject } = {}) {
    const authData = this.#data(o.rpID ?? 'notes.example.org', o.flags ?? 0x05)
    const client = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge, origin: o.origin ?? ORIGIN }))
    const id = this.id.toString('base64url')
    return { id, rawId: id, type: 'public-key', clientExtensionResults: {}, response: {
      clientDataJSON: client.toString('base64url'), authenticatorData: authData.toString('base64url'),
      signature: sign('sha256', Buffer.concat([authData, sha(client)]), o.key ?? this.key).toString('base64url'),
    } }
  }
}
async function withPasskey() {
  const c: Cookies = {}
  await call(c, 'POST', '/api/setup', { code: ctx.setupCode, username: 'sam', password: PASSWORD })
  const device = new Device()
  const { challenge } = (await call(c, 'POST', '/api/passkeys/options', { password: PASSWORD })).body
  expect((await call(c, 'POST', '/api/passkeys', { name: 'Phone', response: device.create(challenge) })).body).toEqual({ ok: true })
  return { c, device }
}
const ask = async (): Promise<string> => (await call({}, 'POST', '/api/login/passkey/options')).body.challenge

it('adds a passkey after the password, and logs in with it', async () => {
  expect((await call({}, 'GET', '/api/session')).body).toEqual({ state: 'setup', passkeys: false })
  const { c, device } = await withPasskey()
  expect((await call(c, 'GET', '/api/passkeys')).body).toEqual([{ id: device.id.toString('base64url'), name: 'Phone', host: 'notes.example.org', created: expect.any(Number), used: null }])
  expect((await call({}, 'GET', '/api/session')).body).toEqual({ state: 'login', passkeys: true })
  const fresh: Cookies = {}
  expect((await call(fresh, 'POST', '/api/login/passkey', { response: device.get(await ask()) })).status).toBe(200)
  expect((await call(fresh, 'GET', '/api/session')).body).toMatchObject({ state: 'ready', username: 'sam' })
  expect((await call(c, 'GET', '/api/passkeys')).body[0].used).toEqual(expect.any(Number))
})
it('refuses to add one without the password, a login, or a fresh question', async () => {
  const { c, device } = await withPasskey()
  expect((await call(c, 'POST', '/api/passkeys/options', { password: 'wrong' })).status).toBe(403)
  expect((await call({}, 'POST', '/api/passkeys/options', { password: PASSWORD })).status).toBe(401)
  expect((await call(c, 'POST', '/api/passkeys', { name: 'x', response: new Device().create('AAAA') })).status).toBe(400)
  // A question for a login cannot be used to add one.
  expect((await call(c, 'POST', '/api/passkeys', { name: 'x', response: new Device().create(await ask()) })).status).toBe(400)
  const { challenge } = (await call(c, 'POST', '/api/passkeys/options', { password: PASSWORD })).body
  // Without a fingerprint or PIN.
  expect((await call(c, 'POST', '/api/passkeys', { name: 'x', response: new Device().create(challenge, { flags: 0x41 }) })).status).toBe(400)
  const again = (await call(c, 'POST', '/api/passkeys/options', { password: PASSWORD })).body
  expect(again.excludeCredentials).toEqual([expect.objectContaining({ id: device.id.toString('base64url') })])
  expect((await call(c, 'POST', '/api/passkeys', { name: 'x', response: device.create(again.challenge) })).status).toBe(400)
  expect((await call(c, 'GET', '/api/passkeys')).body).toHaveLength(1)
})
it('refuses logins that are forged, repeated or from another address', async () => {
  const { c, device } = await withPasskey()
  const login = async (response: unknown) => (await call({}, 'POST', '/api/login/passkey', { response })).status
  const good = device.get(await ask())
  expect(await login(good)).toBe(200)
  expect(await login(good)).toBe(403)
  expect(await login(device.get('AAAA'))).toBe(403)
  expect(await login(device.get(await ask(), { key: new Device().key }))).toBe(403)
  expect(await login(device.get(await ask(), { origin: 'https://notes.example.org.evil.example' }))).toBe(403)
  expect(await login(device.get(await ask(), { rpID: 'evil.example' }))).toBe(403)
  expect(await login(device.get(await ask(), { flags: 0x01 }))).toBe(403)
  // The counter went back, so this is a copy of the passkey.
  device.counter = 0
  expect(await login(device.get(await ask()))).toBe(403)
  device.counter = 50
  await call(c, 'DELETE', '/api/passkeys?id=' + device.id.toString('base64url'))
  expect(await login(device.get(await ask()))).toBe(403)
})
it('does not trip over nonsense', async () => {
  const { device } = await withPasskey()
  const id = device.id.toString('base64url')
  for (const response of [undefined, null, 'x', {}, { id }, { id, rawId: id, type: 'public-key', response: {} }, { ...device.get(await ask()), response: { clientDataJSON: '%', authenticatorData: '', signature: 1 } }]) {
    expect((await call({}, 'POST', '/api/login/passkey', { response })).status).toBe(403)
  }
})
it('only works where browsers allow it', () => {
  expect(passkeyOrigin('https://notes.example.org:8443')).toEqual({ origin: 'https://notes.example.org:8443', rpID: 'notes.example.org' })
  expect(passkeyOrigin('http://localhost:18000').rpID).toBe('localhost')
  for (const o of [undefined, 'null', 'http://notes.example.org', 'ftp://localhost:18000', 'https://10.0.0.5', 'https://[::1]']) expect(() => passkeyOrigin(o), o).toThrow()
})
