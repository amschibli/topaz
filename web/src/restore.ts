import { inflateSync } from 'fflate'
import { t } from './i18n.ts'
import type { Upload } from './upload.ts'

/** Larger ones cannot be added anyway. A tiny file can claim to hold gigabytes. */
const LARGEST = 200 * 1024 * 1024
const bytes = async (b: Blob) => new DataView(await b.arrayBuffer())

/**
 * What is in a ZIP file with notes, as Topaz makes them. Only its list is read at first and pictures stay where they are, so a large file fits, too.
 */
export async function readZip(file: File): Promise<Upload> {
  const damaged = () => new Error(t`This is no ZIP file, or it is damaged.`)
  const tail = await bytes(file.slice(-65_557))
  let end = tail.byteLength - 22
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw damaged()
  const [count, size, start] = [tail.getUint16(end + 10, true), tail.getUint32(end + 12, true), tail.getUint32(end + 16, true)]
  const list = await bytes(file.slice(start, start + size))
  const out: Upload = { files: [], folders: [], exact: true }
  try {
    for (let i = 0, at = 0; i < count; i++) {
      if (list.getUint32(at, true) !== 0x02014b50) throw damaged()
      const [flags, method, packed, full, nameLength, extra, comment, offset] = [list.getUint16(at + 8, true), list.getUint16(at + 10, true), list.getUint32(at + 20, true), list.getUint32(at + 24, true), list.getUint16(at + 28, true), list.getUint16(at + 30, true), list.getUint16(at + 32, true), list.getUint32(at + 42, true)]
      const path = new TextDecoder().decode(new Uint8Array(list.buffer, at + 46, nameLength)).replaceAll('\\', '/')
      at += 46 + nameLength + extra + comment
      if (path.endsWith('/')) { if (path.length > 1) out.folders.push(path.slice(0, -1)); continue }
      if (flags & 1) throw new Error(t`This ZIP file has a password. Unpack it first.`)
      if (method !== 0 && method !== 8) throw damaged()
      const name = path.split('/').at(-1)!
      const head = await bytes(file.slice(offset, offset + 30))
      if (head.getUint32(0, true) !== 0x04034b50) throw damaged()
      const from = offset + 30 + head.getUint16(26, true) + head.getUint16(28, true)
      const data = file.slice(from, from + packed)
      if (data.size !== packed) throw damaged()
      if (method === 0 || full > LARGEST) { out.files.push({ path, file: new File([data], name) }); continue }
      const unpacked = inflateSync(new Uint8Array(await data.arrayBuffer()), { out: new Uint8Array(full) })
      if (unpacked.length !== full) throw damaged()
      out.files.push({ path, file: new File([unpacked], name) })
    }
  } catch (e) { throw e instanceof RangeError || (e as { code?: number }).code !== undefined ? damaged() : e }
  if (!out.files.length) throw new Error(t`There are no notes in this ZIP file.`)
  return out
}
