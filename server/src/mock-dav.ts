/** In-memory WebDAV server that behaves like Nextcloud where it matters here: strong ETags and preconditions. */
import { createHash } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

import { CALENDAR_ROOT, MockCalendars } from './mock-caldav.ts'

const ROOT = '/remote.php/dav/files/demo/'
const escapeXml = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;')

export class MockDav {
  readonly username = 'demo'
  readonly password = 'demo-app-password'
  files = new Map<string, { body: Buffer; etag: string; modified: Date }>()
  folders = new Set<string>([''])
  calendars = new MockCalendars()
  log: { method: string; path: string; ifMatch?: string; ifNoneMatch?: string; status: number }[] = []
  /** Runs before a request is handled, so tests can change files at the worst moment. A number is the answer instead. */
  before?: (method: string, path: string) => number | void
  /** Some WebDAV servers send no ETag in PUT responses. */
  omitPutEtag = false
  /**
   * What the ETag of a folder covers. 'deep': all below it, as with Nextcloud. 'direct': only the names in the folder itself,
   * as with Apache. 'broken': it says it is like Nextcloud, but its folders never change their ETag.
   */
  folderEtags: 'deep' | 'direct' | 'broken' = 'deep'
  /** External storage of Nextcloud: folders where changes do not reach the ETags. */
  external = new Set<string>()
  /** Changes the answer to a listing, for example to cut it off. */
  spoil?: (path: string, body: string) => string
  #counter = 0
  /** Differs per start, so a restarted mock never reuses an ETag for other text. */
  #run = Math.random().toString(16).slice(2, 10)
  #server = createServer((req, res) => void this.#handle(req, res))

  get origin() { return `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}` }
  get baseUrl() { return this.origin + ROOT }

