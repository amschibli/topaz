import { randomBytes } from 'node:crypto'
import { XMLParser } from 'fast-xml-parser'

export interface DavConfig {
  /** URL of the vault folder itself, ending in "/" */
  baseUrl: string
  username: string
  password: string
}
export interface Entry {
  path: string
  type: 'file' | 'folder'
  etag: string | null
  size: number
  /** When the file was last changed, in milliseconds. */
  modified?: number
}
/** `deep`: the ETag of this folder also changes with anything below it. */
export interface Item { entry: Entry; deep: boolean }
export interface Folder { path: string; etag: string | null; deep: boolean }
/** One folder and what is directly in it. `skipped`: the paths of what has a name that cannot be used here. */
export interface Listing { self: { etag: string | null; deep: boolean } | null; items: Item[]; skipped: string[] }
export interface RemoteFile { content: string; etag: string }

export class DavError extends Error {
  /** 0 if there was no answer at all. */
  status: number
  /** Where a redirect leads. It is never followed here. */
  location?: string
  constructor(status: number, message: string, location?: string) {
    super(message)
    this.status = status
    this.location = location
  }
}
/** The If-Match / If-None-Match / Overwrite condition did not hold (HTTP 412). */
export class PreconditionFailed extends DavError {
  constructor() { super(412, 'The file changed on the server') }
}

/** Apache's mod_deflate adds "-gzip" to ETags, and such a tag never matches in If-Match. */
export function cleanEtag(etag: string): string {
  return etag.trim().replace(/-gzip"$/, '"')
}

/** The text of a note, exactly as it is. */
export function textOf(bytes: ArrayBuffer | Uint8Array): string {
  // ignoreBOM keeps a byte order mark in the text, so saving does not remove it.
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) } catch { throw new DavError(415, 'This file is not valid UTF-8 text') }
}

/** A name with "\" would lead out of the place where someone unpacks a backup on Windows. */
export const BAD_NAME = /[\\\x00-\x1f]/
/** What the user would miss. Hidden files are left out everywhere, and a path with ".." is no file but an attack. */
export const missedIn = (skipped: string[]) => skipped.filter(p => !p.split('/').some(s => s === '' || s.startsWith('.')))
/** For showing a name that is no valid UTF-8. */
const roughly = (s: string) => s.replace(/(?:%[0-9a-f]{2})+/gi, m => Buffer.from(m.replaceAll('%', ''), 'hex').toString())
const encodePath = (p: string) => p.split('/').map(encodeURIComponent).join('/')
const asArray = <T>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v])

const xml = new XMLParser({ removeNSPrefix: true, ignoreAttributes: true, parseTagValue: false })
const PROPFIND_BODY =
  '<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns" xmlns:nc="http://nextcloud.org/ns"><d:prop><d:getetag/><d:resourcetype/><d:getcontentlength/><d:getlastmodified/><oc:id/><oc:permissions/><nc:mount-type/></d:prop></d:propfind>'

/**
 * WebDAV itself does not promise that the ETag of a folder changes when something below it does. The sync clients of Nextcloud
 * and ownCloud depend on it, so servers with their "oc:id" do. External storage is the exception: Nextcloud
 * only notices what others change there when somebody opens the folder.
 */
function isDeep(prop: Record<string, unknown>): boolean {
  if (!prop.id) return false
  const mount = prop['mount-type']
  return mount === undefined ? !String(prop.permissions ?? '').includes('M') : !String(mount).startsWith('external')
}

