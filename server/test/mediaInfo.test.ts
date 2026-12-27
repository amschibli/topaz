import { crc32 } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { orientationOf, withoutInfo } from '../src/mediaInfo.ts'

const PLACE = 'GPS 47.05 N 8.31 E'
const text = (s: string) => Buffer.from(s, 'latin1')
const u16 = (n: number) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b }
const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b }
const join = (...parts: (Buffer | string)[]) => Buffer.concat(parts.map(p => (typeof p === 'string' ? text(p) : p)))
/** As a phone writes it, in the byte order of an iPhone or of others. */
function exif(turned: number, little = false) {
  const [a, b] = little ? [(n: number) => u16(n).reverse(), (n: number) => u32(n).reverse()] : [u16, u32]
  return join(little ? 'II' : 'MM', a(42), b(8), a(2), a(0x010f), a(2), b(4), 'Cam\0', a(0x0112), a(3), b(1), a(turned), a(0), b(0), PLACE)
}
/** In small pieces, as from a slow network. */
async function clean(file: Buffer, piece = 7) {
  const got = await withoutInfo((async function* () { for (let i = 0; i < file.length; i += piece) yield new Uint8Array(file.subarray(i, i + piece)) })())
  if (Buffer.isBuffer(got)) return got
  const parts: Buffer[] = []
  for await (const p of got) parts.push(p)
  return Buffer.concat(parts)
}

describe('a JPEG', () => {
  const part = (mark: number, ...body: (Buffer | string)[]) => { const b = join(...body); return join(Buffer.from([0xff, mark]), u16(b.length + 2), b) }
  const START = Buffer.from([0xff, 0xd8]), END = Buffer.from([0xff, 0xd9])
  const jfif = part(0xe0, 'JFIF\0', Buffer.alloc(9)), color = part(0xe2, 'ICC_PROFILE\0', 'colors'), table = part(0xdb, 'table')
  // With a zero after FF, and a restart mark, which both belong to the picture.
  const scan = (s: string) => join(part(0xda, 'head'), s, Buffer.from([0xff, 0, 1, 0xff, 0xd3, 2]))
  it('keeps the picture, its colors and which way is up', async () => {
    const got = await clean(join(START, jfif, part(0xe1, 'Exif\0\0', exif(6, true)), part(0xe1, 'http://ns.adobe.com/xap/1.0/\0', PLACE), part(0xed, 'Photoshop', PLACE), part(0xfe, PLACE), color, part(0xe2, 'MPF\0', PLACE), table, scan('one'), table, scan('two'), END, START, PLACE))
    expect(got.includes('GPS')).toBe(false)
    expect(got.includes('Cam')).toBe(false)
    const at = got.indexOf('Exif')
    expect(orientationOf(got.subarray(at))).toBe(6)
    expect(join(got.subarray(0, at - 4), got.subarray(at + 32))).toEqual(join(START, jfif, color, table, scan('one'), table, scan('two'), END))
  })
  it('stays the same if there is nothing in it', async () => {
    const plain = join(START, jfif, table, scan('one'), END)
    expect(await clean(plain)).toEqual(plain)
    expect(await clean(join(START, jfif, part(0xe1, 'Exif\0\0', exif(1)), table, scan('one'), END))).toEqual(plain)
  })
  it('is refused if it cannot be read', async () => {
    for (const bad of [join(START, 'nonsense'), join(START, Buffer.from([0xff, 0xe1, 0xff, 0xff]), PLACE), join(START, Buffer.from([0xff, 0xe1, 0, 0]), PLACE)]) await expect(clean(bad)).rejects.toMatchObject({ statusCode: 422 })
  })
})

it('a PNG loses its texts', async () => {
  const part = (type: string, ...body: (Buffer | string)[]) => { const b = join(type, ...body); return join(u32(b.length - 4), b, u32(crc32(b))) }
  const start = join(Buffer.from([0x89]), 'PNG\r\n\x1a\n')
  const [head, data, end] = [part('IHDR', Buffer.alloc(13)), part('IDAT', 'picture'), part('IEND')]
  expect(await clean(join(start, head, part('tEXt', PLACE), part('gAMA', 'x'), part('iTXt', PLACE), part('eXIf', exif(1)), data, end, PLACE))).toEqual(join(start, head, part('gAMA', 'x'), data, end))
  const turned = await clean(join(start, head, part('eXIf', exif(8)), data, end))
  expect(orientationOf(turned.subarray(turned.indexOf('eXIf') + 4))).toBe(8)
  expect(turned.includes('GPS')).toBe(false)
})

