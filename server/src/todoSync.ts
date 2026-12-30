/**
 * Tasks of notes in a task list of Nextcloud. The browser compares both, because it has the notes. The server keeps what was the same on
 * both sides the last time, so that every device knows it, and only lets one of them change something at a time.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { CalendarError, checkName, type CalDav } from './caldav.ts'
import type { Store } from './store.ts'
import { changeTodo, newTodo, readTodo, type Todo, type TodoChange } from './vtodo.ts'
import { DavError } from './webdav.ts'

/** What was the same in the note and in the list. `claimed`: a device is just putting it into a note. `off`: deleted in the list, so it is left alone. */
export interface Link { uid: string; id: string; path: string; line: number; text: string; title: string; due: string | null; priority: number; done: boolean; claimed?: number; off?: boolean; since?: string }
/** `vault`: whose notes these are. In another vault, all of them would look deleted. */
interface Saved { vault?: string; list: string; name: string; version: number; links: Link[] }
export interface ListedTodo extends Todo { id: string; etag: string }

const MAX_LINKS = 5000
const MAX_WRITES = 100
const bad = () => new CalendarError('The tasks are invalid')
const text = (v: unknown, max: number): string => { if (typeof v !== 'string' || v.length > max) throw bad(); return v }
const day = (v: unknown): string | null => { if (v === null || v === undefined) return null; if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(v) || Number.isNaN(Date.parse(v))) throw bad(); return v }
const level = (v: unknown): number => { if (!Number.isInteger(v) || Number(v) < 0 || Number(v) > 5) throw bad(); return Number(v) }
type Raw = Record<string, unknown>
function linkOf(v: unknown): Link {
  const l = (v ?? {}) as Raw
  return {
    uid: text(l.uid, 300), id: checkName(l.id), path: text(l.path, 2000), line: Number(l.line) || 0, text: text(l.text, 5000), title: text(l.title, 5000), due: day(l.due), priority: level(l.priority), done: l.done === true,
    ...(typeof l.claimed === 'number' && { claimed: l.claimed }), ...(l.off === true && { off: true }), ...(typeof l.since === 'string' && { since: day(l.since)! }),
  }
}
function changesOf(w: Raw): TodoChange {
  return { ...(w.title !== undefined && { title: text(w.title, 5000) }), ...(w.due !== undefined && { due: day(w.due) }), ...(w.priority !== undefined && { priority: level(w.priority) }), ...(typeof w.done === 'boolean' && { done: w.done }) }
}
function zone(v: unknown): string {
  try { return new Intl.DateTimeFormat('en', { timeZone: String(v || 'UTC') }).resolvedOptions().timeZone } catch { return 'UTC' }
}

