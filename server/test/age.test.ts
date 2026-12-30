import { Decrypter, Encrypter } from 'age-encryption'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { expect, it } from 'vitest'
import { AgeError, lock, lockedSize, unlock } from '../src/age.ts'
import { tar, tarSize } from '../src/tar.ts'

const PASS = 'made-up words for a test'
async function* inPieces(b: Uint8Array, size = 10_000) { for (let i = 0; i < b.length; i += size) yield b.subarray(i, i + size) }
const all = async (x: AsyncIterable<Uint8Array>) => { const out: Uint8Array[] = []; for await (const c of x) out.push(c); return Buffer.concat(out) }
// Little work, so that the tests are quick.
const locked = (b: Uint8Array, size?: number) => all(lock(inPieces(b, size), PASS, 10))
const SIZES = [0, 1, 65_535, 65_536, 65_537, 131_072, 300_001]

it('writes files that the official age library opens, and opens its files', async () => {
  for (const n of SIZES) {
    const plain = randomBytes(n)
    const file = await locked(plain, 7777)
    const official = new Decrypter()
    official.addPassphrase(PASS)
    expect(Buffer.from(await official.decrypt(file)).equals(plain), String(n)).toBe(true)
    const e = new Encrypter()
    e.setPassphrase(PASS)
    e.setScryptWorkFactor(10)
    expect((await all(unlock(inPieces(await e.encrypt(plain), 1000), PASS))).equals(plain), String(n)).toBe(true)
  }
})
it('knows the length before', async () => {
  for (const n of SIZES) expect(await all(lock(inPieces(randomBytes(n)), PASS, 17)).then(b => b.length), String(n)).toBe(lockedSize(n))
})
it('notices a wrong passphrase and every kind of damage', async () => {
  const file = await locked(randomBytes(200_000))
  const open = (b: Uint8Array, pass = PASS) => all(unlock(inPieces(b), pass))
  await expect(open(file, 'another one')).rejects.toThrow(new AgeError('The passphrase is wrong'))
  const start = file.indexOf('\n', file.indexOf('---')) + 1
  for (const at of [40, 60, start - 5, start + 3, start + 100, 100_000, file.length - 1]) {
    const bad = Buffer.from(file)
    bad[at] = bad[at]! ^ 1
    await expect(open(bad), String(at)).rejects.toThrow(AgeError)
  }
  // Cut off at the end of a piece, pieces in another order, and one too many.
  const piece = 65_552
  const p = (i: number) => file.subarray(start + 16 + i * piece, start + 16 + (i + 1) * piece)
  const head = file.subarray(0, start + 16)
  await expect(open(Buffer.concat([head, p(0), p(1)]))).rejects.toThrow('damaged')
  await expect(open(Buffer.concat([head, p(1), p(0), p(2), p(3)]))).rejects.toThrow('damaged')
  await expect(open(Buffer.concat([file, p(0)]))).rejects.toThrow('damaged')
  await expect(open(head.subarray(0, 50))).rejects.toThrow('damaged')
  await expect(open(Buffer.alloc(0))).rejects.toThrow('damaged')
})
it('makes archives that tar unpacks', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'topaz-tar-'))
  try {
    const files = [['a.db', randomBytes(1000)], ['empty', Buffer.alloc(0)], ['b.zip', randomBytes(512)]] as const
    for (const [name, b] of files) writeFileSync(join(dir, name), b)
    const archive = await all(tar(files.map(([name, b]) => ({ name: 'topaz/' + name, path: join(dir, name), size: b.length })), new Date(2026, 11, 25)))
    expect(archive.length).toBe(tarSize(files.map(([, b]) => ({ size: b.length }))))
    writeFileSync(join(dir, 'x.tar'), archive)
    const out = (name: string) => execFileSync('tar', ['xOf', join(dir, 'x.tar'), 'topaz/' + name])
    const sum = (b: Buffer) => createHash('sha256').update(b).digest('hex')
    for (const [name, b] of files) expect(sum(out(name))).toBe(sum(b))
  } finally { rmSync(dir, { recursive: true }) }
})

it('opens a copy that arrives in large pieces', async () => {
  const data = randomBytes(200_000)
  const file = await locked(data)
  async function* whole() { yield file }
  const parts: Buffer[] = []
  for await (const p of unlock(whole(), PASS)) parts.push(p)
  expect(Buffer.concat(parts).equals(data)).toBe(true)
})
