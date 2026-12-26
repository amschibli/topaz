/** Calendars of other accounts, such as a school or work. Any server with CalDAV works. */
import { CalDav, CalendarError, type Calendar, type EventFile } from './caldav.ts'
import { DavError, type DavConfig } from './webdav.ts'

export interface CalendarAccount extends DavConfig {
  id: number
  name: string
  /** If the user gave the address of one calendar, only this one is shown. */
  only: string
  readOnly: boolean
}
/** A server that does not answer must not hold up the other calendars for long. */
const TIMEOUT = 8000
const open = (a: DavConfig) => new CalDav(a, TIMEOUT)

/** What the user typed, with https:// if they left it out. */
export function serverUrl(typed: string): URL {
  let u: URL
  try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : 'https://' + typed) } catch { throw new CalendarError('The address is not a valid URL') }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || !u.hostname) throw new CalendarError('The address must be a plain http(s) URL')
  u.hash = u.search = ''
  return u
}
/** Where a link of the server leads. The password never goes to another server than the one the user typed. */
function follow(link: string, from: URL): URL {
  const to = new URL(link, from)
  // Servers behind a proxy often write http:// although they are reached over https://.
  if (to.hostname === from.hostname && to.protocol !== from.protocol) return new URL(to.pathname, from)
  if (to.origin !== from.origin) throw new CalendarError(`The calendars are on another server. Enter this address instead: ${to.origin}${to.pathname}`)
  to.hash = to.search = ''
  return to
}
const folder = (u: URL) => u.href.replace(/\/*$/, '/')

/** Finds the calendars, starting from the address of the server, of the account or of one calendar. */
export async function findCalendars(typed: string, username: string, password: string): Promise<{ baseUrl: string; only: string; calendars: Calendar[] }> {
  const start = serverUrl(typed)
  const login = { username, password }
  const at = (path: string) => new URL(path, start)
  const name = encodeURIComponent(username)
  // The standard address first, then those of common servers.
  const places = [...(start.pathname === '/' ? [] : [start]), at('/.well-known/caldav'), at('/'), at('/remote.php/dav/'), at('/caldav/'), at(`/SOGo/dav/${name}/`), at('/dav/'), at(`/dav/${name}/`)]
  const seen = new Set<string>()
  for (let i = 0; i < places.length && seen.size < 15; i++) {
    const place = places[i]!
    if (seen.has(place.href)) continue
    seen.add(place.href)
    try {
      const info = await open({ ...login, baseUrl: place.href }).look()
      if (info.isCalendar) {
        const parts = /^(.*\/)([^/]+)\/*$/.exec(place.href)!
        const only = decodeURIComponent(parts[2]!)
        return { baseUrl: parts[1]!, only, calendars: await open({ ...login, baseUrl: parts[1]! }).calendars(only) }
      }
      // The home of the calendars is tried next, or the account that knows it.
      const next = info.home ?? info.principal
      if (next) {
        const url = follow(next, place)
        if (!seen.has(url.href)) { places.splice(i + 1, 0, url); continue }
      }
      const baseUrl = folder(place)
      const calendars = await open({ ...login, baseUrl }).calendars()
      if (calendars.length) return { baseUrl, only: '', calendars }
    } catch (e) {
      if (!(e instanceof DavError)) throw e
      // More tries with a wrong password could lock the account.
      if (e.status === 401) throw new CalendarError('The calendar server refused the username or password. With two-step login you need an app password')
      if (e.location) { places.splice(i + 1, 0, follow(e.location, place)); continue }
      if (e.status === 0) throw new CalendarError('Could not reach the calendar server')
    }
  }
  throw new CalendarError('No calendars were found at this address. Look for a CalDAV address in the help of the server')
}

/** Calendars of an account have ids like "3/exams". No calendar name can contain a slash, so they never mix with the others. */
export function splitId(id: unknown): { account: number | null; calendar: unknown } {
  const m = typeof id === 'string' && /^(\d{1,15})\/(.*)$/s.exec(id)
  return m ? { account: Number(m[1]), calendar: m[2] } : { account: null, calendar: id }
}

export interface Loaded { calendars: (Calendar & { account?: string })[]; events: EventFile[]; failed: string[] }
export async function loadCalendars(dav: CalDav, from: Date, to: Date, only = ''): Promise<Loaded> {
  const calendars = await dav.calendars(only)
  // One broken calendar must not hide the others.
  const results = await Promise.allSettled(calendars.map(c => dav.events(c.id, from, to)))
  return {
    calendars, events: results.flatMap(r => (r.status === 'fulfilled' ? r.value : [])),
    failed: calendars.filter((_, i) => results[i]!.status === 'rejected').map(c => c.name),
  }
}
export async function loadAccount(a: CalendarAccount, from: Date, to: Date): Promise<Loaded> {
  try {
    const r = await loadCalendars(open(a), from, to, a.only)
    return {
      calendars: r.calendars.map(c => ({ ...c, id: `${a.id}/${c.id}`, account: a.name, writable: c.writable && !a.readOnly })),
      events: r.events.map(e => ({ ...e, calendar: `${a.id}/${e.calendar}` })),
      failed: r.failed.map(n => `${n} (${a.name})`),
    }
  } catch { return { calendars: [], events: [], failed: [a.name] } }
}
