/** Links that show one note, or all notes in a folder, to someone without an account, until a certain day. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { Readable } from 'node:stream'
import { withoutComments } from '../../shared/comments.ts'
import { embeddedFiles } from '../../shared/links.ts'
import { redact } from '../../shared/secrets.ts'
import { exportName, isExport, writeApkg } from './apkg.ts'
import { checkAttachmentPath, mediaType } from './attachments.ts'
import { withoutInfo } from './mediaInfo.ts'
import { checkPath } from './paths.ts'
import type { DeckData, Share, SharedDeck, Store } from './store.ts'
import type { Trees } from './trees.ts'
import { DavError, type Entry, type WebDav } from './webdav.ts'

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

/** The app has done this already. Here it is the last door. */
const hide = (text: string) => redact(withoutComments(text))
const isText = (v: unknown, max = 100_000): v is string => typeof v === 'string' && v.length <= max
const isCard = (c: any) => isText(c?.front) && isText(c.back) && typeof c.cloze === 'boolean' && !!c.files && typeof c.files === 'object' && Object.values(c.files).every(f => isText(f, 1000))

const isNote = (path: string) => /\.md$/i.test(path)
/** The notes in a folder and below, by their path from there. */
const notesIn = (all: Entry[], folder: string) => all.filter(e => e.type === 'file' && isNote(e.path) && e.path.startsWith(folder + '/')).map(e => e.path.slice(folder.length + 1)).sort()

type SharedFiles = Map<string, { path: string; size: number }>

