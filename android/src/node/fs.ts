/** What the server uses of node:fs. These functions only see its own small files. The notes are in fs-promises.ts. */
import { DiskError, PIECE, theDisk, type Stat } from './disk.ts'
import { join, normalize } from './path.ts'
import { drop, files, folders, onFolder, put } from './small.ts'

const at = normalize
export const existsSync = (path: string) => files.has(at(path)) || folders.has(at(path))
export function mkdirSync(path: string, options?: { recursive?: boolean; mode?: number }) {
  const norm = at(path)
  const parts = norm.split('/')
  if (!options?.recursive && existsSync(path)) throw new DiskError('EEXIST')
  const start = options?.recursive ? (norm.startsWith('/') ? 2 : 1) : parts.length
  for (let i = start; i <= parts.length; i++) folders.add(parts.slice(0, i).join('/') || '/')
  onFolder.also?.(norm)
}
export function mkdtempSync(prefix: string) {
  const path = prefix + globalThis.crypto.randomUUID().slice(0, 8)
  mkdirSync(path, { recursive: true })
  return path
}
export function readFileSync(path: string): Buffer
export function readFileSync(path: string, encoding: 'utf8'): string
export function readFileSync(path: string, encoding?: 'utf8'): Buffer | string {
  const data = files.get(at(path))
  if (!data) throw new DiskError('ENOENT', path)
  const b = Buffer.from(data)
  return encoding ? b.toString(encoding) : b
}
export const writeFileSync = (path: string, data: string | Uint8Array, _options?: unknown) => put(at(path), Uint8Array.from(typeof data === 'string' ? Buffer.from(data) : data))
export const copyFileSync = (from: string, to: string) => writeFileSync(to, readFileSync(from))
/** Without links, the second name gets a copy. */
export const linkSync = copyFileSync
export function renameSync(from: string, to: string) {
  const [a, b] = [at(from), at(to)]
  if (a === b) return
  for (const [path, data] of [...files]) if (path === a || path.startsWith(a + '/')) { put(b + path.slice(a.length), data); drop(path) }
  for (const f of [...folders]) if (f === a || f.startsWith(a + '/')) { folders.add(b + f.slice(a.length)); folders.delete(f) }
}
export function rmSync(path: string, _options?: unknown) {
  const p = at(path)
  for (const f of [...files.keys()]) if (f === p || f.startsWith(p + '/')) drop(f)
  for (const f of [...folders]) if (f === p || f.startsWith(p + '/')) folders.delete(f)
}
export function readdirSync(path: string): string[] {
  const p = at(path)
  if (!folders.has(p)) throw new DiskError('ENOENT', path)
  const inside = p === '/' ? '/' : p + '/'
  return [...new Set([...files.keys(), ...folders].filter(f => f !== p && f.startsWith(inside)).map(f => f.slice(inside.length).split('/')[0]!))].filter(Boolean)
}
export function statSync(path: string) {
  const data = files.get(at(path))
  if (!data && !folders.has(at(path))) throw new DiskError('ENOENT', path)
  return { size: data?.length ?? 0, mtimeMs: 0, isFile: () => !!data, isDirectory: () => !data, isSymbolicLink: () => false }
}
export const lstatSync = statSync
/** Nobody else can read what belongs to the app. */
export const chmodSync = (_path: string, _mode: number) => {}
export const statfsSync = (_path: string) => ({ bavail: Number.MAX_SAFE_INTEGER, bsize: 1 })

/** The content of a file of the notes, piece by piece. */
export function createReadStream(path: string): AsyncIterable<Buffer> {
  return (async function* () {
    for (let from = 0; ; from += PIECE) {
      const piece = await theDisk().read(join(path), from, PIECE)
      if (piece.length) yield Buffer.from(piece.buffer, piece.byteOffset, piece.length)
      if (piece.length < PIECE) return
    }
  })()
}
export const createWriteStream = () => { throw new DiskError('ENOTSUP', 'Backups are not possible here') }
export type Stats = Stat