export class WebDav {
  #cfg: DavConfig
  constructor(cfg: DavConfig) { this.#cfg = cfg }
  /** Which folder this is, and who looks at it. */
  get id() { return `${this.#cfg.baseUrl}\n${this.#cfg.username}` }

  /** The path on the server, as it stands in answers. */
  pathOf(path: string) { return new URL(this.#cfg.baseUrl + encodePath(path)).pathname }

  async request(method: string, path: string, init: { headers?: Record<string, string>; body?: string | Buffer; timeout?: number } = {}) {
    const { baseUrl, username, password } = this.#cfg
    let res: Response
    try {
      res = await fetch(baseUrl + encodePath(path), {
        method,
        body: init.body as RequestInit['body'],
        // Never follow redirects: they could carry the credentials elsewhere.
        redirect: 'manual',
        signal: AbortSignal.timeout(init.timeout ?? 30_000),
        headers: {
          Authorization: 'Basic ' + Buffer.from(`${username}:${password}`).toString('base64'),
          'Accept-Encoding': 'identity',
          ...init.headers,
        },
      })
    } catch {
      throw new DavError(0, 'Could not reach the WebDAV server')
    }
    if (res.ok) return res
    await res.body?.cancel()
    if (res.status === 412) throw new PreconditionFailed()
    if (res.status === 401 || res.status === 403) throw new DavError(res.status, 'The WebDAV server refused access')
    if (res.status === 404) throw new DavError(404, 'Not found on the WebDAV server')
    if (res.status === 423) throw new DavError(423, 'The file is locked on the WebDAV server')
    if (res.status >= 300 && res.status < 400) throw new DavError(502, 'The WebDAV server sent a redirect. Check the address, including https://', res.headers.get('location') ?? undefined)
    throw new DavError(res.status, `The WebDAV server answered ${res.status}`)
  }

  /** Lists one folder, without the folder itself. */
  async list(folder = ''): Promise<Entry[]> { return (await this.look(folder, 1)).items.map(i => i.entry) }

  /** A folder, with what is directly in it if the depth is 1. */
  async look(folder: string, depth: 0 | 1): Promise<Listing> {
    const res = await this.request('PROPFIND', folder && folder + '/', {
      headers: { Depth: String(depth), 'Content-Type': 'application/xml' },
      body: PROPFIND_BODY,
    })
    const body = await res.text().catch(() => { throw new DavError(0, 'Could not reach the WebDAV server') })
    if (!/<([\w.-]+:)?multistatus[\s>/]/.test(body)) throw new DavError(502, 'That address is not a WebDAV folder')
    // The parser also takes half a document. What is missing from it would look deleted.
    const cut = () => new DavError(502, 'The WebDAV server sent an incomplete list')
    if (!/<\/([\w.-]+:)?multistatus\s*>/.test(body)) throw cut()
    let doc: any
    try { doc = xml.parse(body) } catch { throw cut() }
    const root = decodeURIComponent(new URL(this.#cfg.baseUrl).pathname)
    const prefix = folder ? folder + '/' : ''
    const items: Item[] = []
    const skipped: string[] = []
    let self: Listing['self'] = null
    for (const r of asArray<any>(doc?.multistatus?.response)) {
      if (typeof r?.href !== 'string') continue
      let pathname: string
      let bad = false
      try { pathname = new URL(r.href, this.#cfg.baseUrl).pathname } catch { continue }
      try { pathname = decodeURIComponent(pathname) } catch { pathname = roughly(pathname); bad = true }
      if (!pathname.startsWith(root)) continue
      const path = pathname.slice(root.length).replace(/\/$/, '')
      const prop = asArray<any>(r.propstat).find(s => String(s?.status).includes(' 200'))?.prop ?? {}
      // A name with ".." would lead out of the folder.
      if (path && (bad || BAD_NAME.test(path) || path.split('/').some(p => p === '' || p === '.' || p === '..'))) { if (path.startsWith(prefix)) skipped.push(path); continue }
      const isFolder = typeof prop.resourcetype === 'object' && prop.resourcetype !== null && 'collection' in prop.resourcetype
      // Without this a file would look like an empty folder.
      if (path !== '' && path === folder && !isFolder) throw new DavError(409, 'That is not a folder')
      const etag = prop.getetag ? cleanEtag(String(prop.getetag)) : null
      const deep = isFolder && isDeep(prop)
      if (path === '' || path === folder) { if (path === folder && isFolder) self = { etag, deep }; continue }
      if (!path.startsWith(prefix)) continue
      const modified = Date.parse(String(prop.getlastmodified ?? ''))
      items.push({ deep, entry: {
        path,
        type: isFolder ? 'folder' : 'file',
        etag,
        size: Number(prop.getcontentlength ?? 0),
        ...(!isFolder && !Number.isNaN(modified) && { modified }),
      } })
    }
    // Even an empty folder is in its own list.
    if (!self && !items.length) throw cut()
    return { self, items, skipped }
  }

  /**
   * Lists the whole vault or a folder with all below it, skipping hidden files. Nextcloud may refuse "Depth: infinity", so go folder by folder.
   * This asks for every folder. `Trees` brings its own `itemsOf`, to ask only for those that changed.
   */
  async tree(folder = '', itemsOf: (f: Folder) => Promise<Item[]> = async f => (await this.look(f.path, 1)).items): Promise<Entry[]> {
    const all: Entry[] = []
    const seen = new Set<string>([folder])
    let level: Folder[] = [{ path: folder, etag: null, deep: false }]
    for (let depth = 0; level.length && depth < 64; depth++) {
      const next: Folder[] = []
      for (let i = 0; i < level.length; i += 6) {
        const lists = await Promise.all(level.slice(i, i + 6).map(itemsOf))
        for (const { entry: e, deep } of lists.flat()) {
          if (e.path.split('/').at(-1)!.startsWith('.')) continue
          if (all.length >= 100_000) throw new DavError(502, 'The WebDAV folder has too many files')
          all.push(e)
          if (e.type === 'folder' && !seen.has(e.path)) { seen.add(e.path); next.push({ path: e.path, etag: e.etag, deep }) }
        }
      }
      level = next
    }
    // What is missing from a list would look deleted.
    if (level.length) throw new DavError(502, 'The WebDAV folders are nested too deeply')
    return all
  }

  async read(path: string): Promise<RemoteFile> {
    const res = await this.request('GET', path)
    const etag = res.headers.get('etag')
    if (!etag) throw new DavError(502, 'The WebDAV server sends no ETags, so conflicts could not be detected')
    const bytes = await res.arrayBuffer().catch(() => { throw new DavError(0, 'Could not reach the WebDAV server') })
    return { content: textOf(bytes), etag: cleanEtag(etag) }
  }

  /** The raw answer, for passing a file on without keeping it in memory. */
  stream(path: string): Promise<Response> { return this.request('GET', path, { timeout: 600_000 }) }
  async readBinary(path: string): Promise<Buffer> { return Buffer.from(await (await this.stream(path)).arrayBuffer()) }

  /**
   * Writes only if the file still has `ifMatch`, or only if it does not exist when `ifMatch` is null.
   * There is deliberately no unconditional write. Returns the new ETag, or null if the server sent none.
   */
  async write(path: string, content: string | Buffer, ifMatch: string | null, type = typeof content === 'string' ? 'text/markdown; charset=utf-8' : 'application/octet-stream'): Promise<string | null> {
    const res = await this.request('PUT', path, {
      body: content,
      timeout: typeof content === 'string' ? undefined : 600_000,
      headers: {
        'Content-Type': type,
        ...(ifMatch === null ? { 'If-None-Match': '*' } : { 'If-Match': ifMatch }),
      },
    })
    await res.body?.cancel()
    const etag = res.headers.get('etag')
    return etag && cleanEtag(etag)
  }

  async mkdir(path: string) { await this.request('MKCOL', path) }

  /** Creates a folder and its parents. Existing ones are fine (405). */
  async mkdirs(path: string) {
    const parts = path.split('/')
    for (let i = 1; i <= parts.length; i++) {
      try {
        await this.mkdir(parts.slice(0, i).join('/'))
      } catch (e) {
        if (!(e instanceof DavError && e.status === 405)) throw e
      }
    }
  }

  async move(from: string, to: string) {
    if (to.includes('/')) await this.mkdirs(to.split('/').slice(0, -1).join('/'))
    await this.request('MOVE', from, {
      headers: { Destination: this.#cfg.baseUrl + encodePath(to), Overwrite: 'F' },
    })
  }

  /** Puts a file aside, in a place that nobody else uses. */
  async discard(path: string, ifMatch: string, to: string) {
    await this.mkdirs(to.split('/').slice(0, -1).join('/'))
    await this.request('MOVE', path, { headers: { Destination: this.#cfg.baseUrl + encodePath(to), Overwrite: 'F', 'If-Match': ifMatch } })
  }
  async remove(path: string, ifMatch: string) {
    await this.request('DELETE', path, { headers: { 'If-Match': ifMatch } })
  }
  /** A folder with all that is in it. */
  async removeFolder(path: string) { await this.request('DELETE', path) }
  /**
   * WebDAV can only delete a folder with all that is in it. Another device may put a note into it right after the look, so the
   * folder first gets a name that nobody knows. Whatever came in until then goes back.
   */
  async removeEmptyFolder(path: string) {
    const full = () => new DavError(409, 'The folder is not empty')
    const inside = await this.look(path, 1)
    if (inside.items.length || inside.skipped.length) throw full()
    const aside = [...path.split('/').slice(0, -1), `.topaz-empty-${randomBytes(8).toString('hex')}`].join('/')
    try { await this.move(path, aside) } catch (e) {
      // Some servers allow no hidden folders.
      if (e instanceof DavError && [403, 405, 501].includes(e.status)) return this.removeFolder(path)
      throw e
    }
    let late: Entry[]
    try {
      const { items, skipped } = await this.look(aside, 1)
      // This could not be moved by its name, so the folder goes back as a whole.
      if (skipped.length) throw full()
      late = items.map(i => i.entry)
    } catch (e) { await this.move(aside, path).catch(() => {}); throw e }
    if (!late.length) return this.removeFolder(aside)
    await this.mkdirs(path)
    for (const { path: from } of late) {
      const name = from.split('/').at(-1)!
      for (let n = 1; ; n++) {
        try { await this.move(from, `${path}/${n === 1 ? name : name.replace(/(\.[^.]*)?$/, end => ` ${n}${end}`)}`); break } catch (e) { if (!(e instanceof PreconditionFailed) || n > 20) throw e }
      }
    }
    await this.removeFolder(aside)
    throw full()
  }
}
