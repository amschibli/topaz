/**
 * Files locked with a passphrase, in the format of age (https://age-encryption.org/v1). So the copies can be opened with a
 * common tool, without Topaz. Everything comes and goes in pieces, because a backup can be larger than the memory.
 */
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

const CHUNK = 64 * 1024
const TAG = 16
const VERSION = 'age-encryption.org/v1'
/** 2^17 rounds take about half a second and 128 MB, for us and for anyone who guesses. */
const WORK = 17
/** Others may have used more, but not as much as would stop this server. */
const MAX_WORK = 20

export class AgeError extends Error {}

const b64 = (b: Buffer) => b.toString('base64').replace(/=+$/, '')
const derive = (key: Buffer, salt: Buffer, info: string) => Buffer.from(hkdfSync('sha256', key, salt, info, 32))
const wrapKey = (passphrase: string, salt: Buffer, work: number) => new Promise<Buffer>((resolve, reject) => {
  const N = 2 ** work
  scrypt(passphrase, Buffer.concat([Buffer.from(VERSION + '/scrypt'), salt]), 32, { N, r: 8, p: 1, maxmem: 129 * N * 8 }, (e, key) => (e ? reject(e) : resolve(key)))
})
function seal(key: Buffer, nonce: Buffer, data: Buffer): Buffer {
  const c = createCipheriv('chacha20-poly1305', key, nonce, { authTagLength: TAG })
  return Buffer.concat([c.update(data), c.final(), c.getAuthTag()])
}
function unseal(key: Buffer, nonce: Buffer, data: Buffer): Buffer {
  const d = createDecipheriv('chacha20-poly1305', key, nonce, { authTagLength: TAG })
  d.setAuthTag(data.subarray(-TAG))
  return Buffer.concat([d.update(data.subarray(0, -TAG)), d.final()])
}
const mac = (fileKey: Buffer, head: string) => createHmac('sha256', derive(fileKey, Buffer.alloc(0), 'header')).update(head).digest()
/** The number of a piece, and whether it is the last one. */
function nonceOf(n: number, last: boolean): Buffer {
  const b = Buffer.alloc(12)
  b.writeUIntBE(n, 5, 6)
  b[11] = last ? 1 : 0
  return b
}

/** Cuts what comes into pieces of the same size. The last one says so. There is always at least one. */
async function* pieces(source: AsyncIterable<Uint8Array>, size: number): AsyncGenerator<{ data: Buffer; last: boolean }> {
  let held: Buffer[] = []
  let length = 0
  for await (const c of source) {
    held.push(Buffer.from(c.buffer, c.byteOffset, c.length))
    length += c.length
    // One byte more has to be there, or this piece could be the last.
    if (length <= size) continue
    const all = Buffer.concat(held)
    let at = 0
    for (; all.length - at > size; at += size) yield { data: all.subarray(at, at + size), last: false }
    held = [all.subarray(at)]
    length = all.length - at
  }
  yield { data: Buffer.concat(held), last: true }
}

const header = (salt: Buffer, body: Buffer, work: number) => `${VERSION}\n-> scrypt ${b64(salt)} ${work}\n${b64(body)}\n---`
/** How long the locked file will be. */
export const lockedSize = (plain: number) => header(Buffer.alloc(16), Buffer.alloc(32), WORK).length + 1 + 43 + 1 + 16 + plain + TAG * Math.max(1, Math.ceil(plain / CHUNK))

export async function* lock(source: AsyncIterable<Uint8Array>, passphrase: string, work = WORK): AsyncGenerator<Buffer> {
  const [fileKey, salt, nonce] = [randomBytes(16), randomBytes(16), randomBytes(16)]
  const head = header(salt, seal(await wrapKey(passphrase, salt, work), Buffer.alloc(12), fileKey), work)
  yield Buffer.concat([Buffer.from(`${head} ${b64(mac(fileKey, head))}\n`), nonce])
  const key = derive(fileKey, nonce, 'payload')
  let n = 0
  for await (const { data, last } of pieces(source, CHUNK)) yield seal(key, nonceOf(n++, last), data)
}

/** Throws if the passphrase is wrong, or if anything is missing, changed or in another order. */
export async function* unlock(source: AsyncIterable<Uint8Array>, passphrase: string, maxWork = MAX_WORK): AsyncGenerator<Buffer> {
  const damaged = () => new AgeError('The locked file is damaged')
  const input = source[Symbol.asyncIterator]()
  let start = Buffer.alloc(0)
  let m: RegExpExecArray | null = null
  while (!m) {
    const { value, done } = await input.next()
    if (done || start.length + value.length > 4096) throw damaged()
    start = Buffer.concat([start, value])
    m = /^(age-encryption\.org\/v1\n-> scrypt ([A-Za-z0-9+/]{22}) (\d{1,2})\n([A-Za-z0-9+/]{43})\n---) ([A-Za-z0-9+/]{43})\n/.exec(start.toString('latin1'))
  }
  const [whole, head, salt, work, body, sum] = m as unknown as [string, string, string, string, string, string]
  if (Number(work) < 1 || Number(work) > maxWork) throw damaged()
  const [saltBuf, bodyBuf, sumBuf] = [Buffer.from(salt, 'base64'), Buffer.from(body, 'base64'), Buffer.from(sum, 'base64')]
  if (saltBuf.length !== 16 || bodyBuf.length !== 32 || sumBuf.length !== 32) throw damaged()
  let fileKey: Buffer
  try { fileKey = unseal(await wrapKey(passphrase, saltBuf, Number(work)), Buffer.alloc(12), bodyBuf) } catch { throw new AgeError('The passphrase is wrong') }
  if (!timingSafeEqual(mac(fileKey, head), sumBuf)) throw damaged()
  async function* rest() {
    yield start.subarray(whole.length)
    for (;;) { const { value, done } = await input.next(); if (done) return; yield value }
  }
  let key: Buffer | null = null
  let n = 0
  async function* afterNonce(): AsyncGenerator<Buffer> {
    let nonce = Buffer.alloc(0)
    for await (const c of rest()) {
      if (key) { yield Buffer.from(c); continue }
      nonce = Buffer.concat([nonce, c])
      if (nonce.length < 16) continue
      key = derive(fileKey, nonce.subarray(0, 16), 'payload')
      yield nonce.subarray(16)
    }
    if (!key) throw damaged()
  }
  for await (const { data, last } of pieces(afterNonce(), CHUNK + TAG)) {
    // Only an empty file ends with an empty piece.
    if (data.length < TAG || (data.length === TAG && n > 0)) throw damaged()
    try { yield unseal(key!, nonceOf(n++, last), data) } catch { throw damaged() }
  }
}
