/**
 * What the server uses of Fastify, without a network: requests come from the page of the app and go through the same routes, checks and error messages.
 * The tests of the server also run with this (vitest.config.ts).
 */
import { piecesOf, Readable } from './stream.ts'

type Headers = Record<string, string>
export interface FastifyRequest {
  method: string; url: string; headers: Headers; query: Record<string, string>; params: Record<string, string>; body: unknown
  cookies: Record<string, string>; ip: string; log: Log; routeOptions: { url?: string }; raw: { on(name: string, fn: () => void): void }
}
export interface FastifyReply {
  statusCode: number; sent: boolean
  code(n: number): FastifyReply; type(t: string): FastifyReply; header(name: string, value: unknown): FastifyReply; headers(h: Record<string, unknown>): FastifyReply
  getHeader(name: string): unknown; send(payload?: unknown): FastifyReply; redirect(url: string, code?: number): FastifyReply
  setCookie(name: string, value: string, options?: Record<string, unknown>): FastifyReply; clearCookie(name: string, options?: Record<string, unknown>): FastifyReply
  raw: { on(name: string, fn: () => void): void }
}
interface Log { error(e: unknown): void; warn(e: unknown): void; info(e: unknown): void }
type Hook = (req: FastifyRequest, reply: FastifyReply, payload?: unknown) => Promise<unknown>
type Handler = (req: FastifyRequest, reply: FastifyReply) => unknown
type OnError = (e: Error & { statusCode?: number }, req: FastifyRequest, reply: FastifyReply) => unknown
interface Parser { as: 'string' | 'buffer'; limit?: number; run: (req: FastifyRequest, body: unknown, done: (e: Error | null, body?: unknown) => void) => void }
interface Options { bodyLimit?: number; config?: unknown }
interface Route { scope: Scope; options: Options; handler: Handler; path: string }

export interface Asked { method: string; url: string; headers?: Record<string, string | string[] | undefined>; body?: Uint8Array | null; signal?: AbortSignal; ip?: string }
export interface Answer { status: number; headers: Record<string, string | string[]>; body: AsyncIterable<Uint8Array> }

const problem = (statusCode: number, message: string) => Object.assign(new Error(message), { statusCode })
const NAMES: Record<number, string> = { 400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 409: 'Conflict', 413: 'Payload Too Large', 415: 'Unsupported Media Type', 500: 'Internal Server Error' }

/** A part of the server with hooks and parsers of its own, which also has those of the parts around it. */
class Scope {
  parent: Scope | null
  prefix: string
  root: Root
  hooks: Record<'onRequest' | 'onSend', Hook[]> = { onRequest: [], onSend: [] }
  parsers = new Map<string, Parser>()
  onError: OnError | null = null
  /** Whether this part reads no kind of body but its own. */
  ownParsers = false
  constructor(parent: Scope | null, prefix: string, root: Root) { this.parent = parent; this.prefix = prefix; this.root = root }
  chain(): Scope[] { return [...this.parent?.chain() ?? [], this] }
}
interface Root { routes: Map<string, Route>; onListen: (() => Promise<void>)[]; onClose: (() => Promise<void>)[]; log: Log; limit: number }

