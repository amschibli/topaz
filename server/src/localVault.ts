/**
 * Notes in a folder on the disk of this server, for people without Nextcloud or WebDAV.
 * It keeps the same promises as `WebDav`, so saving, merging, backups and links work the same: every file has an ETag,
 * and nothing is replaced or deleted that the caller has not seen.
 */
import { randomBytes } from 'node:crypto'
import { createReadStream, mkdirSync, readdirSync, rmSync, statSync, type Stats } from 'node:fs'
import { lstat, mkdir, open, readdir, rename, rm, rmdir, stat, unlink, type FileHandle } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { BAD_NAME, DavError, PreconditionFailed, textOf, WebDav, type Item, type Listing, type RemoteFile } from './webdav.ts'

const SCHEME = 'local://'
export const isLocal = (vaultUrl: string) => vaultUrl.startsWith(SCHEME)
export const localUrl = (id: string) => `${SCHEME}${id}/`

/** Files that are still being written. Hidden, so they are never among the notes. The program of Nextcloud never uploads names with ".~". Older versions had no "~". */
const UNFINISHED = /^\.~?topaz-[0-9a-f]{16}\.tmp$/
const unfinished = () => `.~topaz-${randomBytes(8).toString('hex')}.tmp`
/** Every write is a new file, so the number of the file changes even if two follow each other within a moment. */
const etagOf = (s: Pick<Stats, 'ino' | 'mtimeMs' | 'size'>) => `"${s.ino.toString(16)}-${s.mtimeMs.toString(16)}-${s.size.toString(16)}"`
const codeOf = (e: unknown) => (e as NodeJS.ErrnoException).code ?? ''