it('a WebP loses its Exif data, and says so', async () => {
  const part = (type: string, ...body: (Buffer | string)[]) => { const b = join(...body); return join(type, u32(b.length).reverse(), b, Buffer.alloc(b.length % 2)) }
  const file = (...parts: Buffer[]) => { const b = join('WEBP', ...parts); return join('RIFF', u32(b.length).reverse(), b) }
  const head = (flags: number) => part('VP8X', Buffer.from([flags, 0, 0, 0, 9, 0, 0, 9, 0, 0]))
  expect(await clean(file(head(0x1c), part('ALPH', 'abc'), part('VP8 ', 'picture'), part('EXIF', exif(1)), part('XMP ', PLACE)))).toEqual(file(head(0x10), part('ALPH', 'abc'), part('VP8 ', 'picture')))
  const turned = await clean(file(head(0x0c), part('VP8 ', 'picture'), part('EXIF', 'Exif\0\0', exif(3)), part('XMP ', PLACE)))
  expect(turned.includes('GPS')).toBe(false)
  expect(turned[20]).toBe(0x08)
  expect(orientationOf(turned.subarray(turned.indexOf('EXIF') + 8))).toBe(3)
  expect(turned.readUInt32LE(4)).toBe(turned.length - 8)
})

const box = (type: string, ...body: (Buffer | string)[]) => { const b = join(...body); return join(u32(b.length + 8), type, b) }
it('a HEIC or AVIF loses its Exif data and texts, and nothing moves', async () => {
  const exifItem = join(u32(0), exif(6))
  const infe = (id: number, type: string) => box('infe', Buffer.from([2, 0, 0, 0]), u16(id), u16(0), type, '\0')
  for (const brand of ['heic', 'avif']) {
    const build = (start: number) => {
      const at = [[1, start, 7], [2, start + 7, exifItem.length], [3, start + 7 + exifItem.length, PLACE.length]]
      const iloc = box('iloc', u32(0), Buffer.from([0x44, 0]), u16(3), ...at.flatMap(([id, from, size]) => [u16(id!), u16(0), u16(1), u32(from!), u32(size!)]))
      return join(box('ftyp', brand, u32(0)), box('meta', u32(0), box('iinf', u32(0), u16(3), infe(1, 'hvc1'), infe(2, 'Exif'), infe(3, 'mime')), iloc))
    }
    const start = build(0).length + 8
    const file = join(build(start), box('mdat', 'picture', exifItem, PLACE), box('mpvd', PLACE))
    const got = await clean(file)
    expect(got.length).toBe(file.length)
    expect(got.includes('GPS')).toBe(false)
    expect(got.includes('Cam')).toBe(false)
    expect(got.subarray(0, start + 7)).toEqual(file.subarray(0, start + 7))
  }
  await expect(clean(join(box('ftyp', 'heic', u32(0)), box('mdat', PLACE)))).rejects.toMatchObject({ statusCode: 422 })
  await expect(clean(join(box('ftyp', 'heic', u32(0)), box('meta', u32(0), PLACE)))).rejects.toMatchObject({ statusCode: 422 })
})

it('a video of a phone loses the place, and nothing moves', async () => {
  const track = (...more: Buffer[]) => box('trak', box('tkhd', 'track'), box('mdia', box('minf', box('stbl', 'places'))), ...more)
  const build = (secret: string) => join(box('ftyp', 'qt  ', u32(0)), box('wide'), box('mdat', 'x'.repeat(5000)), box('moov', box('mvhd', 'times'), track(box(secret ? 'udta' : 'free', secret || Buffer.alloc(PLACE.length))), box(secret ? 'meta' : 'free', secret || Buffer.alloc(PLACE.length)), box(secret ? 'udta' : 'free', secret || Buffer.alloc(PLACE.length))), box(secret ? 'uuid' : 'free', secret || Buffer.alloc(PLACE.length)))
  for (const piece of [3, 100, 100_000]) expect((await clean(build(PLACE), piece)).equals(build(''))).toBe(true)
  // The last part may go on to the end, and a large one has its size elsewhere.
  const long = join(u32(1), 'mdat', u32(0), u32(20), 'data')
  const open = join(box('ftyp', 'mp42', u32(0)), long, u32(0), 'moov', box('udta', PLACE))
  expect((await clean(open)).includes('GPS')).toBe(false)
  await expect(clean(join(box('ftyp', 'mp42', u32(0)), box('moov', u32(999), 'udta', PLACE)))).rejects.toMatchObject({ statusCode: 422 })
})

it('everything else passes as it is', async () => {
  for (const s of ['', 'a', '%PDF-1.7 and more of it', '<svg xmlns="http://www.w3.org/2000/svg"/>', 'GIF89a and the picture']) expect((await clean(text(s))).toString('latin1')).toBe(s)
})
