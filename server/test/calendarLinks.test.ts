import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildApp } from '../src/app.ts'
import { CalendarLinks, isInside, linkUrl, readFeed } from '../src/calendarLinks.ts'
import { MockDav } from '../src/mock-dav.ts'
import { MockSchool } from '../src/mock-school.ts'

const event = (uid: string, ...lines: string[]) => ['BEGIN:VEVENT', `UID:${uid}`, 'DTSTAMP:20260101T000000Z', ...lines, 'END:VEVENT']
const ZONE = ['BEGIN:VTIMEZONE', 'TZID:W. Europe Standard Time', 'BEGIN:STANDARD', 'DTSTART:16010101T030000', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'END:STANDARD', 'END:VTIMEZONE']
const feed = (...lines: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'X-WR-CALNAME:Uni\\, Basel', ...lines, 'END:VCALENDAR', ''].join('\r\n')
const TEXT = feed(...ZONE,
  ...event('week', 'DTSTART;TZID=W. Europe Standard Time:20260901T081500', 'DTEND;TZID=W. Europe Standard Time:20260901T100000', 'RRULE:FREQ=WEEKLY', 'SUMMARY:Lecture with a', '  long title', 'BEGIN:VALARM', 'TRIGGER:-PT15M', 'DESCRIPTION:Reminder', 'END:VALARM'),
  ...event('exam', 'DTSTART:20261215T090000Z', 'DTEND:20261215T110000Z', 'SUMMARY:Exam'),
  ...event('over', 'DTSTART:20260301T090000Z', 'DURATION:PT1H', 'RRULE:FREQ=WEEKLY;UNTIL=20260601T000000Z', 'SUMMARY:Over'),
  ...event('week', 'RECURRENCE-ID;TZID=W. Europe Standard Time:20261208T081500', 'DTSTART;TZID=W. Europe Standard Time:20261209T081500', 'SUMMARY:Moved'))

const range = [new Date('2026-12-01'), new Date('2027-01-01')] as const
let school: MockSchool
beforeEach(async () => { school = new MockSchool(); await school.listen(); school.feed = TEXT })
afterEach(async () => { vi.useRealTimers(); await school.close() })
const LINK = '/published/calendar.ics?key=made-up'

it('takes a calendar apart into its events, with repetitions and time zones', () => {
  const { name, files } = readFeed(TEXT)
  expect(name).toBe('Uni, Basel')
  expect(files).toHaveLength(3)
  const week = files[0]!.ics
  expect(week.match(/BEGIN:VEVENT/g)).toHaveLength(2)
  expect(week).toContain('SUMMARY:Lecture with a long title')
  expect(week).toContain('BEGIN:VTIMEZONE\r\nTZID:W. Europe Standard Time\r\nBEGIN:STANDARD')
  expect(week).not.toContain('ALARM')
  expect(week).not.toContain('Reminder')
  expect(files[1]!.ics).not.toContain('VTIMEZONE')
  // The time of the download is no change, everything else is.
  expect(readFeed(TEXT.replaceAll('DTSTAMP:20260101', 'DTSTAMP:20260102')).files.map(f => f.etag)).toEqual(files.map(f => f.etag))
  expect(readFeed(TEXT.replace('SUMMARY:Exam', 'SUMMARY:Test')).files.map((f, i) => f.etag === files[i]!.etag)).toEqual([true, false, true])
  for (const bad of ['', '<html>BEGIN:VCALENDAR</html>', '<html>Log in</html>']) expect(() => readFeed(bad)).toThrow(/no calendar/)
  expect(readFeed(feed()).files).toEqual([])
})
it('takes links as they are copied', () => {
  expect(linkUrl(' webcal://x.example/a.ics?key=1#top ').href).toBe('https://x.example/a.ics?key=1')
  for (const bad of ['', 'x', 'ftp://x.example/a', 'file:///etc/passwd', 'https://a:b@x.example/']) expect(() => linkUrl(bad), bad).toThrow()
})
it('knows the addresses of the own network', () => {
  for (const a of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:a00:1', '::ffff:0:127.0.0.1', '64:ff9b:1::1', '100::1', '2002:7f00:1::', 'nonsense']) expect(isInside(a), a).toBe(true)
  for (const a of ['93.184.215.14', '2606:4700::1111', '::ffff:93.184.215.14', '::ffff:5db8:d70e']) expect(isInside(a), a).toBe(false)
})
it('gives the events of a time, and those that repeat into it', async () => {
  const links = new CalendarLinks()
  const link = { id: 3, name: 'Uni', url: school.origin + LINK }
  const r = await links.load(link, ...range)
  expect(r.calendars).toMatchObject([{ id: 'link-3/feed', name: 'Uni', writable: false }])
  expect(r.events.map(e => [e.calendar, /SUMMARY:(.*)/.exec(e.ics)![1]!.trim()])).toEqual([['link-3/feed', 'Lecture with a long title'], ['link-3/feed', 'Exam']])
  expect(await links.read(link, r.events[1]!.id)).toMatchObject({ etag: r.events[1]!.etag })
  expect(await links.read(link, 'gone.ics')).toBe(null)
  expect(school.log).toHaveLength(1)
})
it('shows what it knows while the server is down, and says so', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 20) })
  const links = new CalendarLinks()
  const link = { id: 1, name: 'Uni', url: school.origin + LINK }
  await links.load(link, ...range)
  school.feed = ''
  vi.setSystemTime(Date.UTC(2026, 11, 20, 1))
  const r = await links.load(link, ...range)
  expect([r.events.length, r.failed]).toEqual([2, ['Uni']])
  await expect(links.read(link, r.events[0]!.id)).rejects.toThrow(/could not be reached/)
  // It is not asked again for every view.
  expect(school.log).toHaveLength(2)
  school.feed = TEXT
  vi.setSystemTime(Date.UTC(2026, 11, 20, 2))
  expect((await links.load(link, ...range)).failed).toEqual([])
})
describe('a link that leads somewhere else', () => {
  it('is followed on the same server', async () => { expect((await new CalendarLinks().look(school.origin + '/moved')).name).toBe('Uni, Basel') })
  it('is never followed into the own network', async () => {
    const other = new MockSchool()
    await other.listen()
    other.feed = TEXT
    for (const to of [other.origin + LINK, other.origin.replace('http', 'https') + LINK, 'http://169.254.169.254/', 'https://localhost/x', 'file:///etc/passwd']) {
      school.moved = to
      await expect(new CalendarLinks().look(school.origin + '/moved'), to).rejects.toThrow(/not allowed/)
    }
    expect(other.log).toEqual([])
    await other.close()
  })
  it('ends if it leads in circles', async () => {
    school.moved = '/moved'
    await expect(new CalendarLinks().look(school.origin + '/moved')).rejects.toThrow(/circles/)
  })
})
it('only uses the made-up server while developing', async () => {
  await expect(new CalendarLinks('http://127.0.0.1:1').look(school.origin + LINK)).rejects.toThrow(/Development mode/)
  expect(school.log).toEqual([])
})

