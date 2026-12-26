import { expect, it } from 'vitest'
import { clashes, lanes, lengthText, timeline, upNext } from '../src/calendar/day.ts'
import { freeDays, gapsIn } from '../src/calendar/free.ts'
import { asNewLine, eventNotes, kindOf, meetingText, movedAway, openLines, writingPlace } from '../src/calendar/lessons.ts'
import { clean } from '../src/settings/schema.ts'

const at = (h: number, m = 0, d = 28) => new Date(2026, 11, d, h, m)
const event = (key: string, from: [number, number?], to: [number, number?], more = {}) => ({ key, start: at(...from), end: at(...to), allDay: false, cancelled: false, free: false, ...more })
const time = (n: number) => (n === Infinity ? '…' : new Date(n).toTimeString().slice(0, 5))
const rows = (list: ReturnType<typeof timeline<ReturnType<typeof event>>>) => list.map(r => (r.event ? r.event.key : `(${time(r.gap.start)}-${time(r.gap.end)}${r.last ? ' last' : ''})`)).join(' ')

it('finds what overlaps, but not what only touches or takes no time', () => {
  const list = [event('a', [9], [10]), event('b', [9, 30], [11]), event('c', [10], [10, 30]), event('d', [11], [12]), event('free', [9], [12], { free: true }), event('off', [9], [12], { cancelled: true })]
  const found = clashes(list)
  expect([...found].map(([k, v]) => `${k}:${v.map(x => x.key).join('')}`).sort()).toEqual(['a:b', 'b:ac', 'c:b'])
})
it('puts events at the same time next to each other', () => {
  const span = (a: number, b: number) => ({ start: a, end: b })
  expect(lanes([span(9, 10), span(9, 11), span(10, 11), span(11, 12)])).toEqual([{ lane: 1, of: 2 }, { lane: 0, of: 2 }, { lane: 1, of: 2 }, { lane: 0, of: 1 }])
  expect(lanes([])).toEqual([])
})
it('shows the free time between events, from now on', () => {
  const list = [event('b', [10], [11, 30]), event('a', [8], [9, 45]), event('c', [14], [15]), event('day', [0], [24], { allDay: true })]
  expect(rows(timeline(list, at(6, 0, 27).getTime()))).toBe('a (09:45-10:00) b (11:30-14:00) c (15:00-… last)')
  expect(rows(timeline(list, at(12, 10).getTime()))).toBe('a b (12:10-14:00) c (15:00-… last)')
  expect(rows(timeline(list, at(7).getTime()))).toBe('(07:00-08:00) a (09:45-10:00) b (11:30-14:00) c (15:00-… last)')
  expect(rows(timeline(list, at(20).getTime()))).toBe('a b c (20:00-… last)')
  // An event that is marked as free does not end the free time.
  expect(rows(timeline([event('a', [8], [9]), event('x', [10], [11], { free: true }), event('c', [12], [13])], 0))).toBe('a (09:00-12:00) x c (13:00-… last)')
  expect(timeline([], 0)).toEqual([])
})
it('knows what goes on and what is next', () => {
  const list = [event('b', [10], [11]), event('a', [8], [10, 15]), event('off', [10, 20], [10, 30], { cancelled: true })]
  const up = (h: number, m = 0) => { const { current, next } = upNext(list, at(h, m).getTime()); return [current?.key, next?.key] }
  expect([up(7), up(9), up(10, 5), up(12)]).toEqual([[undefined, 'a'], ['a', 'b'], ['b', undefined], [undefined, undefined]])
  expect([lengthText(105 * 60_000), lengthText(120 * 60_000), lengthText(25 * 60_000), lengthText(0)]).toEqual(['1 h 45 min', '2 h', '25 min', '0 min'])
})
it('finds free time within the hours for it', () => {
  const hours = { freeFrom: '08:00', freeTo: '18:00', freeWeekend: false }
  const busy = [{ start: at(9).getTime(), end: at(9, 32).getTime() }, { start: at(17, 40).getTime(), end: at(20).getTime() }]
  const show = (list: ReturnType<typeof freeDays>) => list.map(d => `${d.day}: ${d.spans.map(s => `${time(s.start)}-${time(s.end)}`).join(' ')}`)
  expect(show(freeDays(['2026-12-27', '2026-12-28', '2026-12-29'], busy, hours, 30, at(8, 41).getTime()))).toEqual(['2026-12-28: 09:35-17:40', '2026-12-29: 08:00-18:00'])
  expect(show(freeDays(['2026-12-27'], [], { ...hours, freeWeekend: true }, 30, 0))).toEqual(['2026-12-27: 08:00-18:00'])
  expect(gapsIn(0, 100, [{ start: 0, end: 100 }], 0)).toEqual([])
})

