/**
 * Takes out what a camera writes into a photo or video besides the picture: the place, the time, the device, and texts.
 * The file in the vault stays as it is. What a file is, is told by its first bytes and not by its name.
 */
import { crc32 } from 'node:zlib'

/** Photos are read as a whole. This is far more than any phone makes. */
const MAX_PHOTO = 80 * 1024 * 1024
/** The table of contents of a video. */
const MAX_INDEX = 80 * 1024 * 1024
export class Unreadable extends Error { statusCode = 422; constructor() { super('This file is damaged or too large, so the place where it was taken could not be removed') } }

const ascii = (b: Buffer, from: number, to: number) => b.toString('latin1', from, to)

// ---- Which way is up. Without it photos of phones would lie on their side. ----
/** From the Exif data, 1 to 8. 1 is upright. */
export function orientationOf(exif: Buffer): number {
  const t = ascii(exif, 0, 4) === 'Exif' ? exif.subarray(6) : exif
  const little = ascii(t, 0, 2) === 'II'
  if (t.length < 14 || (!little && ascii(t, 0, 2) !== 'MM')) return 1
  const u16 = (at: number) => (little ? t.readUInt16LE(at) : t.readUInt16BE(at))
  const first = little ? t.readUInt32LE(4) : t.readUInt32BE(4)
  if (first + 2 > t.length) return 1
  for (let i = 0, at = first + 2; i < u16(first) && at + 12 <= t.length; i++, at += 12) {
    if (u16(at) === 0x0112) { const v = u16(at + 8); return v >= 1 && v <= 8 ? v : 1 }
  }
  return 1
}
/** Exif data that says nothing else. */
const onlyOrientation = (v: number) => Buffer.from([0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, v, 0, 0, 0, 0, 0, 0])

// ---- Photos ----
function jpeg(b: Buffer): Buffer {
  const out = [b.subarray(0, 2)]
  let at = 2
  while (at < b.length) {
    if (b[at] !== 0xff) throw new Unreadable()
    while (b[at + 1] === 0xff) at++
    const mark = b[at + 1]
    // What comes after the end is not part of the picture: small copies with their own data, or a short video.
    if (mark === 0xd9) { out.push(b.subarray(at, at + 2)); break }
    if (mark === undefined || at + 4 > b.length) throw new Unreadable()
    const end = at + 2 + b.readUInt16BE(at + 2)
    if (end > b.length || end < at + 4) throw new Unreadable()
    const part = b.subarray(at, end)
    const app = mark >= 0xe0 && mark <= 0xef
    if (mark === 0xe1 && ascii(part, 4, 8) === 'Exif') {
      const o = orientationOf(part.subarray(4))
      if (o !== 1) { const exif = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), onlyOrientation(o)]); out.push(Buffer.from([0xff, 0xe1, 0, exif.length + 2]), exif) }
    } else if (app ? (mark === 0xe0 && ascii(part, 4, 9) === 'JFIF\0') || (mark === 0xe2 && ascii(part, 4, 15) === 'ICC_PROFILE') || (mark === 0xee && ascii(part, 4, 9) === 'Adobe') : mark !== 0xfe) out.push(part)
    at = end
    if (mark !== 0xda) continue
    // The picture itself, up to the next mark.
    let next = at
    while (next < b.length && !(b[next] === 0xff && b[next + 1] !== undefined && b[next + 1] !== 0 && b[next + 1] !== 0xff && !(b[next + 1]! >= 0xd0 && b[next + 1]! <= 0xd7))) next++
    out.push(b.subarray(at, next))
    at = next
  }
  return Buffer.concat(out)
}

const PNG_KEPT = new Set(['tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'cICP', 'mDCV', 'cLLI', 'sBIT', 'bKGD', 'pHYs', 'hIST', 'sPLT', 'acTL', 'fcTL', 'fdAT'])
function png(b: Buffer): Buffer {
  const out = [b.subarray(0, 8)]
  for (let at = 8; at < b.length;) {
    if (at + 12 > b.length) throw new Unreadable()
    const [type, end] = [ascii(b, at + 4, at + 8), at + 12 + b.readUInt32BE(at)]
    if (end > b.length) throw new Unreadable()
    // Those with a capital letter are needed to show it.
    if (/^[A-Z]/.test(type) || PNG_KEPT.has(type)) out.push(b.subarray(at, end))
    else if (type === 'eXIf') {
      const o = orientationOf(b.subarray(at + 8, end - 4))
      if (o !== 1) { const body = Buffer.concat([Buffer.from('eXIf'), onlyOrientation(o)]); const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)]; size.writeUInt32BE(body.length - 4); sum.writeUInt32BE(crc32(body)); out.push(size, body, sum) }
    }
    if (type === 'IEND') break
    at = end
  }
  return Buffer.concat(out)
}

