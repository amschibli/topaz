import { afterEach, beforeEach, expect, it } from 'vitest'
import { CalDav, calendarHome, checkIcs, checkName } from '../src/caldav.ts'
import { MockDav } from '../src/mock-dav.ts'
import { PreconditionFailed } from '../src/webdav.ts'

const ICS = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:1\r\nSUMMARY:Tom & Ana <3 "x" &amp;\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n'
let mock: MockDav
let cal: CalDav
beforeEach(async () => {
  mock = new MockDav()
  await mock.listen()
  mock.calendars.add('personal', 'Personal & more', '#ff8800FF')
  mock.calendars.add('birthdays', 'Birthdays', 'red', false)
  mock.calendars.put('personal', 'a b.ics', ICS)
  cal = new CalDav({ baseUrl: calendarHome(mock.baseUrl, 'demo')!, username: mock.username, password: mock.password })
})
afterEach(() => mock.close())

it('finds the calendars next to the files', () => {
  expect(calendarHome('https://x.org/nc/remote.php/dav/files/an%20a/Notes/', 'login@x.org')).toBe('https://x.org/nc/remote.php/dav/calendars/an%20a/')
  expect(calendarHome('https://x.org/remote.php/webdav/Notes/', 'an a')).toBe('https://x.org/remote.php/dav/calendars/an%20a/')
  expect(calendarHome('https://dav.example.org/notes/', 'ana')).toBeNull()
})
it('lists only calendars with events, and who may write', async () => {
  expect(await cal.calendars()).toEqual([
    { id: 'birthdays', name: 'Birthdays', color: '#0082c9', writable: false },
    { id: 'personal', name: 'Personal & more', color: '#ff8800', writable: true },
  ])
})
it('reads events exactly as they are', async () => {
  const [e] = await cal.events('personal', new Date('2026-12-01T00:00:00Z'), new Date('2027-01-01T00:00:00Z'))
  expect(e).toMatchObject({ calendar: 'personal', id: 'a b.ics', ics: ICS.trim() })
  expect(mock.calendars.lastQuery).toContain('start="20261201T000000Z" end="20270101T000000Z"')
})
it('never overwrites a change from elsewhere', async () => {
  const read = async () => (await cal.events('personal', new Date(0), new Date(1)))[0]!
  const old = await read()
  await expect(cal.write('personal', old.id, ICS, null)).rejects.toThrow(PreconditionFailed)
  await cal.write('personal', old.id, ICS.replace('Tom', 'Tim'), old.etag)
  await expect(cal.write('personal', old.id, ICS, old.etag)).rejects.toThrow(PreconditionFailed)
  await expect(cal.remove('personal', old.id, old.etag)).rejects.toThrow(PreconditionFailed)
  expect((await read()).ics).toContain('Tim')
  await cal.remove('personal', old.id, (await read()).etag)
  expect(mock.calendars.all.get('personal')!.events.size).toBe(0)
  await expect(cal.write('birthdays', 'x.ics', ICS, null)).rejects.toThrow(/refused/)
})
it('tells the version of one event', async () => {
  const [e] = await cal.events('personal', new Date(0), new Date(1))
  expect(await cal.version('personal', e!.id)).toBe(e!.etag)
  expect(await cal.version('personal', 'gone.ics')).toBeNull()
  mock.calendars.put('personal', 'a b.ics', ICS.replace('Tom', 'Tim'))
  expect(await cal.version('personal', e!.id)).not.toBe(e!.etag)
})
it('copes with many events', async () => {
  for (let i = 0; i < 1500; i++) mock.calendars.put('personal', `${i}.ics`, ICS)
  expect(await cal.events('personal', new Date(0), new Date(1))).toHaveLength(1501)
})
it('accepts only names and events that are safe', () => {
  for (const bad of ['', '..', '.', 'a/b', 'a\\b', 5, null]) expect(() => checkName(bad)).toThrow()
  expect(checkIcs(ICS)).toBe(ICS)
  for (const bad of ['', 'x', 'BEGIN:VCALENDAR\r\nEND:VCALENDAR', null]) expect(() => checkIcs(bad)).toThrow()
})
it('splits a series completely or not at all', async () => {
  const events = () => cal.events('personal', new Date(0), new Date(1)).then(l => l.map(e => e.id).sort())
  const [old] = await cal.events('personal', new Date(0), new Date(1))
  const next = { id: 'new.ics', ics: ICS.replace('UID:1', 'UID:2') }
  await expect(cal.split('personal', { ...old!, etag: '"older"' }, next)).rejects.toThrow(PreconditionFailed)
  expect(await events()).toEqual(['a b.ics'])
  await cal.split('personal', { ...old!, ics: ICS.replace('Tom', 'Tim') }, next)
  expect(await events()).toEqual(['a b.ics', 'new.ics'])
  // The new one must not replace anything either.
  const again = (await cal.events('personal', new Date(0), new Date(1))).find(e => e.id === 'a b.ics')!
  await expect(cal.split('personal', again, next)).rejects.toThrow(PreconditionFailed)
  expect(await events()).toEqual(['a b.ics', 'new.ics'])
})
