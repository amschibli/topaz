import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DEFAULTS as CARDS } from '../src/cards/settings.ts'
import { dayLines, eventHash, planEvents, type Coming } from '../src/reminders/coming.ts'
import { planReminders, type Wanted } from '../src/reminders/plan.ts'
import type { Quiet } from '../src/reminders/quiet.ts'
import { planTask, planned, taskOf } from '../src/calendar/taskTime.ts'
import { moveEvent } from '../src/calendar/changes.ts'
import { expand, type Occurrence } from '../src/calendar/events.ts'
import { tasksOf } from '../src/tasks/tasks.ts'

// What the server takes. Its types belong to another project.
const { checkReminders } = await import('../../server/src/reminders.ts' as string)

const at = (h: number, m = 0, d = 28) => new Date(2026, 11, d, h, m).getTime()
const pad = (n: number) => String(n).padStart(2, '0')
const event = (title: string, start: number, end: number, more: Partial<Coming> = {}): Coming => ({ calendar: 'school', id: title + '.ics', etag: '"1"', title, place: '', start, end, allDay: false, firstDay: `2026-12-${pad(new Date(start).getDate())}`, lastDay: `2026-12-${pad(new Date(end).getDate())}`, ...more })
const quiet: Quiet = { quietFrom: '22:00', quietTo: '06:00', quietDays: 'none', holidays: [] }
const maths = event('Maths (exam)', at(8), at(9, 45), { place: 'Room 204' })
const list = [maths, event('Lab', at(8), at(9)), event('Late', at(23), at(23, 30)), event('Trip', at(0), at(0, 0, 29), { allDay: true, lastDay: '2026-12-28' }), event('Other', at(10), at(11), { calendar: 'work' })]