const WEBP_KEPT = new Set(['VP8X', 'VP8 ', 'VP8L', 'ALPH', 'ANIM', 'ANMF', 'ICCP'])
function webp(b: Buffer): Buffer {
  const out: Buffer[] = []
  let turned = 1
  const whole = Math.min(b.length, 8 + b.readUInt32LE(4))
  for (let at = 12; at + 8 <= whole;) {
    const [type, size] = [ascii(b, at, at + 4), b.readUInt32LE(at + 4)]
    const end = at + 8 + size
    if (end > whole) throw new Unreadable()
    if (type === 'EXIF') turned = orientationOf(b.subarray(at + 8, end))
    if (WEBP_KEPT.has(type)) out.push(Buffer.from(b.subarray(at, end)), Buffer.alloc(size % 2))
    at = end + (size % 2)
  }
  const head = out[0]
  if (!head) throw new Unreadable()
  if (ascii(head, 0, 4) === 'VP8X') {
    head[8] = (head[8]! & ~0x0c) | (turned === 1 ? 0 : 0x08)
    if (turned !== 1) { const exif = onlyOrientation(turned); const h = Buffer.from('EXIF\0\0\0\0', 'latin1'); h.writeUInt32LE(exif.length, 4); out.push(h, exif) }
  }
  const body = Buffer.concat(out)
  const start = Buffer.from('RIFF\0\0\0\0WEBP', 'latin1')
  start.writeUInt32LE(body.length + 4, 4)
  return Buffer.concat([start, body])
}

// ---- Boxes, of which HEIC and AVIF photos and MP4 and MOV videos are made ----
interface Box { type: string; from: number; body: number; to: number }
function boxes(b: Buffer, from: number, to: number): Box[] {
  const out: Box[] = []
  for (let at = from; at + 8 <= to;) {
    let [size, body] = [b.readUInt32BE(at), at + 8]
    if (size === 1) { if (at + 16 > to) throw new Unreadable(); size = Number(b.readBigUInt64BE(at + 8)); body += 8 }
    // The last one may go on to the end. In QuickTime four zeros also end a list.
    if (size === 0) { if (b.readUInt32BE(at + 4) === 0) break; size = to - at }
    if (size < body - at || at + size > to) throw new Unreadable()
    out.push({ type: ascii(b, at + 4, at + 8), from: at, body, to: at + size })
    at += size
  }
  return out
}
/** Becomes empty space of the same size, because the places of everything else are written down as numbers. */
const blank = (b: Buffer, x: Box) => { b.write('free', x.from + 4, 'latin1'); b.fill(0, x.body, x.to) }
const TOLD = new Set(['udta', 'meta', 'uuid'])
const INSIDE = new Set(['moov', 'trak', 'mdia', 'minf', 'moof', 'traf'])
function clearIndex(b: Buffer, from: number, to: number, depth = 0) {
  if (depth > 32) throw new Unreadable()
  for (const x of boxes(b, from, to)) if (TOLD.has(x.type)) blank(b, x); else if (INSIDE.has(x.type)) clearIndex(b, x.body, x.to, depth + 1)
}

const HEIF = /^(?:heic|heix|heim|heis|hevc|hevx|mif1|mif2|msf1|avif|avis|miaf)$/
const HEIF_KEPT = new Set(['ftyp', 'meta', 'mdat', 'free', 'skip', 'moov', 'moof', 'sidx', 'mfra'])
function heif(b: Buffer): Buffer {
  const all = boxes(b, 0, b.length)
  let known = false
  for (const x of all) {
    if (x.type === 'moov' || x.type === 'moof') clearIndex(b, x.body, x.to)
    else if (x.type === 'meta') { clearItems(b, x); known = true }
    // Such as the short video that belongs to a photo.
    else if (!HEIF_KEPT.has(x.type)) blank(b, x)
  }
  if (!known) throw new Unreadable()
  return b
}
/** The Exif data and texts are items beside the picture. */
function clearItems(b: Buffer, meta: Box) {
  const inside = boxes(b, meta.body + 4, meta.to)
  const [names, places, data] = ['iinf', 'iloc', 'idat'].map(t => inside.find(x => x.type === t))
  for (const x of inside) if (x.type === 'uuid' || x.type === 'udta') blank(b, x)
  if (!names || !places) throw new Unreadable()
  const told = new Map<number, string>()
  for (const x of boxes(b, names.body + (b[names.body] ? 8 : 6), names.to)) {
    if (x.type !== 'infe') continue
    const v = b[x.body]!
    const type = v < 2 ? 'mime' : ascii(b, x.body + (v === 2 ? 8 : 10), x.body + (v === 2 ? 12 : 14))
    if (type === 'Exif' || type === 'mime' || type === 'uri ') told.set(v === 3 ? b.readUInt32BE(x.body + 4) : b.readUInt16BE(x.body + 4), type)
  }
  if (!told.size) return
  let at = places.body
  const take = (n: number) => { if (at + n > places.to) throw new Unreadable(); let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[at++]!; return v }
  const v = take(1)
  take(3)
  const [sizes, more] = [take(1), take(1)]
  const [offset, length, base, index] = [sizes >> 4, sizes & 15, more >> 4, v ? more & 15 : 0]
  for (let n = take(v < 2 ? 2 : 4); n > 0; n--) {
    const type = told.get(take(v < 2 ? 2 : 4))
    const way = v ? take(2) & 15 : 0
    take(2)
    const start = take(base)
    for (let extents = take(2); extents > 0; extents--) {
      take(index)
      const from = start + take(offset) + (way === 1 ? data?.body ?? NaN : 0)
      const size = take(length)
      if (!type) continue
      if (way > 1 || !(from >= 0) || from + size > b.length || !size) throw new Unreadable()
      b.fill(type === 'Exif' ? 0 : 32, from, from + size)
      // Some programs refuse a picture whose Exif data is no list at all, so it is an empty one.
      if (type === 'Exif' && size >= 18) b.write('MM\0*\0\0\0\b', from + 4, 'latin1')
    }
  }
}

