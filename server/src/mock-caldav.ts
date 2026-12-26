/** The calendar side of the mock server, answering the way Nextcloud does. */
export interface MockCalendar { name: string; color: string; writable: boolean; /** Only for tasks. */ tasks?: boolean; /** How often something in it changed. */ changes?: number; events: Map<string, { ics: string; etag: string }> }
type Reply = (status: number, body?: string, headers?: Record<string, string>) => void

export const CALENDAR_ROOT = '/remote.php/dav/calendars/demo/'
const escapeXml = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;').replaceAll('\r', '&#13;')
const answer = (href: string, prop: string) =>
  `<d:response><d:href>${href}</d:href><d:propstat><d:prop>${prop}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`
const NS = 'xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav" xmlns:x1="http://apple.com/ns/ical/"'

export class MockCalendars {
  #root: string
  constructor(root = CALENDAR_ROOT) { this.#root = root }
  all = new Map<string, MockCalendar>()
  /** What was asked, to count it. */
  asked: string[] = []
  /** The last query, to check what was asked for. */
  lastQuery = ''
  #counter = 0
  #run = Math.random().toString(16).slice(2, 8)

  add(id: string, name: string, color: string, writable = true, tasks = false) { this.all.set(id, { name, color, writable, tasks, events: new Map() }) }
  put(calendar: string, id: string, ics: string) {
    const c = this.all.get(calendar)!
    c.changes = (c.changes ?? 0) + 1
    c.events.set(id, { ics: ics.replace(/\r?\n/g, '\r\n'), etag: `"${this.#run}${++this.#counter}"` })
  }

  handle(method: string, path: string, body: string, headers: Record<string, unknown>, send: Reply) {
    const [calendar = '', id = ''] = path.split('/')
    this.asked.push(`${method} ${path}`)
    const c = this.all.get(calendar)
    const multi = (inner: string) => send(207, `<?xml version="1.0"?><d:multistatus ${NS}>${inner}</d:multistatus>`, { 'Content-Type': 'application/xml' })
    const describe = ([key, x]: [string, MockCalendar]) => answer(`${this.#root}${encodeURIComponent(key)}/`,
      `<d:resourcetype><d:collection/><cal:calendar/></d:resourcetype><d:displayname>${escapeXml(x.name)}</d:displayname><x1:calendar-color>${x.color}</x1:calendar-color>`
      + `<cal:supported-calendar-component-set>${x.tasks ? '' : '<cal:comp name="VEVENT"/>'}<cal:comp name="VTODO"/></cal:supported-calendar-component-set>`
      + `<d:current-user-privilege-set><d:privilege><d:read/></d:privilege><d:privilege><d:write-properties/></d:privilege>${x.writable ? '<d:privilege><d:write/></d:privilege>' : ''}</d:current-user-privilege-set>`)
    if (c && !id && method === 'PROPFIND' && body.includes('getctag')) return multi(answer(`${this.#root}${encodeURIComponent(calendar)}/`, `<cs:getctag xmlns:cs="http://calendarserver.org/ns/">${this.#run}-${c.changes ?? 0}</cs:getctag>`))
    if (c && !id && method === 'PROPFIND') return multi(describe([calendar, c]))
    if (method === 'MKCALENDAR') {
      if (c) return send(405)
      this.add(calendar, /<d:displayname>([^<]*)/.exec(body)?.[1] ?? calendar, '#0f766e')
      this.all.get(calendar)!.tasks = !body.includes('VEVENT')
      return send(201)
    }
    if (!calendar && method === 'PROPFIND') {
      const home = answer(this.#root, '<d:resourcetype><d:collection/></d:resourcetype>')
      const inbox = answer(this.#root + 'inbox/', '<d:resourcetype><d:collection/><cal:schedule-inbox/></d:resourcetype>')
      const tasks = answer(this.#root + 'tasks/', '<d:resourcetype><d:collection/><cal:calendar/></d:resourcetype><cal:supported-calendar-component-set><cal:comp name="VTODO"/></cal:supported-calendar-component-set>')
      return multi(home + inbox + (this.all.has('tasks') ? '' : tasks) + [...this.all].map(describe).join(''))
    }
    if (!c) return send(404)
    if (method === 'REPORT') {
      this.lastQuery = body
      const only = body.includes('calendar-multiget') ? [...body.matchAll(/<d:href>([^<]*)/g)].map(m => decodeURIComponent(m[1]!.split('/').at(-1)!)) : null
      const kind = /comp-filter name="(VEVENT|VTODO)"/.exec(body)?.[1]
      const open = /name="COMPLETED"><c:is-not-defined/.test(body)
      // Real servers leave out events outside the range. Topaz must cope with either.
      return multi([...c.events].filter(([key, e]) => (only ? only.includes(key) : (!kind || e.ics.includes('BEGIN:' + kind)) && !(open && /^COMPLETED/m.test(e.ics)))).map(([key, e]) => answer(`${this.#root}${encodeURIComponent(calendar)}/${encodeURIComponent(key)}`,
        `<d:getetag>${escapeXml(e.etag)}</d:getetag><cal:calendar-data>${escapeXml(e.ics)}</cal:calendar-data>`)).join(''))
    }
    const event = c.events.get(id)
    if (method === 'PROPFIND') return event ? multi(answer(`${this.#root}${encodeURIComponent(calendar)}/${encodeURIComponent(id)}`, `<d:getetag>${escapeXml(event.etag)}</d:getetag>`)) : send(404)
    if (method === 'GET') return event ? send(200, event.ics, { ETag: event.etag }) : send(404)
    if (!c.writable) return send(403)
    if (headers['if-match'] && headers['if-match'] !== event?.etag) return send(412)
    if (headers['if-none-match'] === '*' && event) return send(412)
    if (method === 'DELETE') { c.changes = (c.changes ?? 0) + 1; return c.events.delete(id) ? send(204) : send(404) }
    if (method !== 'PUT') return send(405)
    if (!String(headers['content-type']).startsWith('text/calendar')) return send(415)
    this.put(calendar, id, body)
    send(event ? 204 : 201)
  }
}
