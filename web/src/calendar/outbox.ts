/** Changes to events. They are sent at once, or kept on this device until there is a connection. It knows events only as files, so that it stays small. */
import { useSyncExternalStore } from 'react'
import { api, ApiError, type EventFile } from '../api.ts'
import { t } from '../i18n.ts'

export interface Change {
  calendar: string
  id: string
  /** The version this was made from. Null for a new event, empty if it is not known. */
  etag: string | null
  /** The event as it was in that version. */
  was?: string
  /** Null to delete the event. */
  ics: string | null
  /** The first part of a series that was cut in two. The second part has its key here. */
  after?: string
  /** When it arrived. It is still shown until the calendar is loaded again. */
  sent?: number
  /** What is in the calendar instead, if somebody changed the event in the meantime. Null if it was deleted. */
  other?: { etag: string; ics: string } | null
  /** Versions that were sent without an answer. Any of them may be in the calendar, and then nobody else has changed the event. */
  tried?: string[]
  /** Why the calendar does not take it. */
  error?: string
}
type Ref = Pick<EventFile, 'calendar' | 'id'>
export const keyOf = (e: Ref) => `${e.calendar}/${e.id}`

/** An event was added, changed or removed somewhere in the app. */
export const CHANGED = 'topaz-events'
export const eventsChanged = () => { window.dispatchEvent(new Event(CHANGED)) }

const lines = (ics: string) => ics.replace(/\r?\n[ \t]/g, '').split(/\r?\n/).map(l => l.trimEnd()).filter(Boolean)
const sameText = (a: string, b: string) => lines(a).join('\n') === lines(b).join('\n')
const MARKS = /^(?:UID|RECURRENCE-ID|SEQUENCE|LAST-MODIFIED|DTSTART|DTEND|SUMMARY)\b/i
/** Whether a change has arrived already, only that the answer got lost. Servers add things of their own, but keep these lines. */
export const isSame = (a: string, b: string) => { const [x, y] = [a, b].map(s => lines(s).filter(l => MARKS.test(l)).sort().join('\n')); return x === y }

const OWN_LINES = /^(?:DTSTAMP|CREATED|LAST-MODIFIED|SEQUENCE|PRODID|VERSION|CALSCALE|METHOD|X-)/i
const content = (ics: string) => lines(ics.replace(/BEGIN:VTIMEZONE[^]*?END:VTIMEZONE/g, '')).filter(l => !OWN_LINES.test(l)).sort().join('\n')
/** Whether this is one of the versions from here, apart from what servers add. A change by somebody else must not be taken for it. */
const isOurs = (c: Change, ics: string) => !!c.tried?.some(x => content(x) === content(ics))
/** Whether it may have arrived although there was no answer. */
const noAnswer = (e: unknown) => e instanceof ApiError && (e.status === 0 || e.status >= 500)

/** Whether it needs the user. Everything else only waits for a connection. */
export const isStuck = (c: Change) => !c.sent && (c.other !== undefined || !!c.error)
const isChange = (v: unknown): v is Change => {
  const c = v as Change | null
  return !!c && typeof c === 'object' && typeof c.calendar === 'string' && typeof c.id === 'string' && (c.etag === null || typeof c.etag === 'string') && (c.ics === null || typeof c.ics === 'string')
}

export const KEY = 'topaz-outbox:'
export class Outbox {
  #key = ''
  #list: Change[] = []
  #listeners = new Set<() => void>()
  #run: Promise<void> | null = null
  /** Why the last try to send failed, if it was not the connection. */
  problem = ''

