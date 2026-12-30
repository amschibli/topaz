/**
 * Access tokens for scripts and servers, and the few addresses that accept them. Everything here answers in plain text, so
 * that curl is all it takes. No other address of Topaz accepts a token, and these accept nothing else.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { isOffice, isSlides } from '../../shared/links.ts'
import { redact } from '../../shared/secrets.ts'
import { appendCapture, dailyPath, fillTemplate, type DailySettings } from '../../shared/daily.ts'
import { checkNotePath, checkPath, PathError } from './paths.ts'
import { readMany } from './save.ts'
import type { AccessToken, Store } from './store.ts'
import { readVaultSettings } from './vaultSettings.ts'
import type { Trees } from './trees.ts'
import { DavError, PreconditionFailed, type Entry, type RemoteFile, type WebDav } from './webdav.ts'

export class Refused extends Error {
  statusCode: number
  constructor(statusCode: number, message: string) { super(message); this.statusCode = statusCode }
}

export const isTokenName = (s: string) => /^[\p{L}\p{N}][\p{L}\p{N} ._@-]{0,39}$/u.test(s)
export function isZone(zone: unknown): zone is string {
  if (typeof zone !== 'string' || zone.length > 60) return false
  try { new Intl.DateTimeFormat('en', { timeZone: zone }); return true } catch { return false }
}

/** The time on the wall there, as a date whose hours and days read right here. Servers usually run on UTC. */
export function wallClock(zone: string, now: Date): Date {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(now)
  const p = Object.fromEntries(parts.map(x => [x.type, Number(x.value)])) as Record<'year' | 'month' | 'day' | 'hour' | 'minute' | 'second', number>
  return new Date(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
}

/** Colors and other control characters of a terminal. */
const CONTROL = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-_]|[\x00-\x08\x0b-\x1f\x7f]/g

type Kind = 'line' | 'code' | 'task'
/**
 * What is written into the note. The name of the token comes first and cannot be left out, so it is always clear where a line
 * came from. It must not be able to hide or change anything else in the note.
 */
