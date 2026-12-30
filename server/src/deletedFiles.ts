/** Deleted pictures, PDFs and other files. They wait in a hidden folder next to the notes, so that a mistake can be undone. */
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { randomBytes } from 'node:crypto'
import type { Store } from './store.ts'
import { DavError, PreconditionFailed, type Entry, type WebDav } from './webdav.ts'

/** Not ".trash", which belongs to Obsidian. */
export const PLACE = '.deleted-files'
export const KEEP_DAYS = 30
class Gone extends Error { statusCode = 404; constructor() { super('This file no longer exists') } }

const missing = (e: unknown) => e instanceof DavError && e.status === 404
/** What is there now, by its path. */
async function waiting(dav: WebDav): Promise<Map<string, Entry>> {
  try { return new Map((await dav.list(PLACE)).map(e => [e.path, e])) } catch (e) { if (missing(e)) return new Map(); throw e }
}

/** Deletes a file, but keeps it for a while. Whoever keeps no old versions of notes does not want that for files either. */
export async function discardFile(dav: WebDav, store: Store, [user, vault]: [number, string], path: string, etag: string): Promise<boolean> {
  if (!store.keepsVersions(user)) { await dav.remove(path, etag); return false }
  const end = /\.[\p{L}\p{N}]{1,10}$/u.exec(path)?.[0] ?? ''
  const place = `${PLACE}/${randomBytes(12).toString('hex')}${end}`
  try { await dav.discard(path, etag, place) } catch (e) {
    // Some servers allow no hidden folders. Then it is deleted as before.
    if (!(e instanceof DavError && [403, 405, 501].includes(e.status))) throw e
    await dav.remove(path, etag)
    return false
  }
  store.addDeletedFile(user, vault, path, place)
  return true
}

/** Deletes those for good that are old enough, or the given ones. */
export async function clearFiles(dav: WebDav, store: Store, [user, vault]: [number, string], fits: (f: { id: number; at: number }) => boolean) {
  const list = store.deletedFiles(user, vault).filter(fits)
  if (!list.length) return
  const there = await waiting(dav)
  for (const f of list) {
    const entry = there.get(f.place)
    if (entry) {
      if (!entry.etag) continue
      await dav.remove(f.place, entry.etag).catch(e => { if (!missing(e)) throw e })
    }
    store.forgetDeletedFile(user, f.id)
  }
}
export const tooOld = (now = Date.now()) => (f: { at: number }) => f.at < now - KEEP_DAYS * 86_400_000

export function deletedFileRoutes(app: FastifyInstance, { store, vaultOf, davOf }: { store: Store; vaultOf: (req: FastifyRequest) => [user: number, vault: string]; davOf: (req: FastifyRequest) => WebDav }) {
  app.get('/api/deleted-files', async req => {
    const of = vaultOf(req)
    const dav = davOf(req)
    await clearFiles(dav, store, of, tooOld())
    const list = store.deletedFiles(...of)
    const there = list.length ? await waiting(dav) : new Map<string, Entry>()
    return list.filter(f => there.has(f.place)).map(f => ({ id: f.id, path: f.path, at: f.at, size: there.get(f.place)!.size }))
  })
  /** Puts it back. If its name is taken by now, it gets a number. Answers where it is. */
  app.post<{ Body: { id?: unknown } | null }>('/api/deleted-files/restore', async req => {
    const of = vaultOf(req)
    const f = store.deletedFiles(...of).find(f => f.id === req.body?.id)
    if (!f) throw new Gone()
    for (let n = 1; n < 100; n++) {
      const to = n === 1 ? f.path : f.path.replace(/(\.[^./]*)?$/, end => ` ${n}${end}`)
      try { await davOf(req).move(f.place, to) } catch (e) {
        if (e instanceof PreconditionFailed) continue
        if (missing(e)) { store.forgetDeletedFile(of[0], f.id); throw new Gone() }
        throw e
      }
      store.forgetDeletedFile(of[0], f.id)
      return { path: to }
    }
    throw new PreconditionFailed()
  })
  /** For good: one, or without an id all of them. */
  app.delete<{ Querystring: { id?: string } }>('/api/deleted-files', async req => {
    const { id } = req.query
    await clearFiles(davOf(req), store, vaultOf(req), f => id === undefined || f.id === Number(id))
    return { ok: true }
  })
}
