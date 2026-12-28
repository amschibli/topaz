import { decompress } from 'fzstd'

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c })
export function crc32(data: Uint8Array, start = 0): number {
  let c = ~start
  for (const b of data) c = TABLE[(c ^ b) & 255]! ^ (c >>> 8)
  return ~c >>> 0
}
/** The size stands at the beginning, so a file that wants too much memory is refused before it gets any. */
export function zstdDecompressSync(data: Uint8Array, { maxOutputLength = Infinity }: { maxOutputLength?: number } = {}): Buffer {
  if (sizeOf(data) > maxOutputLength) throw new RangeError('Too large')
  const out = decompress(Uint8Array.from(data))
  if (out.length > maxOutputLength) throw new RangeError('Too large')
  return Buffer.from(out.buffer, out.byteOffset, out.length)
}
/** Of the first frame (RFC 8878, 3.1.1.1). 0 if it does not say. */
function sizeOf(d: Uint8Array): number {
  const head = d[4] ?? 0
  const [flag, single] = [head >> 6, (head >> 5) & 1]
  const at = 5 + (single ? 0 : 1) + [0, 1, 2, 4][head & 3]!
  const bytes = [single ? 1 : 0, 2, 4, 8][flag]!
  let size = 0
  for (let i = bytes - 1; i >= 0; i--) size = size * 256 + (d[at + i] ?? 0)
  return size + (flag === 1 ? 256 : 0)
}
export const createInflateRaw = () => { throw new Error('Backups are not possible here') }
