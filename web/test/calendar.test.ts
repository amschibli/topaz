import ICAL from 'ical.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addDays, createEvent, dayDate, expand, formOf, inZone, isFirst, removeEvent, splitEvent, timeKey, updateEvent, type EventForm, type Occurrence } from '../src/calendar/events.ts'
import { describeZone } from '../src/calendar/zone.ts'

const oldZone = process.env.TZ
beforeAll(() => { process.env.TZ = 'Europe/Berlin' })
afterAll(() => { process.env.TZ = oldZone })

const wrap = (...events: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:x', ...events.map(e => `BEGIN:VEVENT\nUID:u1\n${e}\nEND:VEVENT`), 'END:VCALENDAR'].join('\n').replaceAll('\n', '\r\n')
const file = (ics: string) => ({ calendar: 'c', id: 'e.ics', etag: '"1"', ics })
const between = (ics: string, from: string, to: string) => expand(file(ics), dayDate(from), dayDate(to))
const show = (list: Occurrence[]) => list.map(o => `${o.allDay ? o.firstDay + '..' + o.lastDay : timeKey(o.start) + '-' + timeKey(o.end).slice(11)} ${o.title}`).sort()
const form = (f: Partial<EventForm>): EventForm => ({ title: 'T', location: '', description: '', allDay: false, start: '2026-12-25T10:00', end: '2026-12-25T11:00', repeat: 'none', until: '', ...f })
/** Changes one occurrence as the form would. */
const change = (ics: string, day: string, f: Partial<EventForm>, scope: 'one' | 'all' = 'all') => {
  const o = between(ics, day, addDays(day, 1))[0]!
  const before = formOf(o)
  return updateEvent(o, before, { ...before, ...f }, scope)
}
const weekly = wrap('DTSTART;TZID=Europe/Berlin:20261019T100000\nDTEND;TZID=Europe/Berlin:20261019T110000\nRRULE:FREQ=WEEKLY\nSUMMARY:Class')

describe('reading', () => {
  it('converts zones, also if the file does not describe them', () => {
    expect(show(between(wrap('DTSTART;TZID=America/New_York:20261225T100000\nDURATION:PT90M\nSUMMARY:Call'), '2026-12-25', '2026-12-26'))).toEqual(['2026-12-25T16:00-17:30 Call'])
    expect(show(between(wrap('DTSTART:20260701T100000Z\nDTEND:20260701T110000Z\nSUMMARY:Utc'), '2026-07-01', '2026-07-02'))).toEqual(['2026-07-01T12:00-13:00 Utc'])
  })
  it('keeps the time on the clock when daylight saving ends', () => {
    expect(show(between(weekly, '2026-10-19', '2026-11-03'))).toEqual(['2026-10-19T10:00-11:00 Class', '2026-10-26T10:00-11:00 Class', '2026-11-02T10:00-11:00 Class'])
  })
  it('shows days without time, and only what is in range', () => {
    const trip = wrap('DTSTART;VALUE=DATE:20261224\nDTEND;VALUE=DATE:20261227\nSUMMARY:Trip')
    expect(show(between(trip, '2026-12-26', '2026-12-27'))).toEqual(['2026-12-24..2026-12-26 Trip'])
    expect(between(trip, '2026-12-27', '2026-12-28')).toEqual([])
    expect(show(between(wrap('DTSTART;VALUE=DATE:20261224\nSUMMARY:One'), '2026-12-24', '2026-12-25'))).toEqual(['2026-12-24..2026-12-24 One'])
  })
  it('follows excluded and changed repetitions, also ones moved into the range from outside', () => {
    const ics = wrap('DTSTART;TZID=Europe/Berlin:20261201T100000\nDTEND;TZID=Europe/Berlin:20261201T110000\nRRULE:FREQ=DAILY;COUNT=20\nEXDATE:20261202T090000Z\nSUMMARY:Daily',
      'RECURRENCE-ID:20261220T090000Z\nDTSTART;TZID=Europe/Berlin:20261203T150000\nDTEND;TZID=Europe/Berlin:20261203T160000\nSUMMARY:Moved')
    expect(show(between(ics, '2026-12-01', '2026-12-04'))).toEqual(['2026-12-01T10:00-11:00 Daily', '2026-12-03T10:00-11:00 Daily', '2026-12-03T15:00-16:00 Moved'])
    expect(show(between(ics, '2026-12-19', '2026-12-30'))).toEqual(['2026-12-19T10:00-11:00 Daily'])
  })
})

describe('time zones', () => {
  it.each(['Europe/Berlin', 'America/New_York', 'Australia/Sydney', 'Asia/Kolkata', 'Asia/Tokyo', 'Africa/Casablanca', 'America/St_Johns'])('describes %s like the browser', tzid => {
    const zone = new ICAL.Timezone(new ICAL.Component(ICAL.parse(describeZone(tzid, 2026)!)))
    const f = new Intl.DateTimeFormat('sv', { timeZone: tzid, dateStyle: 'short', timeStyle: 'medium' })
    for (let t = Date.UTC(2026, 0, 1, 0, 30); t < Date.UTC(2032, 0, 1); t += 7 * 3_600_000) {
      const clock = f.format(t)
      const read = ICAL.Time.fromDateTimeString(clock.replace(' ', 'T'))
      read.zone = zone
      // The hour that happens twice may be read as either one.
      if (f.format(read.toUnixTime() * 1000) !== clock) expect.fail(`${clock} was read as ${f.format(read.toUnixTime() * 1000)}`)
      const written = inZone(new Date(t), zone).toString().replace('T', ' ')
      if (written !== clock) expect.fail(`${clock} was written as ${written}`)
    }
  })
  it('knows when it does not know a zone', () => { expect(describeZone('Nowhere/City', 2026)).toBeNull() })
})

describe('writing', () => {
  it('creates events that other apps can read', () => {
    const ics = createEvent(form({ title: 'Tea, with; Ana', description: 'two\nlines', repeat: 'WEEKLY', until: '2027-01-08' }), 'uid-1')
    expect(ics).toMatch(/^BEGIN:VCALENDAR\r\n[^]*UID:uid-1\r\n[^]*BEGIN:VTIMEZONE\r\nTZID:Europe\/Berlin\r\n[^]*END:VCALENDAR\r\n$/)
    expect(ics).toContain('SUMMARY:Tea\\, with\\; Ana\r\n')
    expect(ics).toContain('DTSTART;TZID=Europe/Berlin:20261225T100000\r\n')
    expect(ics).toContain('RRULE:FREQ=WEEKLY;UNTIL=20270108T225959Z')
    expect(show(between(ics, '2026-12-01', '2027-02-01'))).toHaveLength(3)
    const day = createEvent(form({ allDay: true, start: '2026-12-25', end: '2026-12-26' }), 'x')
    expect(day).toContain('DTSTART;VALUE=DATE:20261225\r\nDTEND;VALUE=DATE:20261227')
    expect(show(between(day, '2026-12-26', '2026-12-27'))).toEqual(['2026-12-25..2026-12-26 T'])
  })
  it('refuses impossible input', () => {
    for (const f of [{ title: ' ' }, { end: '2026-12-25T09:00' }, { start: '' }, { repeat: 'DAILY' as const, until: '2026-12-01' }]) expect(() => createEvent(form(f), 'x'), JSON.stringify(f)).toThrow()
  })
  it('changes only what was changed', () => {
    const ics = wrap('DTSTART;TZID=America/New_York:20261225T100000\nDURATION:PT1H\nSUMMARY;LANGUAGE=en:Call\nX-FOO;A=b:keep\nATTENDEE;CN=Ana:mailto:ana@example.com\nSEQUENCE:4\nBEGIN:VALARM\nACTION:DISPLAY\nTRIGGER:-PT15M\nDESCRIPTION:r\nEND:VALARM')
    const renamed = change(ics, '2026-12-25', { title: 'New' })
    for (const line of ['SUMMARY;LANGUAGE=en:New', 'DTSTART;TZID=America/New_York:20261225T100000', 'DURATION:PT1H', 'X-FOO;A=b:keep', 'ATTENDEE;CN=Ana:mailto:ana@example.com', 'SEQUENCE:5', 'TRIGGER:-PT15M']) expect(renamed).toContain(line)
    // A new time stays in the zone of the event.
    expect(change(ics, '2026-12-25', { start: '2026-12-25T18:00', end: '2026-12-25T19:00' })).toContain('DTSTART;TZID=America/New_York:20261225T120000')
  })
  it('switches between days and times', () => {
    const day = change(createEvent(form({}), 'x'), '2026-12-25', { allDay: true, start: '2026-12-25', end: '2026-12-25' })
    expect(show(between(day, '2026-12-25', '2026-12-26'))).toEqual(['2026-12-25..2026-12-25 T'])
    expect(show(between(change(day, '2026-12-25', { allDay: false, start: '2026-12-25T08:00', end: '2026-12-25T09:00' }), '2026-12-25', '2026-12-26'))).toEqual(['2026-12-25T08:00-09:00 T'])
  })
})

describe('repeating events', () => {
  const range = ['2026-10-19', '2026-11-10'] as const
  it('changes or removes one of them', () => {
    const one = change(weekly, '2026-10-26', { title: 'Exam', start: '2026-10-27T09:00', end: '2026-10-27T09:30' }, 'one')
    const expected = ['2026-10-19T10:00-11:00 Class', '2026-10-27T09:00-09:30 Exam', '2026-11-02T10:00-11:00 Class', '2026-11-09T10:00-11:00 Class']
    expect(show(between(one, ...range))).toEqual(expected)
    // Again, now as an existing exception.
    const again = change(one, '2026-10-27', { title: 'Test' }, 'one')
    expect(again.match(/RECURRENCE-ID/g)).toHaveLength(1)
    expect(show(between(again, ...range))[1]).toContain('Test')
    const o = between(again, '2026-10-27', '2026-10-28')[0]!
    expect(show(between(removeEvent(o, 'one')!, ...range))).toEqual(expected.filter(x => !x.includes('Exam')))
    expect(show(between(removeEvent(between(weekly, '2026-11-02', '2026-11-03')[0]!, 'one')!, ...range))).toEqual(['2026-10-19T10:00-11:00 Class', '2026-10-26T10:00-11:00 Class', '2026-11-09T10:00-11:00 Class'])
    expect(removeEvent(o, 'all')).toBeNull()
  })
  it('moves the series together with its exceptions', () => {
    let ics = change(weekly, '2026-10-26', { title: 'Exam' }, 'one')
    ics = removeEvent(between(ics, '2026-11-02', '2026-11-03')[0]!, 'one')!
    // Changed from a later repetition, to another day and time.
    ics = change(ics, '2026-11-09', { start: '2026-11-10T14:00', end: '2026-11-10T16:00', title: 'Course' })
    expect(show(between(ics, '2026-10-19', '2026-11-20'))).toEqual(['2026-10-20T14:00-16:00 Course', '2026-10-26T10:00-11:00 Exam', '2026-11-10T14:00-16:00 Course', '2026-11-17T14:00-16:00 Course'])
  })
  it('recognizes simple rules and keeps special ones', () => {
    const rule = (r: string) => formOf(between(weekly.replace('FREQ=WEEKLY', r), '2026-10-19', '2026-10-20')[0]!)
    expect(rule('FREQ=WEEKLY;BYDAY=MO')).toMatchObject({ repeat: 'WEEKLY', until: '' })
    expect(rule('FREQ=WEEKLY;UNTIL=20261201T225959Z')).toMatchObject({ repeat: 'WEEKLY', until: '2026-12-01' })
    expect(rule('FREQ=MONTHLY;BYMONTHDAY=19').repeat).toBe('MONTHLY')
    for (const r of ['FREQ=WEEKLY;INTERVAL=2', 'FREQ=WEEKLY;BYDAY=MO,TU', 'FREQ=MONTHLY;BYDAY=3MO', 'FREQ=DAILY;COUNT=3']) expect(rule(r).repeat, r).toBe('custom')
    const special = weekly.replace('FREQ=WEEKLY', 'FREQ=WEEKLY;BYDAY=MO,WE')
    expect(change(special, '2026-10-21', { start: '2026-10-21T12:00', end: '2026-10-21T13:00' })).toContain('FREQ=WEEKLY;BYDAY=MO,WE')
    expect(() => change(special, '2026-10-21', { start: '2026-10-22T10:00', end: '2026-10-22T11:00' })).toThrow(/own rule/)
  })
  it('changes the rhythm, the end, or stops repeating', () => {
    expect(show(between(change(weekly, '2026-10-19', { repeat: 'DAILY', until: '2026-10-21' }), ...range))).toHaveLength(3)
    expect(show(between(change(weekly, '2026-10-19', { until: '2026-10-26' }), ...range))).toHaveLength(2)
    expect(show(between(change(weekly, '2026-10-19', { repeat: 'none' }), ...range))).toEqual(['2026-10-19T10:00-11:00 Class'])
    const days = change(weekly, '2026-10-26', { allDay: true, start: '2026-10-26', end: '2026-10-26' })
    expect(show(between(days, '2026-10-19', '2026-10-27'))).toEqual(['2026-10-19..2026-10-19 Class', '2026-10-26..2026-10-26 Class'])
  })
  describe('this and all following', () => {
    /** Both parts, as they show on the calendar. */
    const split = (ics: string, day: string, f: Partial<EventForm> = {}, to = '2026-11-20') => {
      const o = between(ics, day, addDays(day, 1))[0]!
      const before = formOf(o)
      const { old, next } = splitEvent(o, before, { ...before, ...f }, 'u2')
      expect(next).not.toContain('UID:u1')
      return { old, next, shown: [show(between(old, '2026-10-01', to)), show(between(next, '2026-10-01', to))] }
    }
    it('ends the series and begins a new one, also across the change of the clock', () => {
      const { old, shown } = split(weekly, '2026-11-02', { title: 'Lab', start: '2026-11-03T14:00', end: '2026-11-03T16:00' })
      expect(shown).toEqual([['2026-10-19T10:00-11:00 Class', '2026-10-26T10:00-11:00 Class'], ['2026-11-03T14:00-16:00 Lab', '2026-11-10T14:00-16:00 Lab', '2026-11-17T14:00-16:00 Lab']])
      expect(old).toContain('UNTIL=20261101T225959Z')
    })
    it('keeps the number of repetitions, special rules and what was changed before', () => {
      const special = weekly.replace('FREQ=WEEKLY', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=5')
      const all = show(between(special, '2026-10-01', '2026-12-31'))
      expect(all).toHaveLength(5)
      const { shown, next } = split(special, '2026-10-21', { location: 'B12' }, '2026-12-31')
      expect(shown.flat()).toEqual(all)
      expect(next).toContain('COUNT=4')
      // One removed and one moved, on both sides.
      let ics = weekly
      for (const day of ['2026-10-26', '2026-11-16']) ics = removeEvent(between(ics, day, addDays(day, 1))[0]!, 'one')!
      ics = change(ics, '2026-10-19', { title: 'Before' }, 'one')
      ics = change(ics, '2026-11-09', { title: 'After' }, 'one')
      expect(split(ics, '2026-11-02', { location: 'B12' }, '2026-11-25').shown).toEqual([['2026-10-19T10:00-11:00 Before'], ['2026-11-02T10:00-11:00 Class', '2026-11-09T10:00-11:00 After', '2026-11-23T10:00-11:00 Class']])
    })
    it('starts at one that was moved on its own', () => {
      const ics = change(weekly, '2026-10-26', { start: '2026-10-27T09:00', end: '2026-10-27T10:00' }, 'one')
      expect(split(ics, '2026-10-27', { title: 'New' }).shown[1]!.slice(0, 2)).toEqual(['2026-10-27T09:00-10:00 New', '2026-11-02T10:00-11:00 New'])
      expect(split(ics, '2026-10-27', { start: '2026-10-27T11:00', end: '2026-10-27T12:00' }).shown[1]!.slice(0, 2)).toEqual(['2026-10-27T11:00-12:00 Class', '2026-11-02T12:00-13:00 Class'])
    })
    it('works for whole days, another rhythm and an end', () => {
      const days = wrap('DTSTART;VALUE=DATE:20261019\nDTEND;VALUE=DATE:20261020\nRRULE:FREQ=WEEKLY\nSUMMARY:Bins')
      const { old, shown } = split(days, '2026-11-02', { repeat: 'DAILY', until: '2026-11-03' })
      expect(old).toMatch(/UNTIL=20261101\r/)
      expect(shown).toEqual([['2026-10-19..2026-10-19 Bins', '2026-10-26..2026-10-26 Bins'], ['2026-11-02..2026-11-02 Bins', '2026-11-03..2026-11-03 Bins']])
      expect(split(weekly, '2026-11-02', { repeat: 'none' }).shown[1]).toEqual(['2026-11-02T10:00-11:00 Class'])
    })
    it('deletes from a day on, and knows when that is everything', () => {
      expect(show(between(removeEvent(between(weekly, '2026-11-02', '2026-11-03')[0]!, 'following')!, ...range))).toEqual(['2026-10-19T10:00-11:00 Class', '2026-10-26T10:00-11:00 Class'])
      const first = between(weekly, '2026-10-19', '2026-10-20')[0]!
      expect(isFirst(first)).toBe(true)
      expect(removeEvent(first, 'following')).toBeNull()
      const second = between(removeEvent(first, 'one')!, '2026-10-26', '2026-10-27')[0]!
      expect(isFirst(second)).toBe(true)
      expect(isFirst(between(weekly, '2026-10-26', '2026-10-27')[0]!)).toBe(false)
    })
    it('refuses a day that was added outside of the rule', () => {
      const ics = weekly.replace('SUMMARY', 'RDATE;TZID=Europe/Berlin:20261029T100000\r\nSUMMARY')
      expect(() => split(ics, '2026-10-29')).toThrow(/does not follow the rule/)
      expect(split(ics, '2026-10-26').shown[1]!.slice(0, 2)).toEqual(['2026-10-26T10:00-11:00 Class', '2026-10-29T10:00-11:00 Class'])
    })
  })
  it('handles a single invitation to one repetition', () => {
    const ics = wrap('RECURRENCE-ID:20261225T090000Z\nDTSTART:20261225T090000Z\nDTEND:20261225T100000Z\nSUMMARY:Guest')
    const o = between(ics, '2026-12-25', '2026-12-26')[0]!
    expect(show(between(change(ics, '2026-12-25', { title: 'G2' }, 'one'), '2026-12-25', '2026-12-26'))).toEqual(['2026-12-25T10:00-11:00 G2'])
    expect(removeEvent(o, 'one')).toBeNull()
  })
})
describe('what random tests found', () => {
  it('does not bring back the repetition at which a series was cut', () => {
    const o = between(weekly, '2026-11-02', '2026-11-03')[0]!
    const { old } = splitEvent(o, formOf(o), { ...formOf(o), title: 'Lab' }, 'u2')
    expect(show(between(change(old, '2026-10-19', { start: '2026-10-19T09:30', end: '2026-10-19T10:30' }), '2026-10-01', '2026-12-01'))).toEqual(['2026-10-19T09:30-10:30 Class', '2026-10-26T09:30-10:30 Class'])
  })
  it('ends at the right time if daylight saving changes during an event', () => {
    const ics = createEvent(form({ start: '2026-10-24T18:00', end: '2026-10-25T12:00' }), 'u')
    expect(formOf(between(ics, '2026-10-24', '2026-10-26')[0]!).end).toBe('2026-10-25T12:00')
  })
  it('knows a zone that the file describes only from a later year on', () => {
    const later = createEvent(form({ start: '2028-05-01T10:00', end: '2028-05-01T11:00' }), 'u')
    const early = later.replace(/(DT(?:START|END);TZID=[^:]+:)20280501/g, '$120260201')
    expect(show(between(early, '2026-02-01', '2026-02-02'))).toEqual(['2026-02-01T10:00-11:00 T'])
    // One part of the description, or all of them, without a beginning.
    const first = early.replace(/(BEGIN:(?:STANDARD|DAYLIGHT)\r?\n(?:(?!END:)[^\n]*\n)*?)DTSTART:[^\n]*\n/, '$1')
    const every = early.replace(/(BEGIN:(?:STANDARD|DAYLIGHT)\r?\n(?:(?!END:)[^\n]*\n)*?)DTSTART:[^\n]*\n/g, '$1')
    expect([first === early, every === first]).toEqual([false, false])
    for (const broken of [first, every]) expect(show(between(broken, '2026-02-01', '2026-02-02'))).toEqual(['2026-02-01T10:00-11:00 T'])
  })
  it('renames a series although one repetition was moved behind its end', () => {
    const ics = createEvent(form({ repeat: 'DAILY', until: '2026-12-27' }), 'u')
    const moved = change(ics, '2026-12-27', { start: '2026-12-30T10:00', end: '2026-12-30T11:00' }, 'one')
    expect(show(between(change(moved, '2026-12-30', { title: 'New' }), '2026-12-25', '2027-01-05'))).toHaveLength(3)
  })
})
