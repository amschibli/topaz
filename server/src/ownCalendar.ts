/**
 * Events of one's own, without any account. They are in one ordinary iCalendar file next to the notes, so every copy of the notes has them,
 * too, and other programs can read them.
 */
import { CalendarError, checkIcs, type EventFile } from './caldav.ts'
import type { Loaded } from './calendarAccounts.ts'
import { happens, readFeed } from './calendarLinks.ts'
import { DavError, PreconditionFailed, type WebDav } from './webdav.ts'

/** No name of a calendar in Nextcloud and no number of an account looks like this. */
export const OWN = 'own/events'
export const OWN_FILE = 'Topaz-Calendar.ics'
/** The web app shows it in the language of the user. */
const NAME = 'My calendar'
const EMPTY = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Topaz//EN\r\nEND:VCALENDAR\r\n'

interface Part { kind: string; text: string }
/** The parts of a calendar, exactly as they are written. `head` and `tail` are what comes before and after them. */
function take(text: string): { head: string; parts: Part[]; tail: string } {
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) ?? []
  let [head, tail, depth, current] = ['', '', 0, '']
  const parts: Part[] = []
  for (const line of lines) {
    const [, mark, name] = /^(BEGIN|END):\s*([\w-]+)\s*$/i.exec(line) ?? []
    if (mark?.toUpperCase() === 'BEGIN') depth++
    if (depth >= 2) current += line
    else if (mark?.toUpperCase() === 'END' || tail) tail += line
    else head += line
    if (mark?.toUpperCase() !== 'END') continue
    if (depth === 2) { parts.push({ kind: name!.toUpperCase(), text: current }); current = '' }
    depth--
  }
  // Something is not closed or closed twice. Writing it again could lose what is in there.
  if (depth !== 0 || !/^END:VCALENDAR\s*$/i.test(tail)) throw new CalendarError(BROKEN)
  return { head, parts, tail }
}
const BROKEN = 'The file Topaz-Calendar.ics next to your notes cannot be read as a calendar. Nothing was changed'

/** All events in the file, one by one. */
function eventsIn(text: string) {
  try { return readFeed(text).files.map(({ uid, id, ...f }) => ({ ...f, id: /^[\w.@-]{1,200}$/.test(uid) && !/^\.+$/.test(uid) ? `${uid}.ics` : id })) } catch { throw new CalendarError(BROKEN) }
}
const idOf = (part: Part) => eventsIn(`BEGIN:VCALENDAR\r\n${part.text.trimEnd()}\r\nEND:VCALENDAR\r\n`)[0]?.id
const zoneOf = (part: Part) => /^TZID(?:;[^:\r\n]*)?:(.*)$/im.exec(part.text)?.[1]?.trim()

/** Puts an event in the place of the one with this id. Without `ics`, that one goes. Everything else stays as it is written. */
function put(text: string, id: string, ics: string | null): string {
  const old = take(text)
  const kept = old.parts.filter(p => p.kind !== 'VEVENT' || idOf(p) !== id)
  if (ics !== null) {
    const next = take(ics)
    const events = next.parts.filter(p => p.kind === 'VEVENT')
    if (!events.length || events.some(p => idOf(p) !== id)) throw new CalendarError('The event is invalid')
    const zones = new Set(kept.filter(p => p.kind === 'VTIMEZONE').map(zoneOf))
    kept.unshift(...next.parts.filter(p => p.kind === 'VTIMEZONE' && !zones.has(zoneOf(p))))
    kept.push(...events)
  }
  return old.head + kept.map(p => p.text.trimEnd() + '\r\n').join('') + old.tail
}

/** Works like a calendar on a server, for the routes. The name of the calendar is always the same, so it does not matter here. */
export class OwnCalendar {
  #dav: WebDav
  constructor(dav: WebDav) { this.#dav = dav }

  async #file(): Promise<{ text: string; etag: string | null }> {
    try {
      const { content, etag } = await this.#dav.read(OWN_FILE)
      return { text: content.trim() ? content.replace(/^\uFEFF/, '') : EMPTY, etag }
    } catch (e) {
      if (e instanceof DavError && e.status === 404) return { text: EMPTY, etag: null }
      throw e
    }
  }
  /** Changes the file. If another device was faster, it is read again, because that was mostly about another event. */
  async #change(run: (text: string) => string): Promise<string> {
    for (let i = 0; ; i++) {
      const { text, etag } = await this.#file()
      const next = run(text)
      try { await this.#dav.write(OWN_FILE, next, etag, 'text/calendar; charset=utf-8'); return next } catch (e) {
        if (!(e instanceof PreconditionFailed) || i >= 4) throw e
      }
    }
  }
  /** Only goes on if the event is still the one that the user saw. Null if there must be none yet. */
  #expect(text: string, id: string, etag: string | null) {
    const now = eventsIn(text).find(f => f.id === id)
    if (etag !== null && !now) throw new DavError(404, 'Not found on the server')
    if ((now?.etag ?? null) !== etag) throw new PreconditionFailed()
  }

  async load(from: Date, to: Date): Promise<Loaded> {
    const files = eventsIn((await this.#file()).text)
    const events: EventFile[] = files.filter(f => happens(f, from, to)).map(({ id, etag, ics }) => ({ calendar: OWN, id, etag, ics }))
    return { calendars: [{ id: OWN, name: NAME, color: '#0f766e', writable: true }], events, failed: [] }
  }
  async read(_: string, id: string): Promise<{ etag: string; ics: string } | null> {
    const f = eventsIn((await this.#file()).text).find(f => f.id === id)
    return f ? { etag: f.etag, ics: f.ics.trim() } : null
  }
  async version(calendar: string, id: string): Promise<string | null> { return (await this.read(calendar, id))?.etag ?? null }
  async write(_: string, id: string, ics: string, etag: string | null): Promise<string | null> {
    const text = await this.#change(text => { this.#expect(text, id, etag); return put(text, id, checkIcs(ics)) })
    return eventsIn(text).find(f => f.id === id)?.etag ?? null
  }
  /** Both in one go, so nothing can happen in between. */
  async split(_: string, old: { id: string; ics: string; etag: string }, next: { id: string; ics: string }) {
    await this.#change(text => {
      this.#expect(text, old.id, old.etag)
      this.#expect(text, next.id, null)
      return put(put(text, old.id, old.ics), next.id, next.ics)
    })
  }
  async remove(_: string, id: string, etag: string) { await this.#change(text => { this.#expect(text, id, etag); return put(text, id, null) }) }
}
export const failedOwn = (): Loaded => ({ calendars: [], events: [], failed: [NAME] })
