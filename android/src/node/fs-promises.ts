/** What server/src/localVault.ts uses of node:fs/promises, on the files of the device. */
import { PIECE, theDisk, type Stat } from './disk.ts'
import { createReadStream } from './fs.ts'
import { normalize } from './path.ts'

const withChecks = (s: Stat) => ({ ino: s.ino, mtimeMs: s.mtimeMs, size: s.size, isFile: () => s.file, isDirectory: () => s.dir, isSymbolicLink: () => false })
export type FileHandle = Awaited<ReturnType<typeof open>>

export const stat = async (path: string) => withChecks(await theDisk().stat(normalize(path)))
/** Links are left out of the lists. One that is a file or a folder of its own is never asked for. */
export const lstat = stat
export async function readdir(path: string, _options: { withFileTypes: true }) {
  return (await theDisk().list(normalize(path))).map(e => ({ name: e.name, isFile: () => e.file, isDirectory: () => e.dir }))
}
export const mkdir = (path: string) => theDisk().mkdir(normalize(path))
export const rename = (from: string, to: string) => theDisk().rename(normalize(from), normalize(to))
/** Only for the full mode of Claude Code, which the app never offers. */
export const cp = async () => { throw new Error('This is not possible in the app') }
export const unlink = (path: string) => theDisk().unlink(normalize(path))
export const rmdir = (path: string) => theDisk().rmdir(normalize(path))
export async function rm(path: string, options?: { force?: boolean }) {
  try { await unlink(path) } catch (e) { if (!options?.force || (e as { code?: string }).code !== 'ENOENT') throw e }
}

export async function open(path: string, flags = 'r') {
  const p = normalize(path)
  let opened: Stat | null = null
  if (flags === 'wx') await theDisk().append(p, new Uint8Array(), true)
  else if (flags !== 'r') throw new Error(`Files cannot be opened with "${flags}" here`)
  else opened = await theDisk().stat(p)
  return {
    async stat() { opened = await theDisk().stat(p); return withChecks(opened) },
    async readFile(): Promise<Buffer> {
      // Retry if the file was atomically replaced mid-read so content always matches the latest stat().
      for (let tries = 0; tries < 3; tries++) {
        const before = opened ?? await theDisk().stat(p)
        const pieces: Buffer[] = []
        for await (const piece of createReadStream(p)) pieces.push(piece)
        const after = await theDisk().stat(p)
        if (before.ino === after.ino && before.mtimeMs === after.mtimeMs && before.size === after.size) return Buffer.concat(pieces)
        opened = after
      }
      const pieces: Buffer[] = []
      for await (const piece of createReadStream(p)) pieces.push(piece)
      return Buffer.concat(pieces)
    },
    async writeFile(content: string | Uint8Array) {
      const data = typeof content === 'string' ? Buffer.from(content) : content
      for (let from = 0; from < data.length; from += PIECE) await theDisk().append(p, data.subarray(from, from + PIECE), false)
    },
    sync: () => theDisk().sync(p),
    async close() { /* nothing stays open */ },
  }
}
