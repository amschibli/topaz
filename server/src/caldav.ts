/** Calendars over CalDAV: those of Nextcloud, which live next to the files, and those of other accounts. */
import { XMLParser } from 'fast-xml-parser'
import { cleanEtag, DavError, WebDav, type DavConfig } from './webdav.ts'

export interface Calendar { id: string; name: string; color: string; writable: boolean }
/** One file of a calendar. It holds an event with all its repetitions, as iCalendar text. */
export interface EventFile { calendar: string; id: string; etag: string; ics: string }

/** Address of the user's calendars, or null if the vault is not in Nextcloud. */
export function calendarHome(vaultUrl: string, username: string): string | null {
  const m = /^(.*\/remote\.php)\/(?:dav\/files\/([^/]+)|webdav)\//.exec(vaultUrl)
  return m && `${m[1]}/dav/calendars/${m[2] ?? encodeURIComponent(username)}/`
}
export class CalendarError extends Error {}
export function checkName(v: unknown): string {
  if (typeof v !== 'string' || !v || v.length > 300 || v === '.' || v === '..' || /[/\\\x00-\x1f]/.test(v)) throw new CalendarError('The calendar or event is invalid')
  return v
}
/** Only text that is one calendar object gets written. */
export function checkIcs(v: unknown): string {
  if (typeof v !== 'string' || v.length > 1_000_000 || !/^BEGIN:VCALENDAR\r?\n[^]*\nBEGIN:VEVENT\r?\n[^]*\nEND:VCALENDAR\s*$/.test(v)) throw new CalendarError('The event is invalid')
  return v
}

// Entities are decoded below, because the parser leaves out numeric ones like &#13;, which Nextcloud puts at the end of each line.
const xml = new XMLParser({ removeNSPrefix: true, ignoreAttributes: false, attributeNamePrefix: '@', parseTagValue: false, processEntities: false })
const NAMED: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })
const decode = (s: string) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex?: string, dec?: string, name?: string) => {
  const code = hex ? parseInt(hex, 16) : Number(dec)
  return name ? NAMED[name] ?? all : code <= 0x10ffff ? String.fromCodePoint(code) : all
})
const list = <T>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v])
const textOf = (v: any): string => decode(String((v && typeof v === 'object' ? v['#text'] : v) ?? ''))
const has = (v: any, key: string) => !!v && typeof v === 'object' && key in v
const nameIn = (href: unknown) => {
  const raw = textOf(href).replace(/\/$/, '').split('/').at(-1)!
  try { return decodeURIComponent(raw) } catch { return raw }
}
const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d+/g, '')

