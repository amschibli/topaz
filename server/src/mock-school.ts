/** A made-up school server: CalDAV, but not Nextcloud. It sends people from one address to the next, as the standard describes. */
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { MockCalendars } from './mock-caldav.ts'

const HOME = '/groupware/cal/anna@school.example/'
export class MockSchool {
  readonly username = 'anna@school.example'
  readonly password = 'school-password'
  calendars = new MockCalendars(HOME)
  /** Where /.well-known/caldav leads to. */
  start = '/groupware/'
  home = HOME
  log: string[] = []
  /** The calendar behind the link /published/calendar.ics?key=made-up. */
  feed = ''
  /** Where the link /moved leads to. */
  moved = '/published/calendar.ics?key=made-up'
  #server = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    const send = (status: number, body = '', headers: Record<string, string> = {}) => { res.writeHead(status, headers).end(body) }
    const { pathname } = new URL(req.url!, 'http://x')
    const path = decodeURIComponent(pathname)
    this.log.push(`${req.method} ${path}`)
    if (path === '/.well-known/caldav') return send(301, '', { Location: this.start })
    if (path === '/moved') return send(302, '', { Location: this.moved })
    if (path === '/published/calendar.ics') return req.url!.endsWith('?key=made-up') && this.feed ? send(200, this.feed, { 'Content-Type': 'text/calendar' }) : send(404)
    if (req.headers.authorization !== 'Basic ' + Buffer.from(`${this.username}:${this.password}`).toString('base64')) return send(401)
    const tell = (prop: string) => send(207, `<multistatus xmlns="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"><response><href>${pathname}</href><propstat><prop><resourcetype><collection/></resourcetype>${prop}</prop><status>HTTP/1.1 200 OK</status></propstat></response></multistatus>`)
    if (req.method === 'PROPFIND' && path === '/groupware/') return tell('<current-user-principal><href>/groupware/people/anna/</href></current-user-principal>')
    if (req.method === 'PROPFIND' && path === '/groupware/people/anna/') return tell(`<C:calendar-home-set><href>${this.home}</href></C:calendar-home-set>`)
    if (!path.startsWith(HOME)) return send(404, '<html>Not here</html>')
    if (req.method === 'PROPFIND' && req.headers.depth === '0' && path === HOME) return tell('')
    this.calendars.handle(req.method!, path.slice(HOME.length).replace(/\/$/, ''), Buffer.concat(chunks).toString(), req.headers, send)
  })
  get origin() { return `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}` }
  listen(port = 0) { return new Promise<void>((resolve, reject) => { this.#server.once('error', reject); this.#server.listen(port, '127.0.0.1', resolve) }) }
  close() { this.#server.closeAllConnections(); return new Promise<void>(r => this.#server.close(() => r())) }
}
