import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { findCalendars, serverUrl, splitId } from '../src/calendarAccounts.ts'
import { MockDav } from '../src/mock-dav.ts'
import { MockSchool } from '../src/mock-school.ts'

const ics = (title: string) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:1\r\nSUMMARY:${title}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`
let school: MockSchool
beforeEach(async () => {
  school = new MockSchool()
  await school.listen()
  school.calendars.add('lessons', 'Lessons', '#b3541e', false)
  school.calendars.add('exams', 'Exams', '#7a3fb0')
  school.calendars.put('exams', 'maths.ics', ics('Maths'))
})
afterEach(() => school.close())
const find = (url: string, password = school.password) => findCalendars(url, school.username, password)
const HOME = '/groupware/cal/anna@school.example/'

it('finds the calendars from any address of the server', async () => {
  for (const path of ['', '/', '/webmail/inbox', '/groupware/', '/groupware/people/anna', HOME]) {
    const r = await find(school.origin + path)
    expect(decodeURIComponent(r.baseUrl)).toBe(school.origin + HOME)
    expect(r.calendars.map(c => c.name)).toEqual(['Exams', 'Lessons'])
  }
})
it('shows one calendar if its address was given', async () => {
  const r = await find(school.origin + HOME + 'exams')
  expect([r.only, r.calendars.map(c => c.name), decodeURIComponent(r.baseUrl)]).toEqual(['exams', ['Exams'], school.origin + HOME])
})
it('also finds those of Nextcloud', async () => {
  const cloud = new MockDav()
  await cloud.listen()
  cloud.calendars.add('a', 'A', '#111111')
  expect((await findCalendars(cloud.origin + '/remote.php/dav/calendars/demo/', cloud.username, cloud.password)).calendars).toHaveLength(1)
  await cloud.close()
})
it('tries a wrong password only once, because accounts get locked', async () => {
  await expect(find(school.origin, 'wrong')).rejects.toThrow(/refused the username or password/)
  expect(school.log.filter(l => !l.includes('well-known'))).toHaveLength(1)
})
it('never sends the password to another server', async () => {
  const other = new MockSchool()
  await other.listen()
  school.start = other.origin + '/groupware/'
  await expect(find(school.origin)).rejects.toThrow(`Enter this address instead: ${other.origin}/groupware/`)
  school.start = '/groupware/'
  school.home = other.origin + HOME
  await expect(find(school.origin)).rejects.toThrow(/on another server/)
  expect(other.log).toEqual([])
  await other.close()
})
it('copes with a server that has no calendars, sends you in circles or is not there', async () => {
  school.start = '/.well-known/caldav'
  school.home = '/groupware/people/anna/'
  await expect(find(school.origin)).rejects.toThrow(/No calendars were found/)
  await expect(find('http://127.0.0.1:1')).rejects.toThrow(/Could not reach/)
  expect(serverUrl(' mail.school.ch '.trim()).href).toBe('https://mail.school.ch/')
  for (const bad of ['', 'ftp://x', 'https://a:b@x']) expect(() => serverUrl(bad)).toThrow()
})
it('keeps the calendars of accounts apart', () => {
  expect(splitId('3/exams')).toEqual({ account: 3, calendar: 'exams' })
  expect(splitId('personal')).toEqual({ account: null, calendar: 'personal' })
  expect(splitId('3/../x')).toEqual({ account: 3, calendar: '../x' })
})

it('shows, changes and removes an account next to the vault', async () => {
  const cloud = new MockDav()
  await cloud.listen()
  cloud.calendars.add('exams', 'Mine', '#111111')
  cloud.calendars.put('exams', 'own.ics', ics('Own'))
  const dataDir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  const { app, setupCode, store } = await buildApp({ dataDir, secureCookie: true })
  let cookies: Record<string, string> = {}
  const call = async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) => {
    const res = await app.inject({ method, url, payload, cookies })
    for (const c of res.cookies) cookies[c.name] = c.value
    return { status: res.statusCode, body: res.json() }
  }
  const events = '/api/calendar?from=2026-12-01T00:00:00Z&to=2027-01-01T00:00:00Z'
  const account = { name: 'School', url: school.origin, username: school.username, password: school.password }
  try {
    expect((await call('POST', '/api/calendar-accounts', account)).status).toBe(401)
    await call('POST', '/api/setup', { code: setupCode, username: 'sam', password: 'long enough pw' })
    await call('PUT', '/api/vault', { kind: 'nextcloud', url: cloud.origin, username: cloud.username, password: cloud.password, folder: '' })
    expect((await call('POST', '/api/calendar-accounts', account)).body).toEqual({ calendars: ['Exams', 'Lessons'] })
    const list = (await call('GET', '/api/calendar-accounts')).body
    expect(list).toEqual([{ id: 1, name: 'School', url: expect.any(String), username: school.username, readOnly: false }])

    // Both have a calendar "exams".
    const { body } = await call('GET', events)
    expect(body.calendars.map((c: any) => [c.id, c.name, c.account, c.writable])).toEqual([['exams', 'Mine', undefined, true], ['own/events', 'My calendar', undefined, true], ['1/exams', 'Exams', 'School', true], ['1/lessons', 'Lessons', 'School', false]])
    const maths = body.events.find((e: any) => e.calendar === '1/exams')
    const saved = await call('PUT', '/api/calendar/event', { ...maths, ics: ics('Maths 2') })
    expect([saved.status, saved.body]).toEqual([200, { etag: null }])
    // A device that kept a change for later asks what is there now.
    const one = (calendar: string, id: string) => call('GET', `/api/calendar/event?${new URLSearchParams({ calendar, id })}`)
    const there = (await one('1/exams', 'maths.ics')).body.event
    expect(there.ics).toContain('Maths 2')
    expect(there.etag).not.toBe(maths.etag)
    expect((await one('exams', 'own.ics')).body.event.ics).toContain('SUMMARY:Own')
    expect((await one('exams', 'gone.ics')).body).toEqual({ event: null })
    for (const [c, id] of [['2/exams', 'maths.ics'], ['1/../exams', 'maths.ics'], ['exams', '../x'], ['exams', '']] as const) expect((await one(c, id)).status, c + id).toBeGreaterThanOrEqual(400)
    expect((await call('PUT', '/api/calendar/event', { ...maths, ics: ics('Maths 3') })).status).toBe(409)
    expect(school.calendars.all.get('exams')!.events.get('maths.ics')!.ics).toContain('Maths 2')
    expect(cloud.calendars.all.get('exams')!.events.size).toBe(1)
    for (const calendar of ['1/../exams', '1/', '2/exams']) expect((await call('PUT', '/api/calendar/event', { ...maths, calendar })).status).toBeGreaterThanOrEqual(400)

    // The same account again: a new password or name, not a second one.
    await call('POST', '/api/calendar-accounts', { ...account, readOnly: true })
    expect((await call('GET', '/api/calendar-accounts')).body).toMatchObject([{ id: 1, readOnly: true }])
    expect((await call('GET', events)).body.calendars.filter((c: any) => c.account && c.writable)).toEqual([])
    const now = (await call('GET', events)).body.events.find((e: any) => e.calendar === '1/exams')
    expect((await call('PUT', '/api/calendar/event', now)).status).toBe(403)

    // One server that is down does not hide the other, in either direction.
    await cloud.close()
    expect((await call('GET', events)).body).toMatchObject({ failed: ['Nextcloud', 'My calendar'], events: [{ calendar: '1/exams' }] })
    await cloud.listen()
    store.setVault(1, { baseUrl: cloud.baseUrl, username: cloud.username, password: cloud.password })
    await school.close()
    expect((await call('GET', events)).body).toMatchObject({ failed: ['School'], events: [{ calendar: 'exams' }] })

    // The password is only stored encrypted.
    for (const f of readdirSync(dataDir)) expect(readFileSync(join(dataDir, f)).includes(school.password)).toBe(false)
    await call('DELETE', '/api/calendar-accounts?id=1')
    expect((await call('GET', events)).body.calendars.map((c: any) => c.id)).toEqual(['exams', 'own/events'])
  } finally {
    cookies = {}
    await app.close()
    await cloud.close()
    rmSync(dataDir, { recursive: true })
  }
})