  open(dbName: string) {
    if (this.#key === KEY + dbName) return
    this.#key = KEY + dbName
    this.#list = this.#read()
  }
  /** At logout. Otherwise the changes that were just deleted would be there again after the next login. */
  close() { this.#key = ''; this.#list = []; this.problem = ''; this.#tell() }
  #read(): Change[] { if (!this.#key) return []; try { const v: unknown = JSON.parse(localStorage.getItem(this.#key) ?? '[]'); return Array.isArray(v) ? v.filter(isChange) : [] } catch { return [] } }
  /** Another window may have changed the list as well, so each step begins with what is stored. */
  #update(change: (list: Change[]) => Change[]) {
    if (!this.#key) return
    const next = change(this.#read())
    try { if (next.length) localStorage.setItem(this.#key, JSON.stringify(next)); else localStorage.removeItem(this.#key) } catch { throw new Error(t`There is no space left on this device to keep the change.`) }
    this.#list = next
    this.#tell()
  }
  #tell() { for (const l of this.#listeners) l() }
  subscribe = (l: () => void) => {
    const other = (e: StorageEvent) => { if (e.key === this.#key || e.key === null) { this.#list = this.#read(); l() } }
    this.#listeners.add(l)
    window.addEventListener('storage', other)
    return () => { this.#listeners.delete(l); window.removeEventListener('storage', other) }
  }
  get = () => this.#list
  /** How many are not in the calendar yet. */
  get waiting() { return this.#list.filter(c => !c.sent).length }
  get stuck() { return this.#list.filter(isStuck) }
  /** For the end of a message, when something waits for the connection. */
  get later() { return this.#list.some(c => !c.sent && !isStuck(c)) ? ' ' + t`It goes to the calendar once there is a connection.` : '' }

  /** The events as they will be. */
  over(events: EventFile[]): EventFile[] {
    if (!this.#list.length) return events
    const mine = new Set(this.#list.map(keyOf))
    return [...events.filter(e => !mine.has(keyOf(e))), ...this.#list.flatMap(c => (c.ics === null ? [] : [{ calendar: c.calendar, id: c.id, etag: c.etag ?? '', ics: c.ics, ...(!c.sent && { waiting: true }) }]))]
  }
  /** An event as it is now, also one that is only here. */
  async find(calendar: string, id: string): Promise<EventFile | null> {
    const c = this.#list.find(x => x.calendar === calendar && x.id === id)
    if (c) return this.over([]).find(e => keyOf(e) === keyOf(c)) ?? null
    const { event } = await api.event(calendar, id)
    return event && { calendar, id, ...event }
  }
  /** The calendar was asked at this time, so what arrived before is in it. */
  arrived(since: number) { if (this.#list.some(c => c.sent && c.sent < since)) this.#update(l => l.filter(c => !c.sent || c.sent >= since)) }

  // ---- What the user does ----
  add(calendar: string, id: string, ics: string) { return this.#put({ calendar, id, etag: null, ics }) }
  change(file: EventFile, ics: string) { return this.#put({ calendar: file.calendar, id: file.id, etag: file.etag, was: file.ics, ics }) }
  remove(file: EventFile) { return this.#put({ calendar: file.calendar, id: file.id, etag: file.etag, was: file.ics, ics: null }) }
  /** Shortens a series and begins another one, both or nothing. */
  async split(file: EventFile, old: string, next: { id: string; ics: string }) {
    const { calendar, id, etag } = file
    let failed = false
    if (!this.#list.some(c => keyOf(c) === keyOf(file)) && etag && navigator.onLine !== false) {
      try {
        await api.splitEvent({ calendar, id, etag, ics: old }, next)
        this.#shown({ calendar, id, etag: '', was: file.ics, ics: old }, { calendar, id: next.id, etag: '', ics: next.ics })
        return
      } catch (e) { if (!(e instanceof ApiError && e.status === 0)) throw e }
      failed = true
    }
    const sent = (ics: string) => (failed ? { tried: [ics] } : {})
    this.#keep({ calendar, id, etag, was: file.ics, ics: old, ...sent(old) }, { calendar, id: next.id, etag: null, ics: next.ics, after: keyOf(file), ...sent(next.ics) })
    if (!failed) await this.flush()
  }

  /** These have arrived. They stay on the screen until the calendar is loaded again, also if that fails at first. */
  #shown(...changes: Change[]) {
    const keys = new Set(changes.map(keyOf))
    const others = (l: Change[]) => l.filter(x => !keys.has(keyOf(x)))
    try { this.#update(l => [...others(l), ...changes.map(c => ({ ...c, sent: Date.now() }))]) } catch {
      // Without space for that nothing is lost, because the calendar has them.
      if (this.#list.some(x => keys.has(keyOf(x)))) this.#update(others)
    }
  }
  async #put(c: Change) {
    const there = this.#list.find(x => keyOf(x) === keyOf(c))
    let failed = false
    if ((!there || there.sent) && c.etag !== '' && navigator.onLine !== false) {
      try {
        const etag = await this.#send(c)
        this.#shown({ ...c, etag: etag ?? '' })
        return
      } catch (e) { if (!(e instanceof ApiError && e.status === 0)) throw e }
      failed = true
      if (c.ics !== null) c = { ...c, tried: [c.ics] }
    }
    this.#keep(c)
    // Without a connection a moment ago, the next try can wait.
    if (!failed) await this.flush()
  }
  async #send(c: Change): Promise<string | null> {
    const { calendar, id, etag, ics } = c
    if (ics !== null) return (await api.saveEvent({ calendar, id, etag, ics })).etag ?? null
    await api.removeEvent({ calendar, id, etag: etag ?? '', ics: '' })
    return null
  }
  /** Several changes of one event become one, from the version that is in the calendar to the newest. */
  #keep(...changes: Change[]) {
    this.#update(list => changes.reduce((all, c) => {
      const old = all.find(x => keyOf(x) === keyOf(c))
      const put = (next: Change) => all.map(x => (x === old ? next : x))
      if (!old) return [...all, c]
      if (old.sent) return put({ ...c, etag: old.etag ?? '', was: old.ics ?? c.was })
      // It never was in the calendar, or somebody else has deleted it already, so nobody has to hear of it.
      if (c.ics === null && (old.other === null || (old.etag === null && !old.tried))) return all.filter(x => x !== old)
      const { error: _, other: _other, ...rest } = old
      return put({ ...rest, ics: c.ics, ...(old.etag === null && c.ics === null && { etag: '', was: old.tried?.at(-1) }) })
    }, list))
  }

  // ---- Sending ----
  /** Sends what waits. Never fails: what does not arrive stays for the next time. */
  flush(): Promise<void> {
    if (!this.#list.some(c => !c.sent && !isStuck(c)) || navigator.onLine === false) return Promise.resolve()
    const key = this.#key
    const work = async () => {
      if (this.#key !== key) return
      this.#list = this.#read()
      this.#tell()
      try { await this.#all(); this.problem = '' } catch (e) {
        this.problem = e instanceof ApiError && e.status !== 0 ? e.message : ''
        this.#tell()
      }
    }
    // Two windows must not send the same change.
    return this.#run ??= (async () => { await (navigator.locks ? navigator.locks.request(key, work) : work()) })().catch(() => { /* the window is closing */ }).finally(() => { this.#run = null })
  }
  async #all() {
    const before = this.#list.filter(c => c.sent).length
    const tried = new Set<string>()
    /** Calendars whose server is in trouble. They must not hold up the others. */
    const down = new Set<string>()
    let problem: ApiError | null = null
    try {
      for (;;) {
        const waiting = this.#list.filter(c => !c.sent)
        const next = waiting.find(c => !isStuck(c) && !tried.has(keyOf(c)) && !down.has(c.calendar) && !waiting.some(x => keyOf(x) === c.after))
        if (!next) break
        tried.add(keyOf(next))
        try { if (await this.#one(next)) tried.delete(keyOf(next)) } catch (e) {
          // Without a connection or a login, the others would fare no better.
          if (!(e instanceof ApiError) || e.status === 0 || e.status === 401 || e.status === 429) throw e
          if (e.status >= 500) { down.add(next.calendar); problem ??= e }
          // The calendar cannot even be asked, for example because its account was removed here.
          else this.#set(next, { error: e.message })
        }
      }
      if (problem) throw problem
    } finally { if (this.#list.filter(c => c.sent).length !== before) eventsChanged() }
  }
  /** True if it should be tried once more, because it was changed while it was on its way. */
  async #one(c: Change): Promise<boolean> {
    const seconds = this.#list.filter(x => !x.sent && x.after === keyOf(c))
    let etag = c.etag
    // Before the second part of a series goes out, it must be clear that the first one can follow. And after a change with an unknown version, someone else may have been there.
    if (etag === '' || (seconds.length && etag !== null)) {
      const { event } = await api.event(c.calendar, c.id)
      if (!event || (event.etag !== etag && !isOurs(c, event.ics) && !sameText(event.ics, c.was ?? '') && !(etag === '' && isSame(event.ics, c.was ?? '')))) return this.#differs(c, event)
      etag = event.etag
    }
    for (const s of seconds) {
      if (isStuck(s)) return false
      await this.#one(s)
      if (this.#list.some(x => keyOf(x) === keyOf(s) && !x.sent)) return false
    }
    for (let again = true; ; again = false) {
      try { return this.#done(c, await this.#send({ ...c, etag })) } catch (e) {
        if (c.ics !== null && noAnswer(e)) this.#tried(c, c.ics)
        if (!(e instanceof ApiError) || e.status === 0 || e.status === 401 || e.status === 429 || e.status >= 500) throw e
        if (e.status !== 409 && e.status !== 404) { this.#set(c, { error: e.message }); return false }
        const { event } = await api.event(c.calendar, c.id)
        // It is what was sent before, or only the version is another one. That happens, for example when a server sorts its calendars anew.
        if (again && event && event.etag !== etag && ((isOurs(c, event.ics) && !(c.ics && content(c.ics) === content(event.ics))) || (c.was !== undefined && sameText(event.ics, c.was)))) { etag = event.etag; continue }
        if (!event && c.etag === null && c.ics !== null) { this.#set(c, { error: t`This calendar does not exist any more.` }); return false }
        return this.#differs(c, event)
      }
    }
  }
  #differs(c: Change, now: { etag: string; ics: string } | null): boolean {
    if (c.ics === null ? !now : !!now && (isSame(now.ics, c.ics) || content(now.ics) === content(c.ics))) return this.#done(c, now && now.etag)
    this.#set(c, { other: now && { etag: now.etag, ics: now.ics } })
    return false
  }
  #set(c: Change, more: Partial<Change>) { this.#update(l => l.map(x => (keyOf(x) === keyOf(c) && !x.sent ? { ...x, ...more } : x))) }
  #tried(c: Change, ics: string) { this.#update(l => l.map(x => (keyOf(x) === keyOf(c) && !x.sent && !x.tried?.includes(ics) ? { ...x, tried: [...x.tried ?? [], ics] } : x))) }
  #done(c: Change, etag: string | null): boolean {
    let changed = false
    this.#update(l => l.map(x => {
      if (keyOf(x) !== keyOf(c)) return x
      const { tried: _, ...rest } = x
      if (x.ics === c.ics) return { ...rest, etag: etag ?? '', sent: Date.now() }
      changed = true
      return { ...rest, etag: c.ics === null ? null : etag ?? '', was: c.ics ?? undefined }
    }))
    return changed
  }

  // ---- What the user decides ----
  /** Sends it although the event was changed elsewhere, or once more after an error. */
  async keepMine(c: Change) {
    this.#update(l => l.map(x => {
      if (keyOf(x) !== keyOf(c)) return x
      const { other, error: _, tried: _tried, ...rest } = x
      return other === undefined ? rest : { ...rest, etag: other && other.etag, was: other?.ics }
    }))
    await this.flush()
  }
  /** Leaves the calendar as it is. */
  drop(c: Change) {
    this.#update(l => {
      const gone = new Set([keyOf(c)])
      for (let n = 0; n < gone.size; n++) for (const x of l) if (!x.sent && x.after && gone.has(x.after)) gone.add(keyOf(x))
      return l.filter(x => !gone.has(keyOf(x)))
    })
    eventsChanged()
  }

  /** Tries again when the connection may be back. */
  start(): () => void {
    const now = () => { if (document.visibilityState === 'visible') void this.flush() }
    now()
    const timer = setInterval(now, 30_000)
    window.addEventListener('online', now)
    document.addEventListener('visibilitychange', now)
    return () => { clearInterval(timer); window.removeEventListener('online', now); document.removeEventListener('visibilitychange', now) }
  }
}
export const outbox = new Outbox()
export const useOutbox = () => useSyncExternalStore(outbox.subscribe, outbox.get)