export function todoRoutes(app: FastifyInstance, { store, userOf, calendars }: { store: Store; userOf: (req: FastifyRequest) => number; calendars: (user: number) => CalDav | null }) {
  const any = (user: number) => store.connections<Saved>(user, 'todos')[0] ?? null
  const vaultOf = (user: number) => store.getVault(user)?.baseUrl
  const saved = (user: number) => { const s = any(user); return s && s.vault === vaultOf(user) ? s : null }
  // From before the vault was written down. At the start it is still the one they belong to.
  for (const user of store.vaultUsers()) {
    const s = any(user)
    if (s && s.vault === undefined) { const { id, ...rest } = s; store.saveConnection(user, 'todos', { ...rest, vault: vaultOf(user) }, id) }
  }
  const dav = (user: number) => { const d = calendars(user); if (!d) throw new CalendarError('Tasks need a vault in Nextcloud'); return d }
  /** One after the other for each user. */
  const queue = new Map<number, Promise<unknown>>()
  const inTurn = <T>(user: number, fn: () => Promise<T>): Promise<T> => {
    const mine = (queue.get(user) ?? Promise.resolve()).catch(() => {}).then(fn)
    queue.set(user, mine)
    void mine.catch(() => {}).finally(() => { if (queue.get(user) === mine) queue.delete(user) })
    return mine
  }
  /** What is in the list, asked again only when its tag says that something changed. */
  const seen = new Map<number, { list: string; tag: string; files: Map<string, { etag: string; ics: string }>; asked: Set<string> }>()
  async function look(user: number, d: CalDav, s: Saved, tz: string): Promise<{ todos: ListedTodo[]; gone: string[] }> {
    const tag = await d.tag(s.list).catch(e => { throw e instanceof DavError && e.status === 404 ? new CalendarError('This task list no longer exists') : e })
    let c = seen.get(user)
    if (!c || !tag || c.list !== s.list || c.tag !== tag) {
      c = { list: s.list, tag: tag ?? '', files: new Map(), asked: new Set() }
      for (const f of await d.todos(s.list)) c.files.set(f.id, f)
      seen.set(user, c)
    }
    // Those that were open the last time, but are not in the list of open ones. They are done or gone.
    const missing = s.links.filter(l => !l.done && !l.off && !c.files.has(l.id) && !c.asked.has(l.id)).map(l => l.id)
    for (let i = 0; i < missing.length; i += 100) for (const f of await d.todos(s.list, missing.slice(i, i + 100))) c.files.set(f.id, f)
    for (const id of missing) c.asked.add(id)
    const todos = [...c.files].flatMap(([id, f]) => { const t = readTodo(f.ics, tz); return t ? [{ ...t, id, etag: f.etag }] : [] })
    return { todos, gone: s.links.filter(l => !l.done && !l.off && !c.files.has(l.id)).map(l => l.uid) }
  }

  app.get('/api/todos/lists', async req => {
    const d = calendars(userOf(req))
    const s = saved(userOf(req))
    return { on: s && { list: s.list, name: s.name }, ...(!s && any(userOf(req)) && { elsewhere: true }), lists: d ? (await d.calendars('', 'VTODO')).filter(l => l.writable).map(({ id, name }) => ({ id, name })) : null }
  })
  /** How many open tasks a list has, before the user chooses it. */
  app.get<{ Querystring: { list?: string } }>('/api/todos/count', async req => ({ open: (await dav(userOf(req)).todos(checkName(req.query.list))).filter(f => { const t = readTodo(f.ics); return t && t.title && !t.repeats && !t.done }).length }))
  app.post<{ Body: Raw | null }>('/api/todos/on', async req => {
    const user = userOf(req)
    const d = dav(user)
    return inTurn(user, async () => {
      let list = req.body?.list
      const lists = (await d.calendars('', 'VTODO')).filter(l => l.writable)
      if (!list) {
        // After turning it off and on again it is the same list.
        const old = lists.find(l => l.id === 'topaz')
        list = 'topaz'
        if (!old) await d.makeTaskList('topaz', 'Topaz')
      }
      const name = list === 'topaz' && !lists.some(l => l.id === 'topaz') ? 'Topaz' : lists.find(l => l.id === list)?.name
      if (!name) throw new CalendarError('This task list no longer exists')
      const before = any(user)
      store.saveConnection(user, 'todos', { vault: vaultOf(user), list, name, version: (before?.version ?? 0) + 1, links: [] }, before?.id)
      seen.delete(user)
      return { list, name }
    })
  })
  app.delete('/api/todos', async req => {
    const user = userOf(req)
    return inTurn(user, async () => {
      const s = saved(user)
      if (s) store.removeConnection(user, 'todos', s.id)
      seen.delete(user)
      return { ok: true }
    })
  })
  app.get<{ Querystring: { tz?: string } }>('/api/todos', async req => {
    const user = userOf(req)
    const s = saved(user)
    if (!s) return { on: false }
    return inTurn(user, async () => {
      const now = saved(user)
      if (!now) return { on: false }
      return { on: true, version: now.version, links: now.links, ...await look(user, dav(user), now, zone(req.query.tz)) }
    })
  })
  app.post<{ Body: Raw | null }>('/api/todos', { bodyLimit: 8 * 1024 * 1024 }, async (req, reply) => {
    const user = userOf(req)
    const { version, links, writes, tz } = req.body ?? {}
    if (!Array.isArray(links) || links.length > MAX_LINKS || !Array.isArray(writes) || writes.length > MAX_WRITES) throw bad()
    const wanted = links.map(linkOf)
    // Everything is checked before the first one is written.
    const jobs = writes.map(w => {
      const x = (w ?? {}) as Raw
      const uid = text(x.uid, 300)
      if (/[\r\n\x00-\x1f]/.test(uid)) throw bad()
      if (x.kind === 'create') return { uid, kind: 'create' as const, id: checkName(x.id), title: text(x.title, 5000), due: day(x.due), priority: level(x.priority), note: text(x.note ?? '', 2000) }
      if (x.kind === 'change') return { uid, kind: 'change' as const, id: checkName(x.id), etag: text(x.etag ?? '', 300), change: changesOf(x) }
      if (x.kind === 'remove') return { uid, kind: 'remove' as const, id: checkName(x.id), etag: text(x.etag, 300) }
      throw bad()
    })
    const d = dav(user)
    return inTurn(user, async () => {
      const s = saved(user)
      // Another device was faster. This one has to look again.
      if (!s || s.version !== version) return reply.code(409).send({ error: 'The tasks were changed in the meantime' })
      const failed = new Set<string>()
      const lost = new Set<string>()
      let problem = ''
      for (const w of jobs) {
        try {
          if (w.kind === 'create') await d.write(s.list, w.id, newTodo(w.uid, w), null)
          else if (w.kind === 'remove') await d.remove(s.list, w.id, w.etag)
          else {
            const now = await d.read(s.list, w.id)
            // Cleaned up after it was done. If it is open again, it becomes a new one.
            if (!now && s.links.some(l => l.uid === w.uid && l.done)) { failed.add(w.uid); lost.add(w.uid); continue }
            const next = now && (!w.etag || now.etag === w.etag) ? changeTodo(now.ics, w.change, zone(tz)) : null
            if (!next) { failed.add(w.uid); continue }
            await d.write(s.list, w.id, next, now!.etag)
          }
        } catch (e) {
          failed.add(w.uid)
          // The list has a newer version of this one. The next look finds it.
          if (e instanceof DavError && [404, 409, 410, 412].includes(e.status)) continue
          problem = e instanceof Error ? e.message : String(e)
          // Without a connection the rest would fail too. What was written so far has to be kept.
          for (const rest of jobs.slice(jobs.indexOf(w) + 1)) failed.add(rest.uid)
          break
        }
      }
      const old = new Map(s.links.map(l => [l.uid, l]))
      const next = wanted.flatMap(l => (lost.has(l.uid) ? [] : failed.has(l.uid) ? (old.has(l.uid) ? [old.get(l.uid)!] : []) : [l]))
      const have = new Set(wanted.map(l => l.uid))
      // One that could not be removed is still linked.
      for (const uid of failed) if (!have.has(uid) && old.has(uid)) next.push(old.get(uid)!)
      store.saveConnection(user, 'todos', { vault: s.vault, list: s.list, name: s.name, version: s.version + 1, links: next }, s.id)
      if (jobs.length) seen.delete(user)
      return { version: s.version + 1, failed: [...failed], ...(problem && { problem }) }
    })
  })
}
