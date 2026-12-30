/** Lists whole vaults without asking the WebDAV server about every folder each time. */
import { missedIn, type Entry, type Item, type WebDav } from './webdav.ts'

/** After this time every folder is listed again, whatever the ETags say. Even Nextcloud can miss one, for example when its database is busy. */
export const FULL_EVERY = 60 * 60_000
/** For this long ETags are not used after one was wrong. */
export const DOUBT = 24 * 3600_000
/** Vaults to remember, and folders of access tokens. */
const MAX = 50

interface Listed {
  /** Read before the folder was listed. A change in between then leads to one more listing, and never gets lost. */
  etag: string | null
  deep: boolean
  items: Item[]
  skipped: string[]
}
interface Kept { folders: Map<string, Listed>; fullAt: number }

/** Whether two lists of a folder differ in something that has to change its ETag. */
function differ(a: Item[], b: Item[]): boolean {
  const key = (items: Item[]) => items.map(({ entry: e, deep }) => JSON.stringify([e.path, e.type, e.type === 'file' || deep ? e.etag : ''])).sort().join('\n')
  return key(a) !== key(b)
}

export class Trees {
  #kept = new Map<string, Kept>()
  #doubt = new Map<string, number>()
  #turns = new Map<string, Promise<unknown>>()
  #warn: (message: string) => void
  constructor(warn: (message: string) => void = () => {}) { this.#warn = warn }

  /**
   * The vault or a folder with all below it, as it is now. Without changes this is one request.
   * One at a time: with several devices, the second one gets by with what the first one found. It still asks
   * for itself, because its own changes may be newer than the list the first one is making.
   */
  async list(dav: WebDav, folder = '', full = false): Promise<Entry[]> {
    const key = `${dav.id}\n${folder}`
    const run = (this.#turns.get(key) ?? Promise.resolve()).then(() => this.#list(dav, key, folder, full))
    const turn = run.catch(() => {})
    this.#turns.set(key, turn)
    try { return await run } finally { if (this.#turns.get(key) === turn) this.#turns.delete(key) }
  }

  /** What the last list had to leave out because of its name. */
  skipped(dav: WebDav): string[] { return [...this.#kept.get(`${dav.id}\n`)?.folders.values() ?? []].flatMap(f => missedIn(f.skipped)) }

  async #list(dav: WebDav, key: string, top: string, full: boolean): Promise<Entry[]> {
    const now = Date.now()
    const old = this.#kept.get(key)
    const all = full || !old || now - old.fullAt >= FULL_EVERY || now < (this.#doubt.get(key) ?? 0)
    // Where ETags say nothing about what is below, asking for one first would be a request for nothing.
    const root = old && !old.folders.get(top)!.deep ? null : (await dav.look(top, 0)).self
    const folders = new Map<string, Listed>()
    const suspects: { path: string; etag: string }[] = []

    const entries = await dav.tree(top, async f => {
      const { etag, deep } = f.path === top ? root ?? { etag: null, deep: false } : f
      const was = old?.folders.get(f.path)
      const same = deep && etag !== null && !!was?.deep && was.etag === etag
      if (same && !all) { folders.set(f.path, was); return was.items }
      const found = await dav.look(f.path, 1)
      if (same && differ(was.items, found.items)) suspects.push({ path: f.path, etag })
      folders.set(f.path, { etag, deep: f.path === top && !root ? !!found.self?.deep : deep, items: found.items, skipped: found.skipped })
      return found.items
    })

    for (const s of suspects) {
      // If it has another ETag by now, somebody just changed something, and all is well.
      const self = await dav.look(s.path, 0).then(l => l.self, () => null)
      if (self?.etag !== s.etag) continue
      this.#doubt.set(key, now + DOUBT)
      this.#warn('A folder on the WebDAV server changed, but its ETag did not. For one day, every sync lists all folders.')
      break
    }
    // Only now, when every folder has answered. A walk that failed half way leaves everything as it was.
    this.#kept.delete(key)
    this.#kept.set(key, { folders, fullAt: all ? now : old.fullAt })
    if (this.#kept.size > MAX) this.#kept.delete(this.#kept.keys().next().value!)
    return entries
  }
}
