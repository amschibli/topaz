// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError, type EventFile } from '../src/api.ts'
import { isSame, KEY, Outbox } from '../src/calendar/outbox.ts'
import { calendarsOf, copiesOf, copyOf, keepCopy } from '../src/calendar/kept.ts'
import { fromCopies } from '../src/calendar/useCalendar.ts'
import { differences } from '../src/calendar/differences.ts'
import { forgetStored } from '../src/forget.ts'

const ics = (title: string, more = '') => `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:u\r\nDTSTART:20270104T090000Z\r\nDTEND:20270104T100000Z\r\nSUMMARY:${title}\r\n${more}END:VEVENT\r\nEND:VCALENDAR`
/** A calendar that takes changes only for the version it has, as the server does. */
class Fake {
  events = new Map<string, { etag: string; ics: string }>()
  online = true
  /** The next change arrives, but the answer does not. */
  loses = false
  refuses: ApiError | null = null
  silent = false
  log: string[] = []
  n = 0
  /** Something that happens while a change is on its way. */
  during: (() => void) | null = null
  put(id: string, text: string) { this.events.set(id, { etag: `v${++this.n}`, ics: text }) }
  answer() {
    this.during?.(); this.during = null
    if (this.loses) { this.loses = false; throw new ApiError(0, 'lost') }
  }
  check() { if (!this.online) throw new ApiError(0, 'offline'); if (this.refuses) throw this.refuses }
  save = async (e: { id: string; etag: string | null; ics: string }) => {
    this.check()
    if ((this.events.get(e.id)?.etag ?? null) !== e.etag) throw new ApiError(409, 'changed')
    this.put(e.id, e.ics); this.log.push('put ' + e.id); this.answer()
    return { etag: this.silent ? null : this.events.get(e.id)!.etag }
  }
  remove = async (e: { id: string; etag: string }) => {
    this.check()
    const there = this.events.get(e.id)
    if (!there) throw new ApiError(404, 'gone')
    if (there.etag !== e.etag) throw new ApiError(409, 'changed')
    this.events.delete(e.id); this.log.push('delete ' + e.id); this.answer()
    return {}
  }
  file = (id: string): EventFile => ({ calendar: 'c', id, ...this.events.get(id)! })
  titles = () => [...this.events].map(([id, e]) => `${id}: ${/SUMMARY:(.*)/.exec(e.ics)![1]}`)
}
let f: Fake, box: Outbox, db = 0
const online = (on: boolean) => { f.online = on; Object.defineProperty(navigator, 'onLine', { value: on, configurable: true }) }
const start = () => { const b = new Outbox(); b.open('db' + db); return b }
beforeEach(() => {
  f = new Fake(); db++; localStorage.clear(); online(true)
  f.put('a', ics('A')); f.put('b', ics('B'))
  vi.spyOn(api, 'saveEvent').mockImplementation(f.save)
  vi.spyOn(api, 'removeEvent').mockImplementation(f.remove)
  vi.spyOn(api, 'event').mockImplementation(async (_, id) => { f.check(); const e = f.events.get(id); return { event: e ? { ...e } : null } })
  vi.spyOn(api, 'splitEvent').mockImplementation(async (old, next) => { await f.save({ id: next.id, etag: null, ics: next.ics }); await f.save(old); return {} })
  box = start()
})
afterEach(() => { vi.restoreAllMocks(); online(true) })
const shown = () => box.over([...f.events.keys()].map(f.file)).map(e => `${e.id}: ${/SUMMARY:(.*)/.exec(e.ics)![1]}${e.waiting ? ' (waits)' : ''}`).sort()

