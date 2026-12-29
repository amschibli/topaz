import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { LocalVault } from '../src/localVault.ts'
import { OwnCalendar } from '../src/ownCalendar.ts'

const ZONE = 'BEGIN:VTIMEZONE\r\nTZID:Europe/Zurich\r\nBEGIN:STANDARD\r\nDTSTART:19701025T030000\r\nTZOFFSETFROM:+0200\r\nTZOFFSETTO:+0100\r\nEND:STANDARD\r\nEND:VTIMEZONE\r\n'
const event = (uid: string, title: string, day = '20261210', more = '') =>
  `BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTART;TZID=Europe/Zurich:${day}T100000\r\nDTEND;TZID=Europe/Zurich:${day}T110000\r\nSUMMARY:${title}\r\n${more}END:VEVENT\r\n`
const ics = (...events: string[]) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Topaz//EN\r\n${ZONE}${events.join('')}END:VCALENDAR\r\n`
const december = '/api/calendar?from=2026-12-01T00:00:00Z&to=2027-01-01T00:00:00Z'

let dir: string
let file: string
let ctx: Awaited<ReturnType<typeof buildApp>>
let cookies: Record<string, string>
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  file = join(dir, 'files/1/Topaz-Calendar.ics')
  ctx = await buildApp({ dataDir: dir, secureCookie: true })
  cookies = {}
  await call('POST', '/api/setup', { code: ctx.setupCode, username: 'sam', password: 'long enough pw' })
  await call('PUT', '/api/vault', { kind: 'local' })
})
afterEach(async () => { await ctx.app.close(); rmSync(dir, { recursive: true }) })
async function call(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) {
  const res = await ctx.app.inject({ method, url, payload, cookies })
  for (const c of res.cookies) cookies[c.name] = c.value
  return { status: res.statusCode, body: res.json() }
}
const save = (uid: string, text: string, etag: string | null = null) => call('PUT', '/api/calendar/event', { calendar: 'own/events', id: uid + '.ics', ics: text, etag })
const titles = async (url = december) => (await call('GET', url)).body.events.map((e: { ics: string }) => /SUMMARY:(.*)/.exec(e.ics)![1]).sort()

it('has a calendar without any account', async () => {
  expect((await call('GET', december)).body).toEqual({ calendars: [{ id: 'own/events', name: 'My calendar', color: '#0f766e', writable: true }], events: [], failed: [] })
  // Looking at it makes no file.
  expect(existsSync(file)).toBe(false)

  const one = await save('one', ics(event('one', 'Dentist')))
  expect(one.status).toBe(200)
  await save('two', ics(event('two', 'Cinema', '20261224')))
  await save('later', ics(event('later', 'Summer', '20270701')))
  expect(await titles()).toEqual(['Cinema', 'Dentist'])
  // One ordinary calendar, with the time zone only once.
  const text = readFileSync(file, 'utf8')
  expect([text.match(/BEGIN:VCALENDAR/g), text.match(/BEGIN:VTIMEZONE/g), text.match(/BEGIN:VEVENT/g)].map(m => m!.length)).toEqual([1, 1, 3])
  expect(text.endsWith('END:VCALENDAR\r\n')).toBe(true)

  const { event: now } = (await call('GET', '/api/calendar/event?calendar=own/events&id=one.ics')).body
  expect(now.etag).toBe(one.body.etag)
  expect(now.ics).toContain('BEGIN:VTIMEZONE')
  const changed = await save('one', ics(event('one', 'Dentist, moved')), now.etag)
  expect(changed.status).toBe(200)
  expect(await titles()).toEqual(['Cinema', 'Dentist, moved'])

  // Nobody overwrites or deletes what they have not seen.
  expect((await save('one', ics(event('one', 'Old')), now.etag)).status).toBe(409)
  expect((await save('one', ics(event('one', 'Again')))).status).toBe(409)
  expect((await call('DELETE', `/api/calendar/event?calendar=own/events&id=one.ics&etag=${now.etag}`)).status).toBe(409)
  expect((await call('DELETE', `/api/calendar/event?calendar=own/events&id=one.ics&etag=${changed.body.etag}`)).status).toBe(200)
  expect(await titles()).toEqual(['Cinema'])
  expect((await call('GET', '/api/calendar/event?calendar=own/events&id=one.ics')).body).toEqual({ event: null })
})

