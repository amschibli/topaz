import { decompress } from 'fzstd'

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c })
export function crc32(data: Uint8Array, start = 0): number {
  let c = ~start
  for (const b of data) c = TABLE[(c ^ b) & 255]! ^ (c >>> 8)
  return ~c >>> 0
}
/** Checks all frames (and blocks when Frame_Content_Size is omitted) before decompressing so bombs cannot OOM. */
export function zstdDecompressSync(data: Uint8Array, { maxOutputLength = Infinity }: { maxOutputLength?: number } = {}): Buffer {
  if (maxOutputLength < Infinity && boundOf(data, maxOutputLength) > maxOutputLength) throw new RangeError('Too large')
  const out = decompress(Uint8Array.from(data))
  if (out.length > maxOutputLength) throw new RangeError('Too large')
  return Buffer.from(out.buffer, out.byteOffset, out.length)
}
const u32 = (d: Uint8Array, at: number) => ((d[at]! | (d[at + 1]! << 8) | (d[at + 2]! << 16) | (d[at + 3]! << 24)) >>> 0)
/** Upper bound on total uncompressed size across all Zstd frames (RFC 8878 §3.1.1). */
function boundOf(d: Uint8Array, limit: number): number {
  let at = 0
  let total = 0
  while (at < d.length) {
    if (at + 4 > d.length) throw new RangeError('Invalid zstd frame')
    const magic = u32(d, at)
    at += 4
    // Skippable frame: 0x184D2A50..0x184D2A5F
    if ((magic & 0xfffffff0) === 0x184d2a50) {
      if (at + 4 > d.length) throw new RangeError('Invalid zstd frame')
      const skip = u32(d, at)
      at += 4 + skip
      continue
    }
    if (magic !== 0xfd2fb528 || at >= d.length) throw new RangeError('Invalid zstd frame')
    const head = d[at++]!
    const flag = head >> 6
    const single = (head >> 5) & 1
    const checksum = (head >> 2) & 1
    const dictBytes = [0, 1, 2, 4][head & 3]!
    const fcsBytes = [single ? 1 : 0, 2, 4, 8][flag]!
    if (!single) at += 1 // Window_Descriptor
    at += dictBytes
    if (at + fcsBytes > d.length) throw new RangeError('Invalid zstd frame')
    let declared = 0
    if (fcsBytes) {
      for (let i = fcsBytes - 1; i >= 0; i--) declared = declared * 256 + d[at + i]!
      if (flag === 1) declared += 256
      at += fcsBytes
    }
    // Walk blocks to locate the end of this frame and bound uncompressed bytes when FCS is omitted.
    let blockBound = 0
    for (;;) {
      if (at + 3 > d.length) throw new RangeError('Invalid zstd frame')
      const bh = d[at]! | (d[at + 1]! << 8) | (d[at + 2]! << 16)
      at += 3
      const last = bh & 1
      const type = (bh >> 1) & 3
      const size = bh >> 3
      if (type === 3) throw new RangeError('Invalid zstd block')
      if (type === 0) { blockBound += size; at += size }
      else if (type === 1) { blockBound += size; at += 1 }
      else { blockBound += 128 * 1024; at += size }
      if (at > d.length) throw new RangeError('Invalid zstd frame')
      if (total + (fcsBytes ? declared : blockBound) > limit) return limit + 1
      if (last) break
    }
    if (checksum) at += 4
    total += fcsBytes ? declared : blockBound
    if (total > limit) return total
  }
  return total
}
export const createInflateRaw = () => { throw new Error('Backups are not possible here') }