export class CalDav {
  #dav: WebDav
  #timeout: number | undefined
  constructor(cfg: DavConfig, timeout?: number) { this.#dav = new WebDav(cfg); this.#timeout = timeout }

  async #ask(method: string, path: string, body: string, depth = '1'): Promise<{ href: unknown; prop: any }[]> {
    const res = await this.#dav.request(method, path, {
      // Without this header Nextcloud leaves out calendars subscribed from other sites.
      timeout: this.#timeout, headers: { Depth: depth, 'Content-Type': 'application/xml; charset=utf-8', 'X-NC-CalDAV-Webcal-Caching': 'On' }, body,
    })
    let doc: any
    // An ordinary web page may not even be readable.
    try { doc = xml.parse(await res.text()) } catch { /* answered below */ }
    if (doc?.multistatus === undefined) throw new DavError(502, 'The server did not answer with calendars')
    return list<any>(doc.multistatus.response).map(r => ({
      href: r.href, prop: list<any>(r.propstat).find(s => String(s.status).includes(' 200'))?.prop ?? {},
    }))
  }

  /** What this address is, and where it says that the calendars are. */
  async look(): Promise<{ isCalendar: boolean; home: string | null; principal: string | null }> {
    const [r] = await this.#ask('PROPFIND', '', `<?xml version="1.0"?>
<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:resourcetype/><d:current-user-principal/><c:calendar-home-set/></d:prop></d:propfind>`, '0')
    const link = (v: any) => textOf(list<any>(v?.href)[0]).trim() || null
    return { isCalendar: has(r?.prop.resourcetype, 'calendar'), home: link(r?.prop['calendar-home-set']), principal: link(r?.prop['current-user-principal']) }
  }

  /** All calendars, or just `only`. With 'VTODO' those are lists of tasks. */
  async calendars(only = '', holds: 'VEVENT' | 'VTODO' = 'VEVENT'): Promise<Calendar[]> {
    const found = await this.#ask('PROPFIND', only && only + '/', `<?xml version="1.0"?>
<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/">
<d:prop><d:resourcetype/><d:displayname/><d:current-user-privilege-set/><c:supported-calendar-component-set/><a:calendar-color/><a:calendar-order/></d:prop></d:propfind>`, only ? '0' : '1')
    return found.flatMap(({ href, prop }) => {
      const kind = prop.resourcetype
      const parts = prop['supported-calendar-component-set']
      if (!has(kind, 'calendar') && !has(kind, 'subscribed')) return []
      if (parts && !list<any>(parts.comp).some(x => x?.['@name'] === holds)) return []
      const rights = prop['current-user-privilege-set']
      const id = nameIn(href)
      const color = textOf(prop['calendar-color'])
      return [{
        id, name: textOf(prop.displayname) || id, order: Number(textOf(prop['calendar-order'])) || 0,
        color: /^#[0-9a-f]{6}/i.test(color) ? color.slice(0, 7) : '#0082c9',
        // Calendars shared for reading still grant "write-properties", for changing their color.
        writable: !has(kind, 'subscribed') && (!rights || list<any>(rights.privilege).some(x => has(x, 'write') || has(x, 'all') || has(x, 'write-content'))),
      }]
    }).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name)).map(({ order: _, ...c }) => c)
  }

  /** Files with an event that happens between the two times. */
  async events(calendar: string, from: Date, to: Date): Promise<EventFile[]> {
    const found = await this.#ask('REPORT', calendar + '/', `<?xml version="1.0"?>
<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:getetag/><c:calendar-data/></d:prop>
<c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="${stamp(from)}" end="${stamp(to)}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`)
    return found.flatMap(({ href, prop }) => {
      const ics = textOf(prop['calendar-data']).trim()
      return ics ? [{ calendar, id: nameIn(href), etag: cleanEtag(textOf(prop.getetag)), ics }] : []
    })
  }
  /** Changes with anything in the calendar. Null if the server has no such thing. */
  async tag(calendar: string): Promise<string | null> {
    const [r] = await this.#ask('PROPFIND', calendar + '/', '<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:cs="http://calendarserver.org/ns/"><d:prop><cs:getctag/><d:sync-token/></d:prop></d:propfind>', '0')
    return textOf(r?.prop.getctag) || textOf(r?.prop['sync-token']) || null
  }
  /** The files of all open tasks, or of those with these names, also if they are done. */
  async todos(calendar: string, ids?: string[]): Promise<{ id: string; etag: string; ics: string }[]> {
    const prop = '<d:prop><d:getetag/><c:calendar-data/></d:prop>'
    const ns = 'xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"'
    const path = (id: string) => this.#dav.pathOf(`${calendar}/${id}`).replaceAll('&', '&amp;')
    const found = await this.#ask('REPORT', calendar + '/', ids
      ? `<?xml version="1.0"?>\n<c:calendar-multiget ${ns}>${prop}${ids.map(id => `<d:href>${path(id)}</d:href>`).join('')}</c:calendar-multiget>`
      : `<?xml version="1.0"?>\n<c:calendar-query ${ns}>${prop}<c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VTODO"><c:prop-filter name="COMPLETED"><c:is-not-defined/></c:prop-filter></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`)
    return found.flatMap(({ href, prop }) => {
      const ics = textOf(prop['calendar-data']).trim()
      return /^BEGIN:VTODO/im.test(ics) ? [{ id: nameIn(href), etag: cleanEtag(textOf(prop.getetag)), ics }] : []
    })
  }
  async makeTaskList(id: string, name: string) {
    await this.#dav.request('MKCALENDAR', id + '/', { headers: { 'Content-Type': 'application/xml; charset=utf-8' }, body: `<?xml version="1.0"?>
<c:mkcalendar xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/"><d:set><d:prop><d:displayname>${name.replace(/[&<>]/g, '')}</d:displayname><a:calendar-color>#0f766e</a:calendar-color>
<c:supported-calendar-component-set><c:comp name="VTODO"/></c:supported-calendar-component-set></d:prop></d:set></c:mkcalendar>` })
  }
  /** The version of an event now, or null if it is gone. */
  async version(calendar: string, id: string): Promise<string | null> {
    try {
      const [r] = await this.#ask('PROPFIND', `${calendar}/${id}`, '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:getetag/></d:prop></d:propfind>', '0')
      const etag = cleanEtag(textOf(r?.prop.getetag))
      if (!etag) throw new DavError(502, 'The server did not say which version the event has')
      return etag
    } catch (e) {
      if (e instanceof DavError && (e.status === 404 || e.status === 410)) return null
      throw e
    }
  }
  /** An event as it is now, or null if it is gone. */
  async read(calendar: string, id: string): Promise<{ etag: string; ics: string } | null> {
    try {
      const { content, etag } = await this.#dav.read(`${calendar}/${id}`)
      return { etag, ics: content.trim() }
    } catch (e) {
      if (e instanceof DavError && (e.status === 404 || e.status === 410)) return null
      throw e
    }
  }
  /** Writes only if the event still has `etag`, or only if it does not exist when `etag` is null. Answers with the new version, or null if the server does not say. */
  write(calendar: string, id: string, ics: string, etag: string | null): Promise<string | null> { return this.#dav.write(`${calendar}/${id}`, ics, etag, 'text/calendar; charset=utf-8') }
  /**
   * Shortens one event and adds another, both or nothing. The new one comes first, so that a failure in between never loses anything.
   */
  async split(calendar: string, old: { id: string; ics: string; etag: string }, next: { id: string; ics: string }) {
    const type = 'text/calendar; charset=utf-8'
    const path = `${calendar}/${next.id}`
    const made = await this.#dav.write(path, next.ics, null, type)
    try {
      await this.write(calendar, old.id, old.ics, old.etag)
    } catch (e) {
      // Without a clear no, it may have worked. Then twice is better than not at all.
      if (!(e instanceof DavError && e.status >= 400 && e.status < 500)) throw e
      let etag = made ?? ''
      if (!etag) {
        const res = await this.#dav.stream(path)
        etag = cleanEtag(res.headers.get('etag') ?? '')
        await res.body?.cancel()
      }
      await this.#dav.remove(path, etag)
      throw e
    }
  }
  async remove(calendar: string, id: string, etag: string) { await this.#dav.remove(`${calendar}/${id}`, etag) }
}