const WINDOWS = process.platform === 'win32'
/** Names that mean something else on Windows: "a:b" is a hidden part of the file "a", "NUL" throws everything away, and dots at the end get lost. */
export const badOnWindows = (name: string) => /[<>:"|?*\x00-\x1f]|[. ]$/.test(name) || /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])\s*(?:\.|$)/i.test(name)
/** On Windows, a virus scanner or a search program may hold a file for a moment. */
async function patient<T>(run: () => Promise<T>): Promise<T> {
  for (let wait = 20; ; wait *= 2) {
    try { return await run() } catch (e) {
      if (!WINDOWS || wait > 700 || !['EPERM', 'EACCES', 'EBUSY'].includes(codeOf(e))) throw e
      await new Promise(r => setTimeout(r, wait))
    }
  }
}

/** Only this one file cannot be read, so it must not look as if the whole folder had a problem. */
async function openToRead(at: string) {
  try { return await open(at) } catch (e) {
    if (['EACCES', 'EPERM'].includes(codeOf(e) ?? '')) throw new DavError(403, 'The server may not read this file')
    if (codeOf(e) === 'EBUSY') throw new DavError(423, 'Another program is using this file at the moment')
    throw e
  }
}

/** Every write is a new file. Who may read and change the old one, for example a group, may do so with the new one, and nobody else. */
async function sameRights(file: FileHandle, at: string) {
  // Windows and the app for Android have no such rights.
  if (WINDOWS || !file.chmod) return
  const old = await lstat(at).catch(() => null)
  if (!old?.isFile()) return
  const mine = await file.stat()
  // Only possible for a group that this user is in. Otherwise the rights of the old group must not go to another one.
  const kept = old.gid === mine.gid || await file.chown(mine.uid, old.gid).then(() => true, () => false)
  await file.chmod(old.mode & (kept ? 0o777 : 0o707)).catch(() => { /* a disk without rights */ })
}

/** Looking at a file and replacing it must not be interrupted by another change. Only this process writes here. */
const turns = new Map<string, Promise<unknown>>()

export class LocalVault extends WebDav {
  #root: string
  constructor(url: string, root: string) { super({ baseUrl: url, username: '', password: '' }); this.#root = root }

  /** Makes the folder. Only for someone who chooses to keep notes here: a missing one must never look like an empty one. */
  static create(root: string) { mkdirSync(root, { recursive: true, mode: 0o700 }) }
  /** Removes what was left over if the server stopped while it was writing. */
  static tidy(root: string) {
    try {
      for (const n of readdirSync(root)) if (UNFINISHED.test(n) && Date.now() - statSync(join(root, n)).mtimeMs > 3600_000) rmSync(join(root, n))
    } catch { /* it is only left over */ }
  }

  /** The routes have checked the path already. This is the last door before the disk. */
  #at(path: string): string {
    if (path === '') return this.#root
    const parts = path.split('/')
    if (parts.some(p => p === '' || p === '.' || p === '..') || /[\\\0]/.test(path) || (WINDOWS && parts.some(badOnWindows))) throw new DavError(403, 'The server does not allow this name')
    return join(this.#root, path)
  }
  /** Rejects symlinks anywhere inside the vault folder so no operation can escape it. */
  async #noLinks(path: string): Promise<string> {
    const at = this.#at(path)
    if (!path) return at
    let cur = this.#root
    for (const part of path.split('/')) {
      cur = join(cur, part)
      const s = await lstat(cur).catch(e => { if (codeOf(e) === 'ENOENT') return null; throw e })
      if (!s) break
      if (s.isSymbolicLink()) throw new DavError(403, 'The server does not allow this name')
    }
    return at
  }
  async #do<T>(run: () => Promise<T>): Promise<T> {
    try { return await run() } catch (e) {
      const code = codeOf(e)
      if (e instanceof DavError || !code) throw e
      if (code === 'ENOENT') {
        if (!await stat(this.#root).then(() => true, () => false)) throw new DavError(502, 'The folder with the notes is missing on the server. Nothing was changed on this device')
        throw new DavError(404, 'Not found on the server')
      }
      if (code === 'ENOTDIR' || code === 'EISDIR') throw new DavError(409, 'There is a file or folder with this name already')
      if (code === 'ENOTEMPTY') throw new DavError(409, 'The folder is not empty')
      if (code === 'ENAMETOOLONG' || code === 'EINVAL') throw new DavError(403, 'The server does not allow this name')
      if (code === 'EBUSY') throw new DavError(502, 'Another program is using this file at the moment')
      if (code === 'ENOSPC' || code === 'EDQUOT') throw new DavError(502, 'There is not enough space on the server')
      if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') throw new DavError(502, 'The server may not write into the folder with the notes')
      throw new DavError(502, `The server could not use the disk (${code})`)
    }
  }
  #alone<T>(run: () => Promise<T>): Promise<T> {
    const turn = (turns.get(this.#root) ?? Promise.resolve()).then(run)
    const settled = turn.catch(() => {}).finally(() => { if (turns.get(this.#root) === settled) turns.delete(this.#root) })
    turns.set(this.#root, settled)
    return turn
  }

  override request(): Promise<Response> { return Promise.reject(new DavError(502, 'The notes are not on a WebDAV server')) }

  override look(folder: string, depth: 0 | 1): Promise<Listing> {
    return this.#do(async () => {
      const at = await this.#noLinks(folder)
      const self = { etag: null, deep: false }
      if (depth === 0) {
        if (!(await lstat(at)).isDirectory()) throw new DavError(409, 'That is not a folder')
        return { self, items: [], skipped: [] }
      }
      const skipped: string[] = []
      const items = await Promise.all((await readdir(at, { withFileTypes: true })).map(async (d): Promise<Item | null> => {
        const path = folder ? `${folder}/${d.name}` : d.name
        // No route takes such a path, and one of them would hold up all others.
        if (BAD_NAME.test(d.name)) { if (d.isDirectory() || d.isFile()) skipped.push(path); return null }
        // A name that is no valid UTF-8 comes with this sign in it, and nothing can be found under it.
        if (d.name.includes('\uFFFD') && !await lstat(join(at, d.name)).then(() => true, () => false)) { skipped.push(path); return null }
        if (d.isDirectory()) return { deep: false, entry: { path, type: 'folder', etag: null, size: 0 } }
        // Links could lead out of the folder.
        if (!d.isFile()) return null
        // It may have been deleted since the list was made.
        const s = await lstat(join(at, d.name)).catch(e => { if (codeOf(e) === 'ENOENT') return null; throw e })
        return s && s.isFile() ? { deep: false, entry: { path, type: 'file', etag: etagOf(s), size: s.size, modified: Math.round(s.mtimeMs) } } : null
      }))
      return { self, items: items.filter(i => i !== null), skipped }
    })
  }

  override read(path: string): Promise<RemoteFile> {
    return this.#do(async () => {
      const at = await this.#noLinks(path)
      if (!(await lstat(at)).isFile()) throw new DavError(409, 'That is not a file')
      const file = await openToRead(at)
      try {
        const s = await file.stat()
        if (!s.isFile()) throw new DavError(409, 'That is not a file')
        return { content: textOf(await file.readFile()), etag: etagOf(s) }
      } finally { await file.close() }
    })
  }
  override stream(path: string): Promise<Response> {
    return this.#do(async () => {
      const at = await this.#noLinks(path)
      const s = await lstat(at)
      if (!s.isFile()) throw new DavError(409, 'That is not a file')
      // The stream only opens it later, when nobody can be told any more what is wrong.
      await (await openToRead(at)).close()
      return new Response(Readable.toWeb(createReadStream(at)) as unknown as ConstructorParameters<typeof Response>[0], { headers: { ETag: etagOf(s), 'Content-Length': String(s.size) } })
    })
  }

  /** The ETag of what is there now, or null. A folder counts as something that nobody has seen. */
  async #etag(at: string): Promise<string | null> {
    const s = await lstat(at).catch(e => { if (codeOf(e) === 'ENOENT') return null; throw e })
    return s && (s.isFile() ? etagOf(s) : '')
  }
  /** Written beside it first and then put in its place, so that nobody ever finds half a file, not even after a power cut. */
  override write(path: string, content: string | Buffer, ifMatch: string | null): Promise<string> {
    return this.#do(async () => {
      const at = await this.#noLinks(path)
      const temp = join(this.#root, unfinished())
      try {
        const file = await open(temp, 'wx')
        try {
          await file.writeFile(content)
          await sameRights(file, at)
          await file.sync()
        } finally { await file.close() }
        // Only now, because Windows may set the time of the change when the file is closed.
        const etag = etagOf(await stat(temp))
        await this.#alone(async () => {
          await this.#noLinks(path)
          await patient(async () => {
            if (await this.#etag(at) !== ifMatch) throw new PreconditionFailed()
            await rename(temp, at)
          })
          await syncFolder(join(at, '..'))
        })
        return etag
      } catch (e) {
        await rm(temp, { force: true }).catch(() => {})
        throw e
      }
    })
  }
  override mkdir(path: string): Promise<void> {
    return this.#do(async () => {
      const at = await this.#noLinks(path)
      try { await mkdir(at) } catch (e) {
        if (codeOf(e) === 'EEXIST') throw new DavError(405, 'This folder exists already')
        throw e
      }
    })
  }
  override async move(from: string, to: string): Promise<void> {
    if (to.includes('/')) await this.mkdirs(to.split('/').slice(0, -1).join('/'))
    await this.#do(() => this.#alone(async () => {
      const [a, b] = [await this.#noLinks(from), await this.#noLinks(to)]
      const source = await lstat(a)
      const taken = await lstat(b).catch(e => { if (codeOf(e) === 'ENOENT') return null; throw e })
      // Where "note" and "Note" are the same file, it may get another spelling.
      if (taken && !(taken.ino === source.ino && from.toLowerCase() === to.toLowerCase())) throw new PreconditionFailed()
      await patient(() => rename(a, b))
      await syncFolder(join(b, '..'))
    }))
  }
  override async discard(path: string, ifMatch: string, to: string): Promise<void> {
    await this.mkdirs(to.split('/').slice(0, -1).join('/'))
    await this.#do(() => this.#alone(async () => {
      const [at, target] = [await this.#noLinks(path), await this.#noLinks(to)]
      const etag = await this.#etag(at)
      if (etag === null) throw new DavError(404, 'Not found on the server')
      if (etag !== ifMatch) throw new PreconditionFailed()
      await patient(() => rename(at, target))
      await syncFolder(join(at, '..'))
    }))
  }
  override remove(path: string, ifMatch: string): Promise<void> {
    return this.#do(() => this.#alone(async () => {
      const at = await this.#noLinks(path)
      const etag = await this.#etag(at)
      if (etag === null) throw new DavError(404, 'Not found on the server')
      if (etag !== ifMatch) throw new PreconditionFailed()
      // Another program may write into it right now. So it goes aside first, and comes back if it is not the one from before.
      const aside = join(this.#root, unfinished())
      await patient(() => rename(at, aside))
      if (await this.#etag(aside) !== ifMatch) {
        const taken = await lstat(at).then(() => true, () => false)
        await rename(aside, taken ? this.#at(path.replace(/(\.[^./]*)?$/, end => ` (conflict ${Date.now().toString(36)})${end}`)) : at)
        throw new PreconditionFailed()
      }
      await patient(() => unlink(aside))
    }))
  }
  /** Only an empty one. The app deletes what is in it first, file by file. */
  override removeEmptyFolder(path: string): Promise<void> { return this.removeFolder(path) }
  override removeFolder(path: string): Promise<void> {
    return this.#do(async () => {
      if (!path) throw new DavError(403, 'The server does not allow this name')
      const at = await this.#noLinks(path)
      await patient(() => rmdir(at))
    })
  }
}

/** After this the new name survives a power cut, too. Not every system can do it. */
async function syncFolder(path: string) {
  let folder: FileHandle | undefined
  try { folder = await open(path); await folder.sync() } catch { /* the file itself is written */ } finally { await folder?.close().catch(() => {}) }
}