export function entryOf(name: string, kind: Kind, raw: string, o: { title?: string; due?: string } = {}): string | null {
  const text = raw.replace(/\r\n?/g, '\n').replace(CONTROL, '').replace(/^\n+/, '').trimEnd()
  if (!text) return null
  // An open code block would swallow the rest of the note.
  if (kind === 'code' || /^\s*(?:`{3}|~{3})/m.test(text)) {
    const fence = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map(m => m[0].length + 1)))
    const title = (o.title ?? '').replace(CONTROL, '').replace(/\s+/g, ' ').trim()
    return `${name}:${title && ' ' + harmless(title)}\n${fence}\n${text}\n${fence}`
  }
  const [first, ...rest] = harmless(text).split('\n')
  return [`${kind === 'task' ? '[ ] ' : ''}${name}: ${first!.trim()}${kind === 'task' && o.due ? ' 📅 ' + o.due : ''}`, ...rest].join('\n')
}
/** The start of a comment would hide what follows, and that of a formula would take it in. */
const harmless = (s: string) => s.replace(/<!--/g, '\\<!--').replace(/%%/g, '\\%\\%').replace(/\$\$/g, '\\$\\$')

/** Adds to a note, whatever else happens to it at the same time. `create` gives the text of a new one. */
async function append(dav: WebDav, path: string, add: (old: string) => string, create: () => Promise<string>, onReplace: (old: string, next: string) => void) {
  let madeFolders = false
  for (let i = 0; i < 6; i++) {
    let old: RemoteFile | null
    try { old = await dav.read(path) } catch (e) {
      if (!(e instanceof DavError && e.status === 404)) throw e
      old = null
    }
    const text = add(old ? old.content : await create())
    try {
      await dav.write(path, text, old && old.etag)
      if (old) onReplace(old.content, text)
      return
    } catch (e) {
      if (e instanceof PreconditionFailed) continue
      if (old || madeFolders || !(e instanceof DavError && [404, 409].includes(e.status)) || !path.includes('/')) throw e
      madeFolders = true
      await dav.mkdirs(path.split('/').slice(0, -1).join('/'))
    }
  }
  throw new Refused(409, 'The note keeps changing. Try again in a moment')
}

const clean = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/^\/+|\/+$/g, '') : '')
export const lower = (s: string) => s.normalize('NFC').toLowerCase()

type AddOptions = { text: string; as?: string; title?: string; due?: string }

/** What tokens may do, for all the ways to use one. Every check of a right is in here. */
export class Access {
  #store: Store
  #trees: Trees
  #log: (e: unknown) => void
  #queue = new Map<number, Promise<unknown>>()
  constructor(store: Store, trees: Trees, log: (e: unknown) => void) { this.#store = store; this.#trees = trees; this.#log = log }

  /** One after the other, because many servers run their jobs at the same minute. */
  #inTurn<T>(user: number, fn: () => Promise<T>): Promise<T> {
    const run = (this.#queue.get(user) ?? Promise.resolve()).then(fn)
    const settled = run.catch(() => {}).finally(() => { if (this.#queue.get(user) === settled) this.#queue.delete(user) })
    this.#queue.set(user, settled)
    return run
  }

  /** Whether passwords and keys are blacked out in what a token reads. */
  hides(token: AccessToken): boolean { return this.#store.getPreferences(token.userId).aiHideSecrets !== false }
  token(req: FastifyRequest): AccessToken {
    const secret = /^Bearer (tpz_[\w-]{43})$/.exec(req.headers.authorization ?? '')?.[1]
    const token = secret && this.#store.useToken(secret, req.ip)
    if (!token) throw new Refused(401, 'The access token is missing, wrong or no longer valid')
    return token
  }
  #dav(token: AccessToken): [WebDav, vault: string] {
    const vault = this.#store.getVault(token.userId)
    if (!vault) throw new Refused(409, 'No vault connected yet')
    return [this.#store.openVault(token.userId)!, vault.baseUrl]
  }

  async add(token: AccessToken, { text, as = 'line', title, due }: AddOptions): Promise<void> {
    if (!token.add) throw new Refused(403, 'This access token may not add anything')
    const [dav, vault] = this.#dav(token)
    if (as !== 'line' && as !== 'code' && as !== 'task') throw new Refused(400, 'Use as=line, as=code or as=task')
    if (due && (!/^\d{4}-\d\d-\d\d$/.test(due) || Number.isNaN(Date.parse(due)))) throw new Refused(400, 'The date must look like 2026-12-31')
    const entry = entryOf(token.name, as, text, { title: title?.slice(0, 200), due })
    if (!entry) throw new Refused(400, 'There is nothing to add')
    const prefs = this.#store.getPreferences(token.userId)
    const now = wallClock(token.zone, new Date())
    let path = token.note
    let create = async () => ''
    if (!path) {
      const theirs = await readVaultSettings(dav)
      const daily: DailySettings = prefs.ownFolders === true ? { folder: clean(prefs.dailyFolder), format: clean(prefs.dailyFormat) || 'YYYY-MM-DD', template: clean(prefs.dailyTemplate) } : theirs.daily
      path = checkNotePath(dailyPath(daily, now))
      const template = daily.template && checkNotePath(daily.template.replace(/\.md$/i, '') + '.md')
      const target = path
      if (template) create = async () => {
        try { return fillTemplate((await dav.read(template)).content, target, theirs.templates, now) } catch (e) {
          if (e instanceof DavError && e.status === 404) return ''
          throw e
        }
      }
    }
    const target = path
    await this.#inTurn(token.userId, () => append(dav, target, old => appendCapture(old, entry, as === 'task' || prefs.captureTime === false ? null : now), create, (old, next) => {
      // The history is an extra. It must never make this fail.
      try { this.#store.addVersion(token.userId, vault, target, old, next) } catch (e) { this.#log(e) }
    }))
  }

  /** The notes the token may read, and the other files beside them. */
  async #readable(token: AccessToken): Promise<[WebDav, notes: Entry[], vault: string, others: Entry[]]> {
    if (!token.read) throw new Refused(403, 'This access token may not read notes')
    const [dav, vault] = this.#dav(token)
    const files = (await this.#trees.list(dav, token.folder)).filter(e => e.type === 'file')
    const isNote = (e: Entry) => /\.md$/i.test(e.path)
    return [dav, files.filter(isNote), vault, files.filter(e => !isNote(e))]
  }
  /** What Topaz has read from pictures and documents. A text only counts for the file it was read from, not for a newer one. */
  #written(token: AccessToken, vault: string, others: Entry[]): { name: string; modified?: number; text: string }[] {
    const there = new Map(others.map(e => [e.path, e]))
    const out: { name: string; modified?: number; text: string }[] = []
    for (let since = 0, more = true; more && there.size;) {
      const part = this.#store.fileTexts(token.userId, vault, since)
      for (const f of part.texts) {
        const e = there.get(f.path)
        if (!e || (f.etag !== e.etag && f.size !== e.size) || !f.pages.some(p => p?.trim())) continue
        out.push({ name: f.path, modified: e.modified, text: f.pages.length === 1 ? f.pages[0]! : f.pages.map((p, i) => `[${isSlides(f.path) ? 'Slide' : isOffice(f.path) ? 'Part' : 'Page'} ${i + 1}]\n${p?.trim() || (p === null ? '(This page is a picture that nobody has read yet.)' : '')}`).join('\n') })
      }
      since = part.texts.at(-1)?.rev ?? since
      more = part.more
    }
    return out
  }
  async files(token: AccessToken): Promise<{ name: string; modified?: number; text: string }[]> {
    const [, , vault, others] = await this.#readable(token)
    return this.#written(token, vault, others)
  }
  /** Without the ending ".md", in order. */
  async list(token: AccessToken): Promise<{ name: string; modified?: number }[]> {
    return (await this.#readable(token))[1].map(e => ({ name: nameOf(e), modified: e.modified })).sort((a, b) => a.name.localeCompare(b.name))
  }
  /** By the whole path, or just the name as in a link. */
  async read(token: AccessToken, name: string): Promise<{ name: string; text: string }> {
    const wanted = checkPath(name.trim().replace(/\.md$/i, ''))
    const [dav, entries, vault, others] = await this.#readable(token)
    const all = entries.map(nameOf).sort((a, b) => a.localeCompare(b))
    const exact = all.filter(n => lower(n) === lower(wanted))
    const found = exact.length ? exact : all.filter(n => lower('/' + n).endsWith(lower('/' + wanted)))
    const file = found.length ? null : others.find(e => lower(e.path) === lower(wanted)) ?? others.find(e => lower('/' + e.path).endsWith(lower('/' + wanted)))
    if (file) {
      const read = this.#written(token, vault, [file])[0]
      if (!read) throw new Refused(404, `“${file.path}” is a file, and no text was read from it yet`)
      return read
    }
    if (!found.length) throw new Refused(404, `There is no note “${wanted}” that this access token may read`)
    const path = found.includes(wanted) ? wanted : found[0]!
    if (found.length > 1 && path !== wanted) throw new Refused(409, `There are several notes with this name:\n${found.join('\n')}`)
    return { name: path, text: (await dav.read(entries.find(e => nameOf(e) === path)!.path)).content }
  }

  /**
   * The texts of all these notes, kept for a while so that the next search is quick. Which notes there are is asked each time,
   * so nothing is found that the token may not read or that is gone. `change` is what happens to a text before it is kept.
   */
  #kept = new Map<string, { texts: Map<string, { etag: string; text: string }>; timer: NodeJS.Timeout }>()
  async texts(token: AccessToken, within: (name: string) => boolean, change: (text: string) => string, kind: string): Promise<{ name: string; modified?: number; text: string }[]> {
    const [dav, all, vault] = await this.#readable(token)
    const entries = all.filter(e => e.size <= MAX_SEARCHED && within(nameOf(e)))
    const key = [token.userId, kind, vault].join(' ')
    const texts = this.#kept.get(key)?.texts ?? new Map<string, { etag: string; text: string }>()
    clearTimeout(this.#kept.get(key)?.timer)
    this.#kept.set(key, { texts, timer: setTimeout(() => this.#kept.delete(key), KEEP).unref() })
    for (const r of await readMany(dav, entries.filter(e => !e.etag || texts.get(e.path)?.etag !== e.etag).map(e => e.path))) {
      if ('content' in r) texts.set(r.path, { etag: r.etag, text: change(r.content) })
      else texts.delete(r.path)
    }
    if (!token.folder) {
      const present = new Set(all.map(e => e.path))
      for (const path of texts.keys()) if (!present.has(path)) texts.delete(path)
    }
    const found = entries.flatMap(e => { const t = texts.get(e.path); return t ? [{ name: nameOf(e), modified: e.modified, text: t.text }] : [] })
    // Only what is kept for the next time is limited. This search gets everything.
    let kept = 0
    for (const [path, t] of texts) if ((kept += t.text.length) > MAX_KEPT_BYTES) texts.delete(path)
    return found
  }
  close() { for (const k of this.#kept.values()) clearTimeout(k.timer); this.#kept.clear() }
}
const KEEP = 15 * 60_000
const MAX_SEARCHED = 1024 * 1024
const MAX_KEPT_BYTES = 32 * 1024 * 1024
const nameOf = (e: Entry) => e.path.slice(0, -3)

/** For curl: everything is plain text. */
export function accessRoutes(app: FastifyInstance, access: Access) {
  app.removeAllContentTypeParsers()
  app.addContentTypeParser('*', { parseAs: 'string' }, (_req, body, done) => done(null, body))
  app.setErrorHandler((e: Error & { statusCode?: number }, req, reply) => {
    const { status, message } = problem(e)
    if (status === 500) req.log.error(e)
    return reply.code(status).type('text/plain; charset=utf-8').send(message + '\n')
  })
  app.addHook('onRequest', async (_req, reply) => { reply.type('text/plain; charset=utf-8').header('Cache-Control', 'no-store') })
  const limit = { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }

  /** What the token is good for. */
  app.get('/', limit, async req => about(access.token(req)))
  app.post<{ Body: string; Querystring: { as?: string; title?: string; due?: string } }>('/add', { ...limit, bodyLimit: 64 * 1024 }, async req => {
    await access.add(access.token(req), { ...req.query, text: typeof req.body === 'string' ? req.body : '' })
    return 'Added\n'
  })
  app.get<{ Querystring: { q?: string } }>('/notes', limit, async req => {
    const words = lower(String(req.query.q ?? '')).split(/\s+/).filter(Boolean)
    return (await access.list(access.token(req))).filter(n => words.every(w => lower(n.name).includes(w))).map(n => n.name + '\n').join('')
  })
  app.get<{ Querystring: { name?: string } }>('/note', limit, async req => {
    const token = access.token(req)
    const { text } = await access.read(token, String(req.query.name ?? ''))
    return access.hides(token) ? redact(text) : text
  })
}
/** What went wrong, for the one who uses the token. */
export function problem(e: Error & { statusCode?: number }): { status: number; message: string } {
  const status = e instanceof PathError ? 400 : e instanceof DavError ? 502 : e.statusCode && e.statusCode < 500 ? e.statusCode : 500
  return { status, message: status === 500 ? 'Something went wrong on the server' : e.message }
}
export const about = (k: AccessToken) => [
  `Access token “${k.name}”, valid ${k.expires ? 'until ' + new Date(k.expires).toISOString().slice(0, 10) : 'until it is removed'}`,
  ...(k.add ? [`May add to ${k.note ? `“${k.note.replace(/\.md$/i, '')}”` : 'the daily note'}`] : []),
  ...(k.read ? [`May read ${k.folder ? `the notes in “${k.folder}”` : 'all notes'}, and what is written in pictures and documents there`] : []),
].join('\n') + '\n'