it('shows a calendar behind a link next to the others, only to read, and keeps the link secret', async () => {
  const cloud = new MockDav()
  await cloud.listen()
  const dataDir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  const { app, setupCode } = await buildApp({ dataDir, secureCookie: true })
  const cookies: Record<string, string> = {}
  const call = async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) => {
    const res = await app.inject({ method, url, payload, cookies })
    for (const c of res.cookies) cookies[c.name] = c.value
    return { status: res.statusCode, body: res.json(), text: res.body }
  }
  const events = '/api/calendar?from=2026-12-01T00:00:00Z&to=2027-01-01T00:00:00Z'
  try {
    for (const m of ['GET', 'POST', 'DELETE'] as const) expect((await call(m, '/api/calendar-links', m === 'POST' ? {} : undefined)).status).toBe(401)
    await call('POST', '/api/setup', { code: setupCode, username: 'sam', password: 'long enough pw' })
    await call('PUT', '/api/vault', { kind: 'webdav', url: cloud.baseUrl, username: cloud.username, password: cloud.password, folder: '' })
    expect((await call('POST', '/api/calendar-links', { name: '', url: school.origin + '/published/calendar.ics?key=wrong' })).status).toBe(400)
    expect((await call('POST', '/api/calendar-links', { name: '', url: school.origin + LINK })).body).toEqual({ name: 'Uni, Basel' })
    // The same link again only gets another name.
    expect((await call('POST', '/api/calendar-links', { name: 'School', url: school.origin + LINK })).body).toEqual({ name: 'School' })
    const list = await call('GET', '/api/calendar-links')
    expect(list.body).toEqual([{ id: 1, name: 'School', host: new URL(school.origin).host }])
    const { body, text } = await call('GET', events)
    expect(body.calendars.filter((c: any) => c.id.startsWith('link-'))).toMatchObject([{ id: 'link-1/feed', name: 'School', writable: false }])
    expect(body.events).toHaveLength(2)
    expect(list.text + text).not.toContain('made-up')
    const [first] = body.events
    expect((await call('GET', `/api/calendar/event?${new URLSearchParams({ calendar: first.calendar, id: first.id })}`)).body.event.ics).toBe(first.ics)
    expect((await call('PUT', '/api/calendar/event', first)).status).toBe(403)
    expect((await call('DELETE', `/api/calendar/event?${new URLSearchParams({ calendar: first.calendar, id: first.id, etag: first.etag })}`)).status).toBe(403)
    expect((await call('PUT', '/api/calendar/event', { ...first, calendar: 'link-2/feed' })).status).toBe(404)
    for (const f of readdirSync(dataDir)) expect(readFileSync(join(dataDir, f)).includes('key=made-up'), f).toBe(false)
    await call('DELETE', '/api/calendar-links?id=1')
    expect((await call('GET', events)).body.events).toEqual([])
  } finally {
    await app.close()
    await cloud.close()
    rmSync(dataDir, { recursive: true })
  }
})