function api(scope: Scope) {
  const { root } = scope
  const add = (method: string) => (path: string, a: Options | Handler, b?: Handler) => {
    // The beginning of a part also has an address without the last "/".
    for (const full of scope.prefix && path === '/' ? [scope.prefix, scope.prefix + '/'] : [scope.prefix + path]) {
      const key = `${method} ${full}`
      if (root.routes.has(key)) throw new Error(`${key} is there twice`)
      root.routes.set(key, { scope, options: b ? a as Options : {}, handler: b ?? a as Handler, path: full })
    }
    return it
  }
  const it = {
    log: root.log,
    get: add('GET'), post: add('POST'), put: add('PUT'), patch: add('PATCH'), delete: add('DELETE'), head: add('HEAD'), options: add('OPTIONS'),
    all(path: string, a: Options | Handler, b?: Handler) { for (const m of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) add(m)(path, a, b); return it },
    route(r: { method: string | string[]; url: string; handler: Handler } & Options) { for (const m of [r.method].flat()) add(m)(r.url, r, r.handler); return it },
    addHook(name: string, fn: (...args: never[]) => Promise<unknown>) {
      if (name === 'onListen' || name === 'onClose') root[name].push(fn as () => Promise<void>)
      else if (name === 'onRequest' || name === 'onSend') scope.hooks[name].push(fn as unknown as Hook)
      else throw new Error(`There is no hook ${name} here`)
      return it
    },
    setErrorHandler(fn: OnError) { scope.onError = fn; return it },
    addContentTypeParser(type: string, o: { parseAs: Parser['as']; bodyLimit?: number }, run: Parser['run']) { scope.parsers.set(type, { as: o.parseAs, ...(o.bodyLimit && { limit: o.bodyLimit }), run }); return it },
    removeAllContentTypeParsers() { scope.parsers.clear(); scope.ownParsers = true; return it },
    async register(plugin: (app: never, o: never) => unknown, o: { prefix?: string } = {}) { await plugin(api(new Scope(scope, scope.prefix + (o.prefix ?? ''), root)) as never, o as never); return it },
    async ready() { return it },
    async listen(_o?: unknown) { for (const fn of root.onListen) await fn(); return '' },
    async close() { for (const fn of [...root.onClose].reverse()) await fn() },
    handle: (asked: Asked) => handle(root, scope, asked),
    async inject(o: string | { method?: string; url: string; headers?: Asked['headers']; payload?: unknown; body?: unknown; cookies?: Record<string, string>; query?: Record<string, string>; remoteAddress?: string }) {
      const q = typeof o === 'string' ? { url: o } : o
      const headers: Record<string, string | string[] | undefined> = {}
      for (const [k, v] of Object.entries(q.headers ?? {})) headers[k.toLowerCase()] = v
      let body = q.payload ?? q.body
      if (body !== undefined && body !== null && typeof body !== 'string' && !(body instanceof Uint8Array)) { body = JSON.stringify(body); headers['content-type'] ??= 'application/json' }
      if (q.cookies) headers.cookie = [headers.cookie, ...Object.entries(q.cookies).map(([k, v]) => `${k}=${encodeURIComponent(v)}`)].filter(Boolean).join('; ')
      const url = q.query ? `${q.url}?${new URLSearchParams(q.query)}` : q.url
      const a = await handle(root, scope, { method: q.method ?? 'GET', url, headers: { 'user-agent': 'lightMyRequest', ...headers }, ip: q.remoteAddress ?? '127.0.0.1', body: body === undefined || body === null ? null : typeof body === 'string' ? new TextEncoder().encode(body) : body as Uint8Array })
      const pieces: Uint8Array[] = []
      for await (const p of a.body) pieces.push(p)
      const rawPayload = Buffer.concat(pieces)
      const payload = rawPayload.toString('utf8')
      const set = [a.headers['set-cookie'] ?? []].flat()
      return {
        statusCode: a.status, headers: a.headers, rawPayload, payload, body: payload, json: () => JSON.parse(payload),
        cookies: set.map(c => { const [first, ...rest] = c.split('; '); const at = first!.indexOf('='); return { name: first!.slice(0, at), value: decodeURIComponent(first!.slice(at + 1)), ...Object.fromEntries(rest.map(r => { const [k, v] = r.split('='); const name = k!.toLowerCase().replace(/-(\w)/g, (_, l: string) => l.toUpperCase()); return [name === 'samesite' ? 'sameSite' : name === 'httponly' ? 'httpOnly' : name, v === undefined ? true : name === 'maxAge' ? Number(v) : v] })) } }),
      }
    },
  }
  return it
}
export type FastifyInstance = ReturnType<typeof api>

