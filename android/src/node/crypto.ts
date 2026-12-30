/** What the server uses of node:crypto. The calculations come from the "noble" packages, which others have checked. */
import { gcm } from '@noble/ciphers/aes.js'
import { chacha20poly1305 } from '@noble/ciphers/chacha.js'
import { hkdf } from '@noble/hashes/hkdf.js'
import { hmac } from '@noble/hashes/hmac.js'
import { sha1 as sha1Of } from '@noble/hashes/legacy.js'
import { scryptAsync } from '@noble/hashes/scrypt.js'
import { sha256 as sha256Of } from '@noble/hashes/sha2.js'

type Data = string | Uint8Array
type Encoding = 'hex' | 'base64' | 'base64url'
const bytes = (d: Data): Uint8Array => (typeof d === 'string' ? new TextEncoder().encode(d) : d)
const HASHES = { sha256: sha256Of, sha1: sha1Of }
const hashOf = (name: string) => {
  const h = HASHES[name as keyof typeof HASHES]
  if (!h) throw new Error(`There is no ${name} here`)
  return h
}

export function randomBytes(size: number): Buffer {
  const b = Buffer.alloc(size)
  // More than this at once is refused.
  for (let at = 0; at < size; at += 65_536) globalThis.crypto.getRandomValues(b.subarray(at, Math.min(size, at + 65_536)))
  return b
}
export function randomInt(max: number): number {
  if (!Number.isInteger(max) || max <= 0 || max > 0xffffffff) throw new RangeError('Invalid range')
  const limit = Math.floor(0x100000000 / max) * max
  const buf = new Uint32Array(1)
  for (;;) {
    globalThis.crypto.getRandomValues(buf)
    if (buf[0]! < limit) return buf[0]! % max
  }
}
export const randomUUID = () => globalThis.crypto.randomUUID()

function digester(h: { update(d: Uint8Array): unknown; digest(): Uint8Array }) {
  const it = {
    update(d: Data) { h.update(bytes(d)); return it },
    digest(encoding?: Encoding) { const b = Buffer.from(h.digest()); return encoding ? b.toString(encoding) : b },
  }
  return it
}
export const createHash = (name: string) => digester(hashOf(name).create())
export const createHmac = (name: string, key: Data) => digester(hmac.create(hashOf(name), bytes(key)))
export const hkdfSync = (name: string, key: Data, salt: Data, info: Data, length: number): ArrayBuffer => hkdf(hashOf(name), bytes(key), bytes(salt), bytes(info), length).slice().buffer as ArrayBuffer

export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) throw new RangeError('Input buffers must have the same byte length')
  let differs = 0
  for (let i = 0; i < a.length; i++) differs |= a[i]! ^ b[i]!
  return differs === 0
}

export function scrypt(password: Data, salt: Data, length: number, { N, r, p, maxmem }: { N: number; r: number; p: number; maxmem?: number }, done: (e: Error | null, key: Buffer) => void) {
  scryptAsync(bytes(password), bytes(salt), { N, r, p, dkLen: length, maxmem: maxmem ?? 256 * N * r }).then(k => done(null, Buffer.from(k)), (e: Error) => done(e, Buffer.alloc(0)))
}

const TAG = 16
const cipherOf = (name: string, key: Uint8Array, nonce: Uint8Array) => {
  if (name === 'aes-256-gcm') return gcm(key, nonce)
  if (name === 'chacha20-poly1305') return chacha20poly1305(key, nonce)
  throw new Error(`There is no ${name} here`)
}
/** Both work on the whole text at the end, so nothing is given out before it was checked. */
export function createCipheriv(name: string, key: Uint8Array, nonce: Uint8Array, _options?: object) {
  const parts: Uint8Array[] = []
  let tag: Buffer | null = null
  return {
    update(d: Data, encoding?: string) {
      if (encoding && encoding !== 'utf8' && encoding !== 'utf-8') throw new Error(`Unsupported encoding: ${encoding}`)
      parts.push(Uint8Array.from(bytes(d)))
      return Buffer.alloc(0)
    },
    final() {
      const all = Buffer.from(cipherOf(name, key, nonce).encrypt(Buffer.concat(parts)))
      tag = all.subarray(all.length - TAG)
      return all.subarray(0, all.length - TAG)
    },
    getAuthTag() { if (!tag) throw new Error('There is no tag yet'); return tag },
  }
}
export function createDecipheriv(name: string, key: Uint8Array, nonce: Uint8Array, _options?: object) {
  const parts: Uint8Array[] = []
  let tag: Uint8Array | null = null
  return {
    setAuthTag(t: Uint8Array) { if (t.length !== TAG) throw new Error('Invalid authentication tag length'); tag = t },
    update(d: Uint8Array) { parts.push(Uint8Array.from(d)); return Buffer.alloc(0) },
    final() {
      if (!tag) throw new Error('Unsupported state or unable to authenticate data')
      return Buffer.from(cipherOf(name, key, nonce).decrypt(Buffer.concat([...parts, tag])))
    },
  }
}
