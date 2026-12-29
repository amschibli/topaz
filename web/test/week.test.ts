import { describe, expect, it } from 'vitest'
import { DEFAULTS } from '../src/settings/schema.ts'
import { freeTime, planWeek, secondsPerCard, type StudyTimes, type Todo, rowsOf } from '../src/learn/week.ts'

// A Monday.
const TODAY = '2026-11-02'
const time = (h: number, m = 0, d = 2) => new Date(2026, 10, d, h, m).getTime()
const times: StudyTimes = { ...DEFAULTS, studyFrom: '17:00', studyTo: '21:00', studyWeekendFrom: '10:00', studyWeekendTo: '18:00', studyMinutes: '60', quietDays: 'none', holidays: [] }
const todo = (t: Partial<Todo>): Todo => ({ cards: [0, 0, 0, 0, 0, 0, 0], exams: [], notes: [], seconds: 10, ...t })
const clock = (n: number) => { const d = new Date(n); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` }
const NOW = time(8)

describe('the week plan', () => {
  it('finds free time between appointments', () => {
    const busy = [{ start: time(17, 30), end: time(18, 12) }, { start: time(20, 50), end: time(23) }, { start: time(9), end: time(12) }]
    expect(freeTime(TODAY, busy, times, NOW).map(s => [clock(s.start), clock(s.end)])).toEqual([['17:00', '17:30'], ['18:15', '20:50']])
    expect(freeTime(TODAY, [], times, time(19, 3)).map(s => clock(s.start))).toEqual(['19:05'])
    expect(freeTime(TODAY, [{ start: time(16), end: time(22) }], times, NOW)).toEqual([])
    expect(freeTime('2026-11-07', [], times, NOW).map(s => clock(s.start))).toEqual(['10:00'])
    expect(freeTime('2026-11-07', [], { ...times, quietDays: 'weekend' }, NOW)).toEqual([])
  })
  it('puts due cards on their day, and the rest on the next free one', () => {
    // 90 minutes of cards today, but only 60 are wanted.
    const w = planWeek(todo({ cards: [540, 0, 30, 0, 0, 0, 0] }), [], times, TODAY, NOW)
    expect(w.days.map(d => d.sessions.flatMap(s => s.work).reduce((n, x) => n + x.count, 0))).toEqual([360, 180, 30, 0, 0, 0, 0])
    // A break after 50 minutes.
    expect(w.days[0]!.sessions.map(s => [clock(s.start), clock(s.end)])).toEqual([['17:00', '17:50'], ['18:00', '18:10']])
    expect(w.left).toEqual([])
  })
  it('learns for an exam where there is time, and not on the last two days', () => {
    // Tuesday is full.
    const busy = [{ start: time(8, 0, 3), end: time(22, 0, 3) }]
    const w = planWeek(todo({ cards: [180, 0, 0, 0, 0, 0, 0], exams: [{ plan: { name: 'Biology', date: '2026-11-07', deck: 'flashcards/bio' }, cards: 60, last: 2, days: 5 }] }), busy, times, TODAY, NOW)
    const exam = w.days.map(d => d.sessions.flatMap(s => s.work).filter(x => x.kind === 'exam').reduce((n, x) => n + x.count, 0))
    expect(exam.reduce((a, b) => a + b)).toBe(60)
    expect([exam[1], exam[3], exam[4]]).toEqual([0, 0, 0])
    expect(exam[2]).toBeGreaterThan(exam[0]!)
    // The day before, one practice exam.
    expect(w.days[4]!.sessions[0]!.work).toEqual([{ kind: 'test', name: 'Biology', to: 'flashcards/bio', count: 0, minutes: 20 }])
  })
  it('says what found no place', () => {
    const w = planWeek(todo({ cards: [3000, 0, 0, 0, 0, 0, 0], notes: [{ day: 0, path: 'a.md', words: 900 }] }), [], times, TODAY, NOW)
    expect(w.left).toEqual([{ kind: 'cards', name: '', to: '', count: 480, minutes: 80 }, { kind: 'note', name: '', to: 'a.md', count: 0, minutes: 5 }])
  })
  it('never plans into an appointment, outside the times or longer than wanted', () => {
    let seed = 7
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (let round = 0; round < 200; round++) {
      const busy = Array.from({ length: 12 }, () => { const s = time(8 + Math.floor(random() * 13), Math.floor(random() * 60), 2 + Math.floor(random() * 7)); return { start: s, end: s + (10 + random() * 150) * 60_000 } })
      const t = { ...times, studyMinutes: ['30', '60', '120'][round % 3] as '60' }
      const want = todo({ cards: Array.from({ length: 7 }, () => Math.floor(random() * 200)), exams: [{ plan: { name: 'x', date: '2026-11-08', deck: 'x' }, cards: Math.floor(random() * 80), last: 3, days: 6 }], notes: [{ day: 2, path: 'n.md', words: random() * 4000 }] })
      const w = planWeek(want, busy, t, TODAY, NOW)
      const all = w.days.flatMap(d => d.sessions)
      for (const s of all) {
        expect(s.end).toBeGreaterThan(s.start)
        expect(busy.some(b => b.start < s.end && b.end > s.start)).toBe(false)
        const h = new Date(s.start).getHours()
        expect(h).toBeGreaterThanOrEqual([0, 6].includes(new Date(s.start).getDay()) ? 10 : 17)
      }
      for (const d of w.days) expect(d.sessions.flatMap(s => s.work).reduce((n, x) => n + x.minutes, 0)).toBeLessThanOrEqual(Number(t.studyMinutes))
      const count = (kind: string) => [...all.flatMap(s => s.work), ...w.left].filter(x => x.kind === kind).reduce((n, x) => n + x.count, 0)
      expect(count('cards')).toBe(want.cards.reduce((a, b) => a + b))
      expect(count('exam')).toBe(want.exams[0]!.cards)
    }
  })
  it('knows how fast someone answers', () => {
    expect(secondsPerCard({})).toBe(10)
    expect(secondsPerCard({ a: [50, 3, 400], b: [10, 0] })).toBe(8)
  })
})

it('puts days without anything to learn into one row', () => {
  const day = (day: string, free: number, sessions = 0) => ({ day, free, sessions: Array(sessions).fill({}) })
  const rows = (...days: ReturnType<typeof day>[]) => rowsOf(days).map(r => r.map(d => d.day).join(''))
  expect(rows(day('a', 60, 1), day('b', 60), day('c', 30), day('d', 60, 1), day('e', 60, 1), day('f', 60))).toEqual(['a', 'bc', 'd', 'e', 'f'])
  // No time is something else than nothing to do.
  expect(rows(day('a', 60), day('b', 0), day('c', 0), day('d', 60))).toEqual(['a', 'bc', 'd'])
})
