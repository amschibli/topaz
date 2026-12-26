/** Links that show one note to someone without an account, until a certain day. */
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { Readable } from 'node:stream'
import { withoutComments } from '../../shared/comments.ts'
import { embeddedFiles } from '../../shared/links.ts'
import { redact } from '../../shared/secrets.ts'
import { mediaType } from './attachments.ts'
import { checkNotePath } from './paths.ts'
import type { Share, Store } from './store.ts'
import type { Trees } from './trees.ts'
import { DavError, WebDav } from './webdav.ts'

class NotShared extends Error { statusCode = 404 }
const GONE = () => new NotShared('This link is no longer valid')
const PROPERTIES = /^\uFEFF?---[ \t]*\r?\n(?:[\s\S]*?\r?\n)??(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/
/** For how long the files of a note stay known, so that ten pictures do not mean reading the note ten times. */
const FILES_MS = 60_000

/**
 * What a visitor gets. Properties, comments and secrets are not just hidden by the page: they never leave the server.
 * Secrets come last. One at the end of a comment can take the end mark with it, and the rest of the comment would show.
 */
export const publicText = (text: string) => redact(withoutComments(text.replace(PROPERTIES, '')))

type SharedFiles = Map<string, { path: string; size: number }>

export function shareRoutes(app: FastifyInstance, { store, trees, vaultOf, davOf }: {
  store: Store; trees: Trees; vaultOf: (req: FastifyRequest) => [user: number, vault: string]; davOf: (req: FastifyRequest) => WebDav
}) {
  app.get('/api/shares', async req => store.shares(...vaultOf(req)))
  app.post<{ Body: { path?: unknown; days?: unknown } | null }>('/api/shares', async (req, reply) => {
    const [user, vault] = vaultOf(req)
    const path = checkNotePath(req.body?.path)
    const days = Number(req.body?.days)
    if (!Number.isInteger(days) || days < 1 || days > 366) return reply.code(400).send({ error: 'The settings are invalid' })
    if (store.shares(user, vault).length >= 200) return reply.code(400).send({ error: 'There are too many shared notes. Stop sharing some first' })
    await davOf(req).read(path)
    return store.addShare(user, vault, path, Date.now() + days * 86_400_000)
  })
  app.delete<{ Querystring: { id?: string } }>('/api/shares', async req => {
    store.removeShare(vaultOf(req)[0], Number(req.query.id) || 0)
    return { ok: true }
  })

  // ---- For visitors. The secret is in a header, because addresses end up in the logs of proxies. ----
  const limit = { config: { rateLimit: { max: 300, timeWindow: '5 minutes' } } }
  const files = new Map<number, { at: number; path: string; found: SharedFiles }>()
  const open = (req: FastifyRequest, count: boolean): [Share, WebDav] => {
    const secret = /^Bearer ([\w-]{43})$/.exec(req.headers.authorization ?? '')?.[1]
    const share = secret && store.useShare(secret, count)
    const cfg = share && store.getVault(share.userId)
    // Someone who has moved on to another vault does not want to share a note of the same name from there.
    if (!cfg || cfg.baseUrl !== share.vault) throw GONE()
    return [share, new WebDav(cfg)]
  }
  const read = async (share: Share, dav: WebDav): Promise<[text: string, SharedFiles]> => {
    const { content } = await dav.read(share.path).catch(e => { throw e instanceof DavError && e.status === 404 ? GONE() : e })
    const text = publicText(content)
    let found: SharedFiles = new Map()
    if (/!\[/.test(text)) {
      const all = new Map((await trees.list(dav)).filter(e => e.type === 'file').map(e => [e.path, e.size]))
      found = new Map([...embeddedFiles(text, share.path, all.keys())].map(([target, path]) => [target, { path, size: all.get(path)! }]))
    }
    for (const [id, f] of files) if (Date.now() - f.at > FILES_MS) files.delete(id)
    files.set(share.id, { at: Date.now(), path: share.path, found })
    return [text, found]
  }
  app.get('/api/shared', limit, async (req, reply) => {
    const [share, dav] = open(req, true)
    const [text, found] = await read(share, dav)
    void reply.headers({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' })
    return { title: share.path.split('/').at(-1)!.replace(/\.md$/i, ''), text, expires: share.expires, files: [...found].map(([target, f]) => ({ target, size: f.size })) }
  })
  /** Only what the note shows, by the name the note uses for it. */
  app.get<{ Querystring: { target?: string } }>('/api/shared/file', limit, async (req, reply) => {
    const [share, dav] = open(req, false)
    const known = files.get(share.id)
    const found = known && known.path === share.path && Date.now() - known.at <= FILES_MS ? known.found : (await read(share, dav))[1]
    const file = found.get(String(req.query.target ?? ''))
    if (!file) throw GONE()
    const res = await dav.stream(file.path)
    return reply.type(mediaType(file.path) ?? 'application/octet-stream').headers({
      'Cache-Control': 'no-store', 'Content-Disposition': 'attachment', 'Content-Security-Policy': "default-src 'none'; sandbox",
    }).send(res.body ? Readable.fromWeb(res.body as import('node:stream/web').ReadableStream) : '')
  })
}