it('reminds before events, once for each moment, in a form that the server takes', () => {
  const plan = planEvents(list, { school: 10 }, quiet, at(0))
  expect(plan.map(r => [new Date(r.at).toTimeString().slice(0, 5), r.title])).toEqual([['07:50', '2 events'], ['22:50', 'Late']])
  expect(plan[0]!.body).toMatch(/^Maths \(exam\) · \d+:00.* – \d+:45.* · Room 204\nLab · /)
  expect(plan[0]!.url).toBe('#event/2026-12-28/Maths%20%28exam%29')
  expect(plan[0]!.events).toEqual([{ calendar: 'school', id: 'Maths (exam).ics', etag: '"1"' }, { calendar: 'school', id: 'Lab.ics', etag: '"1"' }])
  expect(checkReminders(plan, 'events')).toEqual(plan)
  expect(planEvents(list, { school: 1440 }, quiet, at(0, 0, 27))[0]!.body).toMatch(/tomorrow, /)
  expect(planEvents(list, { school: 0 }, quiet, at(8, 1)).map(r => r.title)).toEqual(['Late'])
  expect(planEvents(list, { school: 10 }, { ...quiet, holidays: [{ name: 'Break', from: '2026-12-28', to: '2026-12-28' }] }, at(0))).toEqual([])
  expect(planEvents(list, {}, quiet, at(0))).toEqual([])
})
it('cuts a long name without breaking the address', () => {
  const [r] = planEvents([event('Ü'.repeat(80), at(8), at(9))], { school: 5 }, quiet, at(0))
  expect(checkReminders([r])).not.toBeNull()
  expect(() => decodeURIComponent(r!.url)).not.toThrow()
  expect(eventHash('2026-12-28', "Tom's ~ *big* day!")).toMatch(/^#[\w/%.-]+$/)
})

const want: Wanted = { remindTime: '07:30', remindEvening: '19:00', remindCards: true, remindExams: true, remindTasks: true, remindEvents: true, remindLessons: true, reviewDay: 'off', plans: [], examStart: { day: '', fresh: {} }, ignoreTaskFolders: '', boardTasks: true, myNames: '', ...quiet }
const plan = (w: Partial<Wanted>, lessons: string[] = []) => planReminders([], [], CARDS, { ...want, ...w }, new Date(2026, 11, 28, 6), 'Templates', { events: day => dayLines(list, day), lessons })
it('names the first event in the morning and the lessons in the evening', () => {
  const [morning, evening, ...rest] = plan({}, ['Maths', 'Physics'])
  expect(morning).toMatchObject({ tag: 'daily', url: '#home' })
  expect(morning!.body).toMatch(/^First: Maths \(exam\) at \d+:00.*, Room 204 \(4 events\)\nTrip$/)
  expect(evening).toMatchObject({ at: at(19), tag: 'evening', url: '#learn', body: 'Repeat what you learned today: Maths, Physics.' })
  expect(rest).toEqual([])
  expect(plan({ remindEvents: false, remindLessons: false }, ['Maths'])).toEqual([])
})
it('reminds of the weekly review, also without a time for the evening', () => {
  expect(plan({ reviewDay: 'friday', remindEvents: false }).map(r => [r.tag, r.at, r.url])).toEqual([['week', new Date(2027, 0, 1, 19).getTime(), '#weekly'], ['week', new Date(2027, 0, 8, 19).getTime(), '#weekly']])
  expect(plan({ reviewDay: 'sunday', remindEvening: 'off', remindEvents: false })[0]!.at).toBe(new Date(2027, 0, 3, 18).getTime())
})

// A calendar in memory, instead of the server.
let files: { calendar: string; id: string; etag: string; ics: string }[] = []
let version = 1
beforeEach(() => {
  files = []
  vi.stubGlobal('window', Object.assign(new EventTarget(), { dispatchEvent: () => true }))
  vi.stubGlobal('fetch', async (url: string, init: { method: string; body?: string }) => {
    const body = init.body ? JSON.parse(init.body) : null
    if (init.method === 'PUT') {
      const old = files.find(f => f.id === body.id)
      if ((old?.etag ?? null) !== body.etag) return Response.json({ error: 'conflict' }, { status: 409 })
      files = [...files.filter(f => f !== old), { calendar: body.calendar, id: body.id, etag: `"${++version}"`, ics: body.ics }]
      return Response.json({})
    }
    if (init.method === 'DELETE') { const u = new URL(url, 'http://x'); files = files.filter(f => f.id !== (body?.id ?? u.searchParams.get('id'))); return Response.json({}) }
    if (url.includes('/calendar/event?')) { const f = files.find(x => x.id === new URL(url, 'http://x').searchParams.get('id')); return Response.json({ event: f ? { etag: f.etag, ics: f.ics } : null }) }
    return Response.json({ calendars: [], events: files, failed: [] })
  })
})
afterEach(() => vi.unstubAllGlobals())
const all = (): Occurrence[] => files.flatMap(f => expand(f, new Date(2026, 11, 1), new Date(2027, 1, 1)))

it('gives a task a time that belongs to it, and takes it back', async () => {
  const tasks = tasksOf({ path: 'School/To do.md', text: '- [ ] Read **page 4** 📅 2026-12-30\n- [ ] Other' })
  const undo = await planTask(tasks[0]!, new Date(at(14)), new Date(at(14, 30)), 'personal')
  const [o] = all()
  expect(o).toMatchObject({ start: new Date(at(14)), end: new Date(at(14, 30)), description: 'Task from the note “To do”' })
  expect(o!.title).toMatch(/^Read .*page 4/)
  expect(taskOf(o!, tasks)).toBe(tasks[0])
  expect([...planned(tasks, all()).keys()]).toEqual([tasks[0]])
  // A new day for the task keeps its time, another text does not.
  expect(taskOf(o!, tasksOf({ path: 'x.md', text: '- [ ] Read **page 5**' }))).toBeNull()
  await undo()
  expect(files).toEqual([])
})
it('moves an event and moves it back', async () => {
  await planTask(tasksOf({ path: 'a.md', text: '- [ ] A' })[0]!, new Date(at(14)), new Date(at(15)), 'personal')
  const undo = await moveEvent(all()[0]!, new Date(at(9, 15, 29)), new Date(at(10, 15, 29)))
  expect(all().map(o => [o.start, o.end])).toEqual([[new Date(at(9, 15, 29)), new Date(at(10, 15, 29))]])
  await undo()
  expect(all()[0]!.start).toEqual(new Date(at(14)))
})
