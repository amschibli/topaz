import { constants } from 'node:fs'
import { lstat, mkdir, open, readdir, rename, rmdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import type { Disk } from '../src/node/disk.ts'

const statOf = async (path: string) => { const s = await lstat(path); return { dir: s.isDirectory(), file: s.isFile(), ino: s.ino, mtimeMs: s.mtimeMs, size: s.size } }
/** Does the same as Disk.java, with the files of this computer. */
export const nodeDisk: Disk = {
  stat: statOf,
  list: async path => (await Promise.all((await readdir(path)).map(async name => ({ name, ...await statOf(join(path, name)) })))),
  async read(path, from, length) {
    const f = await open(path)
    try { const b = Buffer.alloc(length); const { bytesRead } = await f.read(b, 0, length, from); return b.subarray(0, bytesRead) } finally { await f.close() }
  },
  async append(path, data, create) {
    const f = await open(path, create ? 'wx' : constants.O_WRONLY | constants.O_APPEND)
    try { await f.writeFile(data) } finally { await f.close() }
  },
  async sync(path) { const f = await open(path); try { await f.sync() } finally { await f.close() } },
  rename, unlink, rmdir, mkdir: async path => { await mkdir(path) },
}