export function shareRoutes(app: FastifyInstance, { store, trees, vaultOf, davOf }: {
  store: Store; trees: Trees; vaultOf: (req: FastifyRequest) => [user: number, vault: string]; davOf: (req: FastifyRequest) => WebDav
}) {
  app.get('/api/shares', async req => store.shares(...vaultOf(req)))
  app.post<{ Body: { path?: unknown; days?: unknown } | null }>('/api/shares', async (req, reply) => {
    const [user, vault] = vaultOf(req)
    const path = checkPath(req.body?.path)
    const days = Number(req.body?.days)
    if (!Number.isInteger(days) || days < 1 || days > 366) return reply.code(400).send({ error: 'The settings are invalid' })
    if (store.shares(user, vault).length >= 200) return reply.code(400).send({ error: 'There are too many shared notes. Stop sharing some first' })
    if (isNote(path)) await davOf(req).read(path)
    else if (!notesIn(await trees.list(davOf(req)), path).length) return reply.code(400).send({ error: 'There are no notes in this folder' })
    return store.addShare(user, vault, path, Date.now() + days * 86_400_000)
  })
  // ---- Decks of flashcards ----
  app.get('/api/shared-decks', async req => store.sharedDecks(...vaultOf(req)))
  /** With an `id`, the cards behind this link are replaced. */
  app.post<{ Body: Record<string, unknown> | null }>('/api/shared-decks', { bodyLimit: 50 * 1024 * 1024 }, async (req, reply) => {
    const [user, vault] = vaultOf(req)
    const { id, days, deck, name, cards, anki, media } = req.body ?? {}
    const valid = isText(deck, 2000) && isText(name, 200) && name.trim() !== '' && (id === undefined ? Number.isInteger(days) && Number(days) >= 1 && Number(days) <= 366 : Number.isSafeInteger(id))
      && Array.isArray(cards) && cards.length > 0 && cards.length <= 20_000 && cards.every(isCard)
      && isExport(anki) && Array.isArray(media) && media.length <= 5000 && media.every(m => isText(m?.name, 1000) && isText(m.path, 2000))
    if (!valid) return reply.code(400).send({ error: 'The settings are invalid' })
    if (id === undefined && store.sharedDecks(user, vault).length >= 100) return reply.code(400).send({ error: 'There are too many shared decks. Stop sharing some first' })
    const data: DeckData = {
      cards: cards.map(c => ({ front: hide(c.front), back: hide(c.back), cloze: c.cloze, files: { ...c.files } })),
      anki: anki.map(n => ({ ...n, front: hide(n.front), back: hide(n.back), schedules: n.schedules.map(() => null) })), media: media.map(m => ({ name: m.name, path: checkAttachmentPath(m.path) })),
    }
    const saved = store.saveSharedDeck(user, vault, { deck, name: name.trim(), expires: Date.now() + Number(days) * 86_400_000, data }, id as number | undefined)
    return saved ?? reply.code(404).send({ error: 'This link is no longer valid' })
  })
  app.delete<{ Querystring: { id?: string } }>('/api/shared-decks', async req => {
    store.removeSharedDeck(vaultOf(req)[0], Number(req.query.id) || 0)
    return { ok: true }
  })
  app.delete<{ Querystring: { id?: string } }>('/api/shares', async req => {
    store.removeShare(vaultOf(req)[0], Number(req.query.id) || 0)
    return { ok: true }
  })

  // ---- For visitors. The secret is in a header, because addresses end up in the logs of proxies. ----
  const limit = { config: { rateLimit: { max: 300, timeWindow: '5 minutes' } } }
  const files = new Map<string, { at: number; path: string; found: SharedFiles }>()
  const secretOf = (req: FastifyRequest) => /^Bearer ([\w-]{43})$/.exec(req.headers.authorization ?? '')?.[1]
  const openDeck = (req: FastifyRequest, count: boolean): [SharedDeck, WebDav] | null => {
    const secret = secretOf(req)
    const deck = secret && store.useSharedDeck(secret, count)
    if (!deck || store.getVault(deck.userId)?.baseUrl !== deck.vault) return null
    return [deck, store.openVault(deck.userId)!]
  }
  const open = (req: FastifyRequest, count: boolean): [Share, WebDav] => {
    const secret = secretOf(req)
    const share = secret && store.useShare(secret, count)
    const cfg = share && store.getVault(share.userId)
    // Someone who has moved on to another vault does not want to share a note of the same name from there.
    if (!cfg || cfg.baseUrl !== share.vault) throw GONE()
    return [share, store.openVault(share.userId)!]
  }
  /** The path of the note a visitor asks for. In a folder it has to be one of those that are listed. */
  const noteOf = async (share: Share, dav: WebDav, note: string | undefined): Promise<string> => {
    if (isNote(share.path)) { if (note) throw GONE(); return share.path }
    if (!note || !notesIn(await trees.list(dav), share.path).includes(note)) throw GONE()
    return `${share.path}/${note}`
  }
  const read = async (share: Share, path: string, dav: WebDav): Promise<[text: string, SharedFiles]> => {
    const { content } = await dav.read(path).catch(e => { throw e instanceof DavError && e.status === 404 ? GONE() : e })
    const text = publicText(content)
    let found: SharedFiles = new Map()
    if (/!\[/.test(text)) {
      const all = new Map((await trees.list(dav)).filter(e => e.type === 'file').map(e => [e.path, e.size]))
      found = new Map([...embeddedFiles(text, path, all.keys())].map(([target, path]) => [target, { path, size: all.get(path)! }]))
    }
    for (const [id, f] of files) if (Date.now() - f.at > FILES_MS) files.delete(id)
    if (files.size >= 500) files.delete(files.keys().next().value!)
    files.set(`${share.id}\n${path}`, { at: Date.now(), path, found })
    return [text, found]
  }
  app.get<{ Querystring: { note?: string } }>('/api/shared', limit, async (req, reply) => {
    const deck = openDeck(req, true)
    if (deck) {
      const [{ name, expires, data }] = deck
      return reply.headers({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }).send({ title: name, expires, text: '', files: [], cards: data.cards })
    }
    const note = typeof req.query.note === 'string' ? req.query.note : undefined
    // Going from note to note within a folder is one visit.
    const [share, dav] = open(req, !note)
    void reply.headers({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' })
    const title = (path: string) => path.split('/').at(-1)!.replace(/\.md$/i, '')
    if (!isNote(share.path) && !note) return { title: title(share.path), expires: share.expires, notes: notesIn(await trees.list(dav), share.path), text: '', files: [] }
    const path = await noteOf(share, dav, note)
    const [text, found] = await read(share, path, dav)
    return { title: title(path), text, expires: share.expires, files: [...found].map(([target, f]) => ({ target, size: f.size })) }
  })
  /** Only what the note shows, by the name the note uses for it. */
  app.get<{ Querystring: { target?: string; note?: string } }>('/api/shared/file', limit, async (req, reply) => {
    const deck = openDeck(req, false)
    if (deck) {
      const wanted = deck[0].data.media.find(m => m.name === req.query.target)
      if (!wanted) throw GONE()
      return sendFile(reply, deck[1], wanted.path)
    }
    const [share, dav] = open(req, false)
    const note = typeof req.query.note === 'string' && req.query.note ? req.query.note : undefined
    if (!isNote(share.path) !== !!note) throw GONE()
    // Only notes that were allowed before are known here.
    const known = files.get(`${share.id}\n${note ? `${share.path}/${note}` : share.path}`)
    const found = known && Date.now() - known.at <= FILES_MS ? known.found : (await read(share, await noteOf(share, dav, note), dav))[1]
    const file = found.get(String(req.query.target ?? ''))
    if (!file) throw GONE()
    return sendFile(reply, dav, file.path)
  })
  /** The cards as a deck for Anki and for another Topaz, without the dates of the owner. */
  app.get('/api/shared/deck', { config: { rateLimit: { max: 30, timeWindow: '5 minutes' } } }, async (req, reply) => {
    const deck = openDeck(req, false)
    if (!deck) throw GONE()
    const [{ data }, dav] = deck
    const files: { name: string; data: Buffer }[] = []
    let total = 0
    for (const m of data.media) {
      const bytes = await cleanFile(dav, m.path).then(x => all(x, 150 * 1024 * 1024 - total), e => { if (e instanceof DavError && e.status === 404) return null; throw e })
      if (bytes) { total += bytes.length; files.push({ name: m.name, data: bytes }) }
    }
    return reply.type('application/octet-stream').headers({ 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="${exportName()}"` }).send(Buffer.from(writeApkg(data.anki, files)))
  })
}

/** Photos of a phone say where they were taken. */
async function cleanFile(dav: WebDav, path: string): Promise<Buffer | AsyncIterable<Buffer>> {
  const res = await dav.stream(path)
  return res.body ? withoutInfo(res.body as unknown as AsyncIterable<Uint8Array>) : Buffer.alloc(0)
}
async function all(data: Buffer | AsyncIterable<Buffer>, max = 150 * 1024 * 1024): Promise<Buffer> {
  if (Buffer.isBuffer(data)) {
    if (data.length > max) throw Object.assign(new Error('This deck is too large'), { statusCode: 413 })
    return data
  }
  const parts: Buffer[] = []
  let size = 0
  for await (const p of data) {
    size += p.length
    if (size > max) throw Object.assign(new Error('This deck is too large'), { statusCode: 413 })
    parts.push(p)
  }
  return Buffer.concat(parts)
}
async function sendFile(reply: FastifyReply, dav: WebDav, path: string) {
  const clean = await cleanFile(dav, path)
  return reply.type(mediaType(path) ?? 'application/octet-stream').headers({
    'Cache-Control': 'no-store', 'Content-Disposition': 'attachment', 'Content-Security-Policy': "default-src 'none'; sandbox",
  }).send(Buffer.isBuffer(clean) ? clean : Readable.from(clean, { objectMode: false }))
}