it('splits a series in one go', async () => {
  const series = (uid: string, rule: string, day?: string) => ics(event(uid, uid, day, `RRULE:${rule}\r\n`))
  const { body } = await save('gym', series('gym', 'FREQ=DAILY'))
  const next = { id: 'swim.ics', ics: series('swim', 'FREQ=DAILY', '20261215') }
  const split = (etag: string, n = next) => call('PUT', '/api/calendar/event/split', { calendar: 'own/events', id: 'gym.ics', ics: series('gym', 'FREQ=DAILY;UNTIL=20261214T090000Z'), etag, next: n })
  expect((await split('wrong')).status).toBe(409)
  expect(await titles()).toEqual(['gym'])
  expect((await split(body.etag)).status).toBe(200)
  expect(await titles()).toEqual(['gym', 'swim'])
  // The first part has ended, the second goes on.
  expect(await titles('/api/calendar?from=2027-06-01T00:00:00Z&to=2027-07-01T00:00:00Z')).toEqual(['swim'])
})

it('keeps what others wrote into the file, and never touches one that it cannot read', async () => {
  const alarm = 'BEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:-PT5M\r\nEND:VALARM\r\n'
  const strange = `BEGIN:VCALENDAR\nVERSION:2.0\nX-WR-CALNAME:Mine\n${event('a/b', 'Slash', '20261211', alarm)}BEGIN:VEVENT\nDTSTART:20261212\nSUMMARY:No\n  id\nEND:VEVENT\nBEGIN:VTODO\nUID:t\nEND:VTODO\nEND:VCALENDAR`
  writeFileSync(file, strange)
  expect(await titles()).toEqual(['No id', 'Slash'])
  expect((await save('new', ics(event('new', 'New')))).status).toBe(200)
  const text = readFileSync(file, 'utf8')
  for (const part of ['X-WR-CALNAME:Mine\n', event('a/b', 'Slash', '20261211', alarm), 'SUMMARY:No\n  id\n', 'BEGIN:VTODO\nUID:t\nEND:VTODO']) expect(text).toContain(part)
  // Also one whose name cannot be the name of a file.
  const slash = (await call('GET', december)).body.events.find((e: { ics: string }) => e.ics.includes('Slash'))
  expect((await call('DELETE', `/api/calendar/event?calendar=own/events&id=${slash.id}&etag=${slash.etag}`)).status).toBe(200)
  expect(await titles()).toEqual(['New', 'No id'])

  for (const broken of ['Shopping list', `BEGIN:VCALENDAR\r\n${event('x', 'X')}`, ics(event('x', 'X')).replace('END:VEVENT\r\n', '')]) {
    writeFileSync(file, broken)
    const r = await save('new', ics(event('new', 'New')))
    expect(r.status).toBe(400)
    expect(r.body.error).toMatch(/Topaz-Calendar\.ics/)
    expect(readFileSync(file, 'utf8')).toBe(broken)
  }
})

it('takes only the event that it was told', async () => {
  for (const text of [ics(event('other', 'X')), ics(event('one', 'X'), event('two', 'Y')), ics(), 'BEGIN:VCALENDAR', ics(event('one', 'X')) + ics(event('two', 'Y'))]) expect((await save('one', text)).status, text).toBe(400)
  expect((await call('PUT', '/api/calendar/event', { calendar: 'own/events', id: '../x.ics', ics: ics(event('../x', 'X')), etag: null })).status).toBe(400)
  expect((await call('PUT', '/api/calendar/event', { calendar: 'own/other', id: 'one.ics', ics: ics(event('one', 'X')), etag: null })).status).toBe(400)
  expect(existsSync(file)).toBe(false)
})

it('loses nothing when several events come at once', async () => {
  const own = new OwnCalendar(new LocalVault('local://1/', join(dir, 'files/1')))
  await Promise.all(['a', 'b', 'c'].map(n => own.write('', n + '.ics', ics(event(n, n)), null)))
  expect(await titles()).toEqual(['a', 'b', 'c'])
})