// ---- Reading ----
/** Hands out as many bytes as asked for, however they arrive. */
class Bytes {
  #from: AsyncIterator<Uint8Array>
  #have: Buffer = Buffer.alloc(0)
  constructor(from: AsyncIterable<Uint8Array>) { this.#from = from[Symbol.asyncIterator]() }
  async #more() { const { value, done } = await this.#from.next(); if (done) return false; this.#have = this.#have.length ? Buffer.concat([this.#have, value]) : Buffer.from(value.buffer, value.byteOffset, value.byteLength); return true }
  /** Fewer only at the end. */
  async peek(n: number) { while (this.#have.length < n && await this.#more()); return this.#have.subarray(0, n) }
  async take(n: number) {
    const parts: Buffer[] = []
    let left = n
    for await (const p of this.pass(n)) { parts.push(p); left -= p.length }
    if (left && n !== Infinity) throw new Unreadable()
    return Buffer.concat(parts)
  }
  /** The next ones, as they come. */
  async *pass(n: number): AsyncGenerator<Buffer> {
    while (n > 0) {
      if (!this.#have.length && !await this.#more()) return
      const part = this.#have.subarray(0, Math.min(n, this.#have.length))
      this.#have = this.#have.subarray(part.length)
      n -= part.length
      if (part.length) yield part
    }
  }
  async photo() {
    const parts: Buffer[] = []
    let size = 0
    for await (const p of this.pass(Infinity)) { size += p.length; if (size > MAX_PHOTO) throw new Unreadable(); parts.push(p) }
    return Buffer.concat(parts)
  }
  async end() { await this.#from.return?.() }
}

const VIDEO_KEPT = new Set(['ftyp', 'styp', 'mdat', 'free', 'skip', 'wide', 'sidx', 'mfra', 'pdin'])
/** A video can be far too large to be read at once, so it only passes through. */
async function* video(bytes: Bytes): AsyncGenerator<Buffer> {
  try {
    for (;;) {
      const head = Buffer.from(await bytes.peek(16))
      if (!head.length) return
      if (head.length < 8) { yield Buffer.alloc(head.length); return }
      const type = ascii(head, 4, 8)
      const small = head.readUInt32BE(0)
      const size = small === 1 ? (head.length < 16 ? NaN : Number(head.readBigUInt64BE(8))) : small || Infinity
      const skip = small === 1 ? 16 : 8
      if (!(size >= skip)) throw new Unreadable()
      if (type === 'moov' || type === 'moof') {
        if (size > MAX_INDEX && size !== Infinity) throw new Unreadable()
        const box = size === Infinity ? await bytes.photo() : await bytes.take(size)
        try { clearIndex(box, skip, box.length) } catch (e) { throw e instanceof RangeError ? new Unreadable() : e }
        yield box
      } else if (VIDEO_KEPT.has(type)) yield* bytes.pass(size)
      else {
        const start = await bytes.take(skip)
        start.write('free', 4, 'latin1')
        yield start
        for await (const p of bytes.pass(size - skip)) yield Buffer.alloc(p.length)
      }
    }
  } finally { await bytes.end() }
}

async function* passAll(bytes: Bytes): AsyncGenerator<Buffer> {
  try { yield* bytes.pass(Infinity) } finally { await bytes.end() }
}

/** The same file, without what it tells about the one who made it. Throws `Unreadable` instead of letting something through. */
export async function withoutInfo(from: AsyncIterable<Uint8Array>): Promise<Buffer | AsyncIterable<Buffer>> {
  const bytes = new Bytes(from)
  try {
    const head = await bytes.peek(12)
    const type = ascii(head, 4, 8)
    const photo = head[0] === 0xff && head[1] === 0xd8 ? jpeg : ascii(head, 0, 8) === '\x89PNG\r\n\x1a\n' ? png : ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 12) === 'WEBP' ? webp
      : type === 'ftyp' && HEIF.test(ascii(head, 8, 12)) ? heif : null
    if (photo) {
      const b = await bytes.photo()
      // Some number in it may point outside of the file.
      try { return photo(b) } catch (e) { throw e instanceof RangeError ? new Unreadable() : e }
    }
    if (/^(?:ftyp|moov|mdat|wide|free|skip|pnot)$/.test(type)) return video(bytes)
    return passAll(bytes)
  } catch (e) { await bytes.end(); throw e }
}