  /** Acts as another device writing directly to the server. */
  put(path: string, text: string | Buffer, modified = new Date()) {
    const parts = path.split('/')
    for (let i = 1; i < parts.length; i++) this.folders.add(parts.slice(0, i).join('/'))
    this.files.set(path, { body: Buffer.from(text as string), etag: `"${this.#run}${(++this.#counter).toString(16).padStart(6, '0')}"`, modified })
  }
  #isExternal(path: string) { return [...this.external].some(e => path === e || path.startsWith(e + '/')) }
  /** Made from what the tests put into `files` and `folders`, so it always fits. */
  #folderEtag(path: string): string {
    if (this.folderEtags === 'broken' || this.#isExternal(path)) return '"folder"'
    const hash = createHash('md5')
    const inside = (p: string) => p !== path && (path === '' || p.startsWith(path + '/')) && (this.folderEtags === 'deep' ? !this.#isExternal(p) : p.lastIndexOf('/') === (path ? path.length : -1))
    for (const p of [...this.folders, ...this.files.keys()].filter(inside).sort()) hash.update(p + '\n' + (this.folderEtags === 'deep' ? this.files.get(p)?.etag ?? '' : '') + '\n')
    return `"${hash.digest('hex')}"`
  }
  text(path: string) { return this.files.get(path)?.body.toString('utf8') }

  listen(port = 0, host = '127.0.0.1') {
    return new Promise<void>((resolve, reject) => {
      this.#server.once('error', reject)
      this.#server.listen(port, host, resolve)
    })
  }
  close() {
    this.#server.closeAllConnections()
    return new Promise<void>(r => this.#server.close(() => r()))
  }

  async #handle(req: IncomingMessage, res: ServerResponse) {
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    const method = req.method!
    const pathname = decodeURIComponent(new URL(req.url!, 'http://x').pathname)
    const path = pathname.slice(ROOT.length).replace(/\/$/, '')
    const send = (status: number, body: string | Buffer = '', headers: Record<string, string> = {}) => {
      this.log.push({ method, path, ifMatch: req.headers['if-match'], ifNoneMatch: req.headers['if-none-match'], status })
      res.writeHead(status, headers).end(body)
    }
    // Stands for the page where Nextcloud opens a file.
    if (pathname.startsWith('/index.php/f/')) return send(200, `<!doctype html><title>Nextcloud</title><h1>${escapeXml([...this.files.keys()][Number(pathname.split('/').at(-1)) - 100] ?? 'Not found')}</h1>`, { 'Content-Type': 'text/html; charset=utf-8' })
    const auth = 'Basic ' + Buffer.from(`${this.username}:${this.password}`).toString('base64')
    if (req.headers.authorization !== auth) return send(401)
    if (pathname.startsWith(CALENDAR_ROOT)) {
      return this.calendars.handle(method, pathname.slice(CALENDAR_ROOT.length).replace(/\/$/, ''), Buffer.concat(chunks).toString(), req.headers, send)
    }
    if (!pathname.startsWith(ROOT)) return send(404)
    if (method === 'PROPFIND' && Buffer.concat(chunks).includes('oc:fileid') && this.files.has(path)) {
      return send(207, `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:response><d:href>${escapeXml(pathname)}</d:href><d:propstat><d:prop><oc:fileid>${[...this.files.keys()].indexOf(path) + 100}</oc:fileid></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>`, { 'Content-Type': 'application/xml' })
    }
    const refused = this.before?.(method, path)
    if (refused) return send(refused)

    const file = this.files.get(path)
    const { 'if-match': ifMatch, 'if-none-match': ifNoneMatch } = req.headers
    if (ifMatch && (!file || (ifMatch !== '*' && ifMatch !== file.etag))) return send(412)
    if (ifNoneMatch === '*' && file) return send(412)
    const parentExists = (p: string) => this.folders.has(p.split('/').slice(0, -1).join('/'))

    switch (method) {
      case 'GET':
        return file ? send(200, file.body, { ETag: file.etag }) : send(404)
      case 'PUT':
        if (this.folders.has(path) || !parentExists(path)) return send(409)
        this.put(path, Buffer.concat(chunks))
        return send(file ? 204 : 201, '', this.omitPutEtag ? {} : { ETag: this.files.get(path)!.etag })
      case 'MKCOL':
        if (file || this.folders.has(path)) return send(405)
        if (!parentExists(path)) return send(409)
        this.folders.add(path)
        return send(201)
      case 'DELETE':
        if (file) this.files.delete(path)
        else if (path && this.folders.has(path)) {
          for (const f of [...this.files.keys()]) if (f.startsWith(path + '/')) this.files.delete(f)
          for (const f of [...this.folders]) if (f === path || f.startsWith(path + '/')) this.folders.delete(f)
        } else return send(404)
        return send(204)
      case 'MOVE': {
        const to = decodeURIComponent(new URL(String(req.headers.destination)).pathname).slice(ROOT.length).replace(/\/$/, '')
        if (!file && !this.folders.has(path)) return send(404)
        if (!parentExists(to)) return send(409)
        if (this.files.has(to) || this.folders.has(to)) return send(412)
        const rename = (p: string) => to + p.slice(path.length)
        for (const [p, f] of [...this.files]) {
          if (p === path || p.startsWith(path + '/')) { this.files.delete(p); this.files.set(rename(p), f) }
        }
        for (const p of [...this.folders]) {
          if (p === path || p.startsWith(path + '/')) { this.folders.delete(p); this.folders.add(rename(p)) }
        }
        return send(201)
      }
      case 'PROPFIND': {
        if (!file && !this.folders.has(path)) return send(404)
        const isChild = (p: string) => req.headers.depth !== '0' && p !== '' && p !== path && p.split('/').slice(0, -1).join('/') === path
        const folders = [path, ...[...this.folders].filter(isChild)].filter(p => this.folders.has(p))
        const files = file ? [path] : [...this.files.keys()].filter(isChild)
        const href = (p: string) => ROOT + p.split('/').map(encodeURIComponent).join('/')
        const item = (h: string, props: string) =>
          `<d:response><d:href>${escapeXml(h)}</d:href><d:propstat><d:prop>${props}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat>${this.folderEtags === 'direct' ? '<d:propstat><d:prop><oc:id/><oc:permissions/><nc:mount-type/></d:prop><d:status>HTTP/1.1 404 Not Found</d:status></d:propstat>' : ''}</d:response>`
        const own = (p: string) => (this.folderEtags === 'direct' ? '' : `<oc:id>00000042oc</oc:id><oc:permissions>${this.#isExternal(p) ? 'RMGDNVCK' : 'RGDNVCK'}</oc:permissions><nc:mount-type>${this.#isExternal(p) ? 'external' : ''}</nc:mount-type>`)
        const body = '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns" xmlns:nc="http://nextcloud.org/ns">' +
          folders.map(p => item(href(p) + (p ? '/' : ''), `<d:resourcetype><d:collection/></d:resourcetype><d:getetag>${escapeXml(this.#folderEtag(p))}</d:getetag>${own(p)}`)).join('') +
          files.map(p => {
            const f = this.files.get(p)!
            return item(href(p), `<d:resourcetype/><d:getetag>${escapeXml(f.etag)}</d:getetag><d:getcontentlength>${f.body.length}</d:getcontentlength><d:getlastmodified>${f.modified.toUTCString()}</d:getlastmodified>${own(p)}`)
          }).join('') + '</d:multistatus>'
        return send(207, this.spoil?.(path, body) ?? body, { 'Content-Type': 'application/xml' })
      }
      default:
        return send(405)
    }
  }
}