it('says nothing of a full device if the change has arrived', async () => {
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full') })
  await box.change(f.file('a'), ics('A2'))
  expect([f.titles(), box.waiting]).toEqual([['a: A2', 'b: B'], 0])
  // What has not arrived is not there afterwards, so the user must know.
  online(false)
  await expect(box.change(f.file('b'), ics('B2'))).rejects.toThrow('no space')
  full.mockRestore()
})
describe('changes to events', () => {
  it('go out at once with a connection', async () => {
    await box.change(f.file('a'), ics('A2'))
    await box.add('c', 'n', ics('N'))
    await box.remove(f.file('b'))
    expect(f.titles()).toEqual(['a: A2', 'n: N'])
    expect([box.waiting, box.stuck]).toEqual([0, []])
    // They stay on the screen until the calendar was loaded again.
    expect(box.over([]).map(e => e.id)).toEqual(['a', 'n'])
    box.arrived(Date.now() + 1)
    expect(box.get()).toEqual([])
    expect(box.later).toBe('')
    // The user is told at once if the event has changed, because the form is still open.
    await expect(box.change({ ...f.file('a'), etag: 'old' }, ics('A3'))).rejects.toMatchObject({ status: 409 })
    expect(box.get()).toEqual([])
  })
  it('wait without a connection, also over a restart, and several become one', async () => {
    online(false)
    await box.change(f.file('a'), ics('A2'))
    await box.change(box.over([]).find(e => e.id === 'a')!, ics('A3'))
    await box.add('c', 'n', ics('N'))
    await box.add('c', 'm', ics('M'))
    await box.remove(f.file('b'))
    expect(box.later).not.toBe('')
    // Something that was never there needs no trace.
    await box.remove(box.over([]).find(e => e.id === 'm')!)
    expect(shown()).toEqual(['a: A3 (waits)', 'n: N (waits)'])
    expect(f.titles()).toEqual(['a: A', 'b: B'])
    box = start()
    expect(shown()).toEqual(['a: A3 (waits)', 'n: N (waits)'])
    expect(box.waiting).toBe(3)
    online(true)
    await box.flush()
    expect(f.log).toEqual(['put a', 'put n', 'delete b'])
    expect(f.titles()).toEqual(['a: A3', 'n: N'])
    expect(box.waiting).toBe(0)
    // It is shown until the calendar was loaded again, also over older data.
    expect(box.over([{ calendar: 'c', id: 'b', etag: 'v2', ics: ics('B') }]).map(e => e.id)).toEqual(['a', 'n'])
    box.arrived(Date.now() + 1)
    expect(box.get()).toEqual([])
    expect(localStorage.getItem(KEY + 'db' + db)).toBeNull()
  })
  it('are not sent twice when only the answer got lost', async () => {
    f.loses = true
    await box.change(f.file('a'), ics('A2', 'SEQUENCE:1\r\n'))
    expect(box.waiting).toBe(1)
    await box.flush()
    f.loses = true
    await box.add('c', 'n', ics('N'))
    f.loses = true
    await box.remove(f.file('b'))
    await box.flush()
    expect(f.log).toEqual(['put a', 'put n', 'delete b'])
    expect([box.waiting, box.stuck]).toEqual([0, []])
  })
  it('ask when somebody else changed the event', async () => {
    online(false)
    const [a, b] = [f.file('a'), f.file('b')]
    await box.change(a, ics('Mine'))
    await box.change(b, ics('B mine'))
    f.put('a', ics('Theirs')); f.events.delete('b')
    online(true)
    await box.flush()
    expect(box.stuck.map(c => [c.id, c.other])).toEqual([['a', { etag: 'v3', ics: ics('Theirs') }], ['b', null]])
    expect(f.titles()).toEqual(['a: Theirs'])
    // Until then, the own version is shown, and nothing is sent again by itself.
    expect(shown()).toEqual(['a: Mine (waits)', 'b: B mine (waits)'])
    expect(box.later).toBe('')
    await box.flush()
    await box.keepMine(box.stuck[0]!)
    expect(f.titles()).toEqual(['a: Mine'])
    await box.keepMine(box.stuck[0]!)
    expect(f.titles()).toEqual(['a: Mine', 'b: B mine'])
  })
  it('give way, or delete what was changed in the meantime', async () => {
    online(false)
    await box.remove(f.file('a'))
    await box.remove(f.file('b'))
    f.put('a', ics('Theirs')); f.put('b', ics('B theirs'))
    online(true)
    await box.flush()
    expect(box.stuck.length).toBe(2)
    box.drop(box.stuck[0]!)
    await box.keepMine(box.stuck[0]!)
    expect(f.titles()).toEqual(['a: Theirs'])
    expect(box.waiting).toBe(0)
  })
  it('do not ask if only the version is another one', async () => {
    online(false)
    await box.change(f.file('a'), ics('A2'))
    f.put('a', ics('A').replaceAll('\r\n', '\n') + '\n')
    online(true)
    await box.flush()
    expect(f.titles()).toEqual(['b: B', 'a: A2'].sort())
    expect(box.stuck).toEqual([])
  })
  it('can go on while one is on its way, and after an answer without a version', async () => {
    online(false)
    await box.change(f.file('a'), ics('A2'))
    online(true)
    f.silent = true
    f.during = () => { online(false); void box.change(box.over([]).find(e => e.id === 'a')!, ics('A3')); online(true) }
    await box.flush()
    expect(f.titles()).toEqual(['a: A3', 'b: B'])
    // Now the version is not known. It is looked up, and must be the one from here.
    await box.change(box.over([]).find(e => e.id === 'a')!, ics('A4'))
    expect(f.titles()).toEqual(['a: A4', 'b: B'])
    f.put('a', ics('Theirs'))
    await box.change(box.over([]).find(e => e.id === 'a')!, ics('A5'))
    expect(box.stuck.map(c => c.id)).toEqual(['a'])
    expect(f.titles()).toEqual(['a: Theirs', 'b: B'])
  })
  it('stay with a reason if the calendar does not take them, and the others go on', async () => {
    online(false)
    await box.change(f.file('a'), ics('A2'))
    await box.change(f.file('b'), ics('B2'))
    online(true)
    vi.mocked(api.saveEvent).mockImplementationOnce(async () => { throw new ApiError(403, 'read only') })
    await box.flush()
    expect(box.stuck.map(c => [c.id, c.error])).toEqual([['a', 'read only']])
    expect(f.titles()).toEqual(['a: A', 'b: B2'])
    await box.keepMine(box.stuck[0]!)
    expect(f.titles()).toEqual(['a: A2', 'b: B2'])
    // A server in trouble is no answer about the event.
    online(false)
    await box.add('c', 'n', ics('N'))
    online(true)
    f.refuses = new ApiError(502, 'down')
    await box.flush()
    expect([box.stuck, box.problem, box.waiting]).toEqual([[], 'down', 1])
    f.refuses = null
    await box.flush()
    expect([box.problem, box.waiting]).toEqual(['', 0])
  })
  it('are not held up by another calendar that is in trouble or gone', async () => {
    online(false)
    await box.change({ ...f.file('a'), calendar: 'school' }, ics('A2'))
    await box.add('school', 'x', ics('X'))
    await box.change({ ...f.file('a'), calendar: 'gone' }, ics('A2'))
    await box.change(f.file('b'), ics('B2'))
    online(true)
    let asked = 0
    vi.mocked(api.saveEvent).mockImplementation(async e => {
      if (e.calendar === 'school') { asked++; throw new ApiError(502, 'down') }
      if (e.calendar === 'gone') throw new ApiError(404, 'no account')
      return f.save(e)
    })
    const look = vi.mocked(api.event).getMockImplementation()!
    vi.mocked(api.event).mockImplementation(async (c, id) => { if (c === 'gone') throw new ApiError(404, 'no account'); return look(c, id) })
    await box.flush()
    expect(f.titles()).toEqual(['a: A', 'b: B2'])
    expect([asked, box.problem]).toEqual([1, 'down'])
    expect(box.stuck.map(c => [c.calendar, c.error])).toEqual([['gone', 'no account']])
  })
  it('are gone after a logout, also for the same user', async () => {
    online(false)
    await box.change(f.file('a'), ics('A2'))
    forgetStored('db' + db)
    box.close()
    box.open('db' + db)
    expect([box.get(), box.waiting]).toEqual([[], 0])
  })
  it('find an event that is only here, or as it is now', async () => {
    online(false)
    await box.add('c', 'n', ics('N'))
    await box.remove(f.file('a'))
    expect(await box.find('c', 'n')).toMatchObject({ waiting: true, ics: ics('N') })
    expect(await box.find('c', 'a')).toBeNull()
    await expect(box.find('c', 'b')).rejects.toMatchObject({ status: 0 })
    online(true)
    expect(await box.find('c', 'b')).toEqual(f.file('b'))
  })
  it('forget everything at logout, and survive a broken list', () => {
    localStorage.setItem(KEY + 'x', '[{"calendar":"c"},null,{"calendar":"c","id":"i","etag":null,"ics":"I"}]')
    const b = new Outbox(); b.open('x')
    expect(b.get().length).toBe(1)
    localStorage.setItem(KEY + 'y', '{broken')
    const c = new Outbox(); c.open('y')
    expect(c.get()).toEqual([])
    forgetStored('x')
    expect(localStorage.getItem(KEY + 'x')).toBeNull()
  })
})
describe('a series that was cut in two', () => {
  it('goes out with the new part first', async () => {
    await box.split(f.file('a'), ics('A until'), { id: 'n', ics: ics('N') })
    expect(f.log).toEqual(['put n', 'put a'])
    online(false)
    f.log = []
    await box.split(f.file('b'), ics('B until'), { id: 'm', ics: ics('M') })
    await box.split(box.over([]).find(e => e.id === 'm')!, ics('M until'), { id: 'o', ics: ics('O') })
    online(true)
    await box.flush()
    expect(f.log).toEqual(['put o', 'put m', 'put b'])
    expect(f.titles()).toEqual(['n: N', 'a: A until', 'o: O', 'm: M until', 'b: B until'].sort((x, y) => f.titles().indexOf(x) - f.titles().indexOf(y)))
    expect(box.waiting).toBe(0)
  })
  it('stays whole if the first part was changed elsewhere', async () => {
    online(false)
    await box.split(f.file('a'), ics('A until'), { id: 'n', ics: ics('N') })
    f.put('a', ics('Theirs'))
    online(true)
    await box.flush()
    expect(f.titles().sort()).toEqual(['a: Theirs', 'b: B'])
    expect(box.stuck.map(c => c.id)).toEqual(['a'])
    // Without the first part, there is no second one.
    box.drop(box.stuck[0]!)
    expect(box.get()).toEqual([])
    online(false)
    await box.split(f.file('a'), ics('A until'), { id: 'n', ics: ics('N') })
    f.put('a', ics('Again'))
    online(true)
    await box.flush()
    await box.keepMine(box.stuck[0]!)
    expect(f.titles().sort()).toEqual(['a: A until', 'b: B', 'n: N'])
  })
})
it('knows its own changes again', () => {
  expect(isSame(ics('A', 'SEQUENCE:1\r\n'), ics('A', 'SEQUENCE:1\r\nATTENDEE;SCHEDULE-STATUS=1.1:x\r\n'))).toBe(true)
  expect(isSame(ics('A', 'SEQUENCE:1\r\n'), ics('A', 'SEQUENCE:2\r\n'))).toBe(false)
  expect(isSame(ics('A long title'), ics('A long title').replace('long title', 'long\r\n  title'))).toBe(true)
})
it('reads the calendar from any copy that has the days', () => {
  const data = (x: string) => ({ calendars: [{ id: x }], events: [{ id: x }], failed: [] }) as never
  vi.spyOn(Date, 'now').mockReturnValueOnce(1).mockReturnValueOnce(2)
  keepCopy('topaz-today:db', '2026-12-26 2026-12-28', data('old'))
  keepCopy('topaz-ahead:db', '2026-12-11 2027-01-31', data('new'))
  expect(copyOf('db', '2026-12-26', '2026-12-27')!.events).toEqual([{ id: 'new' }])
  expect(copyOf('db', '2026-12-26', '2027-02-02')).toBeNull()
  expect(copyOf('other', '2026-12-26', '2026-12-27')).toBeNull()
  expect(calendarsOf('db')).toEqual({ calendars: [{ id: 'new' }], events: [], failed: [] })
  localStorage.setItem('topaz-week:db', '{"range":3}')
  expect(copyOf('db', '2026-12-26', '2026-12-27')!.events).toEqual([{ id: 'new' }])
})
it('puts the copies of several pages together', () => {
  const on = (id: string, day: number) => ({ calendar: 'c', id, etag: '', ics: ics(id).replaceAll('20270104', '202701' + String(day).padStart(2, '0')) })
  let now = 0
  vi.spyOn(Date, 'now').mockImplementation(() => ++now)
  const keep = (key: string, range: string, events: unknown[], failed: string[] = [], calendars = [{ id: 'c' }]) => keepCopy(`topaz-${key}:db`, range, { calendars, events, failed } as never)
  const known = (from: string, to: string) => { const k = fromCopies(copiesOf('db', from, to), from, to); return k && [k.whole, ...k.data.events.map(e => e.id).sort()] }
  expect(known('2027-01-01', '2027-02-01')).toBeNull()
  keep('week', '2027-01-08 2027-01-15', [on('older', 9)])
  keep('calendar', '2027-01-01 2027-02-01', [on('gone', 5), on('stays', 6), on('late', 20)])
  keep('today', '2027-01-05 2027-01-07', [on('stays', 6), on('new', 5)])
  // The newer copy knows its two days better, and says nothing about the others. What is older than the whole month counts no more.
  expect(known('2027-01-01', '2027-02-01')).toEqual([true, 'late', 'new', 'stays'])
  // A month that was never opened: better a part than nothing.
  keep('ahead', '2027-01-12 2027-02-20', [on('late', 20)])
  expect(known('2027-02-01', '2027-03-01')).toEqual([false, 'late'])
  expect(known('2027-04-01', '2027-05-01')).toBeNull()
  // One server does not answer. That does not mean that its events are gone.
  keep('today', '2027-01-05 2027-01-07', [], ['School'], [])
  expect(known('2027-01-05', '2027-01-07')).toEqual([true, 'new', 'stays'])
  expect(calendarsOf('db')!.calendars).toEqual([{ id: 'c' }])
})
it('says what two versions have different', () => {
  const zone = process.env.TZ
  process.env.TZ = 'UTC'
  try {
    const show = (a: string, b: string) => differences(a, b).map(d => `${d.what}: ${d.mine} | ${d.other}`)
    expect(show(ics('A'), ics('B', 'LOCATION:Room 2\r\n'))).toEqual(['Title: A | B', 'Place: – | Room 2'])
    expect(show(ics('A'), ics('A', 'X-OTHER:1\r\n'))).toEqual([])
    expect(show(ics('A').replace('T100000Z', 'T110000Z'), ics('A'))[0]).toMatch(/^When: .*2027.* – .* \| .*2027/)
    const series = ics('A', 'RRULE:FREQ=WEEKLY\r\n')
    const moved = series.replace('END:VCALENDAR', 'BEGIN:VEVENT\r\nUID:u\r\nRECURRENCE-ID:20270111T090000Z\r\nDTSTART:20270112T090000Z\r\nDTEND:20270112T100000Z\r\nSUMMARY:A\r\nEND:VEVENT\r\nEND:VCALENDAR')
    expect(show(moved, series)[0]).toMatch(/^.*\b11\b.*: When: A, .*\b12\b.* \| like the others$/)
    expect(show(series, ics('A', 'RRULE:FREQ=WEEKLY\r\nEXDATE:20270118T090000Z\r\n'))).toEqual(['Repeats: every week | every week, without 2027-01-18'])
  } finally { process.env.TZ = zone }
})
