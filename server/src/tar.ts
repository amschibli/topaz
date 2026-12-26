/** Files as one tar archive, which every system can unpack. */
import { createReadStream } from 'node:fs'

export interface TarFile { name: string; path: string; size: number }
const BLOCK = 512
const pad = (size: number) => (BLOCK - (size % BLOCK)) % BLOCK
export const tarSize = (files: Pick<TarFile, 'size'>[]) => files.reduce((n, f) => n + BLOCK + f.size + pad(f.size), 2 * BLOCK)

function headerOf(name: string, size: number, at: Date): Buffer {
  const b = Buffer.alloc(BLOCK)
  const octal = (n: number, from: number, length: number) => b.write(n.toString(8).padStart(length - 1, '0'), from, 'latin1')
  if (Buffer.byteLength(name) > 100) throw new Error('This name is too long')
  b.write(name, 0)
  octal(0o600, 100, 8)
  octal(0, 108, 8)
  octal(0, 116, 8)
  if (size < 8 ** 11) octal(size, 124, 12)
  // Larger than 8 GB: the way of GNU tar.
  else { b[124] = 0x80; b.writeBigUInt64BE(BigInt(size), 128) }
  octal(Math.floor(at.getTime() / 1000), 136, 12)
  b.write('0', 156)
  b.write('ustar\0' + '00', 257, 'latin1')
  b.fill(' ', 148, 156)
  b.write(b.reduce((n, x) => n + x, 0).toString(8).padStart(6, '0') + '\0 ', 148, 'latin1')
  return b
}

export async function* tar(files: TarFile[], at: Date): AsyncGenerator<Buffer> {
  for (const f of files) {
    yield headerOf(f.name, f.size, at)
    let sent = 0
    for await (const c of createReadStream(f.path)) { sent += (c as Buffer).length; yield c as Buffer }
    if (sent !== f.size) throw new Error('A file changed while it was read')
    yield Buffer.alloc(pad(f.size))
  }
  yield Buffer.alloc(2 * BLOCK)
}