const formats = { dateFormat: 'YYYY-MM-DD', timeFormat: 'HH:mm' }
const team = { title: 'Team', firstDay: '2026-12-29', allDay: false, start: at(9, 0, 29), end: at(10, 0, 29), location: 'Room 4', description: 'Budget\nHiring', people: ['Ana', 'Ben Ott'] }
it('makes notes for meetings with participants, agenda, decisions and the open tasks', () => {
  const text = meetingText(team, 'Meetings/Team/2026-12-29 Team.md', '2026-12-22 Team', ['- [ ] Ask Ben 📅 2027-01-02'], null, formats)
  expect(text).toBe('---\nsubject: Team\ndate: 2026-12-29\ntime: 09:00 – 10:00\nplace: Room 4\nparticipants:\n  - Ana\n  - Ben Ott\n---\n\nLast time: [[2026-12-22 Team]]\n\n## Agenda\n\n> Budget\n> Hiring\n\n## Notes\n\n\n\n## Decisions\n\n- \n\n## Tasks\n\n- [ ] Ask Ben 📅 2027-01-02\n')
  expect(text.slice(writingPlace(text))).toMatch(/^\n\n## Decisions/)
  expect(meetingText({ ...team, people: [], description: '' }, 'x.md', null, [], null, formats)).toContain('## Agenda\n\n- \n\n## Notes')
  const own = meetingText(team, 'x.md', null, ['- [ ] A'], '# {{subject}}\nWith {{participants}}\n', formats)
  expect(own).toContain('# Team\nWith Ana, Ben Ott\n\n- [ ] A\n')
  expect(meetingText(team, 'x.md', null, ['- [ ] A'], '{{tasks}}\n---', formats)).toMatch(/---\n- \[ \] A\n---$/)
})
it('takes open tasks along and leaves a trace in the old note', () => {
  const old = { path: 'o.md', text: '# T\n- [x] Done\n  - [ ] Child 📅 2026-12-30\n> 1. [ ] Quoted\n```\n- [ ] code\n```\n' }
  const open = openLines(old)
  expect(open.map(asNewLine)).toEqual(['- [ ] Child 📅 2026-12-30', '- [ ] Quoted'])
  const text = movedAway(old.text, open, '2026-12-29 Team')
  expect(text).toBe('# T\n- [x] Done\n  - [-] Child 📅 2026-12-30 → [[2026-12-29 Team]]\n> 1. [-] Quoted → [[2026-12-29 Team]]\n```\n- [ ] code\n```\n')
  expect(openLines({ path: 'o.md', text })).toEqual([])
})
it('tells lessons from meetings', () => {
  const o = (guests: boolean) => ({ guests, file: { calendar: '3/work' } }) as Parameters<typeof kindOf>[0]
  expect([kindOf(o(false), {}), kindOf(o(true), {}), kindOf(o(true), { '3/work': 'lesson' })]).toEqual(['lesson', 'meeting', 'lesson'])
  const note = (path: string, text: string) => ({ path, text })
  const list = eventNotes([
    note('Lessons/Physics/2026-12-28 Physics.md', '---\nsubject: Physics\ntime: 10:00 – 11:30\n---\n\nForce is mass times acceleration, and it has a direction.\n'),
    note('Lessons/Maths/2026-12-28 Maths.md', '---\nsubject: Maths\ntime: 08:00 – 09:45\n---\n\nLast time: [[2026-12-21 Maths]]\n\n> Bring the book, page 12 and everything else\n'),
    note('Meetings/Team/2026-12-28 Team.md', '---\nsubject: Team\nparticipants:\n  - Ana\n---\n'),
    note('2026-12-28.md', 'Daily'), note('2026-12-28 Idea.md', 'No subject'), note('Lessons/Maths/2026-12-27 Maths.md', '---\nsubject: Maths\n---\n'),
  ], '2026-12-28')
  expect(list.map(n => [n.subject, n.kind, n.until, n.written])).toEqual([['Team', 'meeting', '', false], ['Maths', 'lesson', '09:45', false], ['Physics', 'lesson', '11:30', true]])
})
it('takes over only sensible choices for calendars', () => {
  expect(clean({ eventReminders: { personal: 10 }, noteKinds: { a: 'meeting' } })).toEqual({ eventReminders: { personal: 10 }, noteKinds: { a: 'meeting' } })
  expect(clean({ eventReminders: { personal: -1 }, noteKinds: { a: 'x' } })).toEqual({})
  expect(clean({ eventReminders: [], noteKinds: null, keys: [] })).toEqual({})
})