function cookiesOf(header = ''): Record<string, string> {
  const out: Record<string, string> = Object.create(null) as Record<string, string>
  for (const part of header.split(/; */)) {
    const at = part.indexOf('=')
    if (at < 1) continue
    const name = part.slice(0, at).trim()
    if (name in out) continue
    try { out[name] = decodeURIComponent(part.slice(at + 1).trim()) } catch { out[name] = part.slice(at + 1).trim() }
  }
  return out
}
function cookie(name: string, value: string, o: Record<string, unknown> = {}) {
  let c = `${name}=${encodeURIComponent(value)}`
  if (o.maxAge !== undefined) c += `; Max-Age=${o.maxAge}`
  if (o.path) c += `; Path=${o.path}`
  if (o.expires) c += `; Expires=${(o.expires as Date).toUTCString()}`
  if (o.httpOnly) c += '; HttpOnly'
  if (o.secure) c += '; Secure'
  if (o.sameSite) c += `; SameSite=${String(o.sameSite).replace(/^./, l => l.toUpperCase())}`
  return c
}

async function parse(route: Route, req: FastifyRequest, data: Uint8Array | null | undefined) {
  if (['GET', 'HEAD'].includes(req.method) || !data) return undefined
  const type = (req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase()
  if (!type && !data.length) return undefined
  const all = route.scope.chain().reverse()
  const own = all.findIndex(s => s.ownParsers)
  const scopes = own < 0 ? all : all.slice(0, own + 1)
  const usual = own < 0 && (type === 'application/json' || type === 'text/plain')
  const parser = scopes.map(s => s.parsers.get(type)).find(Boolean) ?? (usual ? null : scopes.map(s => s.parsers.get('*')).find(Boolean))
  if (data.length > (route.options.bodyLimit ?? parser?.limit ?? route.scope.root.limit)) throw problem(413, 'Request body is too large')
  const read = () => Buffer.from(data.buffer, data.byteOffset, data.byteLength)
  if (parser) return new Promise((resolve, reject) => parser.run(req, parser.as === 'string' ? read().toString('utf8') : read(), (e, body) => (e ? reject(e) : resolve(body))))
  if (usual && type === 'text/plain') return read().toString('utf8')
  if (!usual) throw problem(415, `Unsupported Media Type`)
  if (!data.length) throw problem(400, "Body cannot be empty when content-type is set to 'application/json'")
  try {
    return JSON.parse(read().toString('utf8'), (k, v: unknown) => {
      // Such names could change what all objects have in common.
      if (k === '__proto__' || (k === 'constructor' && v && typeof v === 'object' && 'prototype' in v)) throw new Error('forbidden')
      return v
    })
  } catch { throw problem(400, 'Body is not valid JSON') }
}

const NOTHING = Symbol('nothing sent')
async function handle(root: Root, top: Scope, asked: Asked): Promise<Answer> {
  let url: URL
  let path: string
  try {
    url = new URL(asked.url, 'http://localhost')
    path = decodeURI(url.pathname)
  } catch {
    return { status: 400, headers: { 'content-type': 'application/json; charset=utf-8' }, body: (async function* () { yield Buffer.from('{"statusCode":400,"error":"Bad Request","message":"Invalid URL"}') })() }
  }
  const headers: Headers = {}
  for (const [k, v] of Object.entries(asked.headers ?? {})) if (v !== undefined) headers[k.toLowerCase()] = [v].flat().join(', ')
  const route = root.routes.get(`${asked.method} ${path}`) ?? (asked.method === 'HEAD' ? root.routes.get(`GET ${path}`) : undefined)
  // One that does not fit any route still belongs to the part with its beginning.
  const scope = route?.scope ?? top
  const ended: (() => void)[] = []
  const over = () => { for (const fn of ended.splice(0)) fn() }
  if (asked.signal?.aborted) over()
  else asked.signal?.addEventListener('abort', over, { once: true })
  const raw = { on(name: string, fn: () => void) { if (name === 'close') { if (asked.signal?.aborted) fn(); else ended.push(fn) } } }
  const query: Record<string, string> = Object.create(null) as Record<string, string>
  for (const [k, v] of url.searchParams) query[k] = v
  const req: FastifyRequest = { method: asked.method, url: asked.url, headers, query, params: {}, body: undefined, cookies: cookiesOf(headers.cookie), ip: asked.ip ?? '127.0.0.1', log: root.log, routeOptions: route ? { url: route.path } : {}, raw }

  const out: Record<string, string | string[]> = {}
  let payload: unknown = NOTHING
  const reply: FastifyReply = {
    statusCode: 200, sent: false, raw,
    code(n) { reply.statusCode = n; return reply },
    type(t) { return reply.header('content-type', t) },
    header(name, value) {
      const k = name.toLowerCase()
      if (k === 'set-cookie') out[k] = [out[k] ?? [], String(value)].flat()
      else out[k] = String(value)
      return reply
    },
    headers(h) { for (const [k, v] of Object.entries(h)) reply.header(k, v); return reply },
    getHeader: name => out[name.toLowerCase()],
    send(p) { payload = p; reply.sent = true; return reply },
    redirect(to, code = 302) { return reply.code(code).header('location', to).send('') },
    setCookie: (name, value, o) => reply.header('set-cookie', cookie(name, value, o)),
    clearCookie: (name, o) => reply.header('set-cookie', cookie(name, '', { ...o, expires: new Date(0), maxAge: undefined })),
  }
  /** What a function gives back is the answer, unless it has sent one itself. */
  const take = (value: unknown) => { if (value !== undefined && value !== reply && !reply.sent) { payload = value; reply.sent = true } }

  const scopes = scope.chain()
  try {
    for (const s of scopes) for (const hook of s.hooks.onRequest) { take(await hook(req, reply)); if (reply.sent) break }
    if (!reply.sent) {
      if (!route) { reply.code(404); payload = { message: `Route ${asked.method}:${asked.url} not found`, error: 'Not Found', statusCode: 404 } }
      else {
        req.body = await parse(route, req, asked.body)
        take(await route.handler(req, reply))
      }
    }
  } catch (e) {
    const error = e as Error & { statusCode?: number }
    const onError = [...scopes].reverse().find(s => s.onError)?.onError
    payload = NOTHING
    reply.sent = false
    if (onError) take(await onError(error, req, reply))
    else { reply.code(error.statusCode ?? 500); payload = { statusCode: reply.statusCode, error: NAMES[reply.statusCode] ?? 'Error', message: error.message } }
  }
  for (const s of scopes) for (const hook of s.hooks.onSend) await hook(req, reply, payload)

  const [type, body] = bodyOf(payload)
  if (type && !out['content-type']) out['content-type'] = type
  if (body instanceof Uint8Array) out['content-length'] ??= String(body.length)
  return {
    status: reply.statusCode, headers: out,
    body: (async function* () {
      try {
        if (asked.method === 'HEAD') return
        if (body instanceof Uint8Array) { if (body.length) yield body; return }
        for await (const piece of body) { if (asked.signal?.aborted) return; yield typeof piece === 'string' ? Buffer.from(piece) : piece as Uint8Array }
      } finally { asked.signal?.removeEventListener('abort', over); over() }
    })(),
  }
}
function bodyOf(p: unknown): [type: string | null, body: Uint8Array | AsyncIterable<unknown>] {
  if (p === NOTHING || p === undefined || p === null) return [p === null ? 'application/json; charset=utf-8' : null, Buffer.from(p === null ? 'null' : '')]
  if (typeof p === 'string') return ['text/plain; charset=utf-8', Buffer.from(p)]
  if (p instanceof Uint8Array) return ['application/octet-stream', p]
  if (p instanceof Readable) return ['application/octet-stream', p]
  if (p instanceof ReadableStream) return ['application/octet-stream', piecesOf(p as ReadableStream<Uint8Array>)]
  return ['application/json; charset=utf-8', Buffer.from(JSON.stringify(p))]
}

export default function Fastify(o: { bodyLimit?: number; logger?: unknown; trustProxy?: unknown } = {}): FastifyInstance {
  const say = (e: unknown) => { if (o.logger) console.error(e) }
  const root: Root = { routes: new Map(), onListen: [], onClose: [], log: { error: say, warn: say, info: () => {} }, limit: o.bodyLimit ?? 1024 * 1024 }
  return api(new Scope(null, '', root))
}
