/** Spreads what there is to learn over the free time of the next seven days. */
import { inDeck } from '../cards/deck.ts'
import type { Question } from '../cards/parse.ts'
import { addDays } from '../cards/schedule.ts'
import type { DayCounts } from '../api.ts'
import type { Settings } from '../settings/schema.ts'
import { gapsIn, MIN, momentOf, roundUp, type Span } from '../calendar/free.ts'
import { isQuietDay, type Quiet } from '../reminders/quiet.ts'
import { progressOf, type ExamStart, type Plan } from './plans.ts'

export const DAYS = 7
/** After this time, there is a break. */
const BLOCK = 50
const BREAK = 10
/** Shorter gaps between two appointments are left alone. */
const GAP = 15

/** `to` is the deck of an exam, or the path of a note. `count` is a number of cards. */
export interface Work { kind: 'cards' | 'exam' | 'test' | 'note'; name: string; to: string; count: number; minutes: number }
export interface Session extends Span { work: Work[] }
export interface PlanDay { day: string; free: number; sessions: Session[] }
export interface Week { days: PlanDay[]; /** What found no place. */ left: Work[] }
export type StudyTimes = Pick<Settings, 'studyFrom' | 'studyTo' | 'studyWeekendFrom' | 'studyWeekendTo' | 'studyMinutes'> & Quiet

/** Days without anything to learn in one row, so that the others stand out. */
export function rowsOf(days: PlanDay[]): PlanDay[][] {
  const rows: PlanDay[][] = []
  for (const d of days) {
    const before = rows.at(-1)?.at(-1)
    if (before && !before.sessions.length && !d.sessions.length && !!before.free === !!d.free) rows.at(-1)!.push(d)
    else rows.push([d])
  }
  return rows
}

/** How long an answer takes this person. */
export function secondsPerCard(counts: DayCounts): number {
  let n = 0, seconds = 0
  for (const [count, , time] of Object.values(counts)) if (time) { n += count; seconds += time }
  return n < 20 ? 10 : Math.max(4, Math.min(60, seconds / n))
}

export interface Todo { cards: number[]; exams: { plan: Plan; cards: number; /** The last day to learn something new, counted from today. */ last: number; days: number }[]; notes: { day: number; path: string; words: number }[]; seconds: number }
/** What the next days ask for, if everything goes to plan. */
export function todoOf(questions: Question[], plans: Plan[], notes: { path: string; due: string | null; words: number }[], today: string, seconds: number, start?: ExamStart): Todo {
  const index = new Map(Array.from({ length: DAYS }, (_, i) => [addDays(today, i), i]))
  const cards = Array<number>(DAYS).fill(0)
  for (const q of questions) for (const c of q.cards) {
    if (c.locked || !c.schedule) continue
    const i = c.schedule.due <= today ? 0 : index.get(c.schedule.due)
    if (i !== undefined) cards[i]!++
  }
  const seen = new Set<string>()
  const exams = plans.filter(p => p.date >= today && questions.some(q => inDeck(q, p.deck))).sort((a, b) => a.date.localeCompare(b.date)).flatMap(plan => {
    const p = progressOf(plan, questions, today, start)
    // Two exams about the same cards need them only once.
    const twice = seen.has(plan.deck)
    seen.add(plan.deck)
    const last = Math.max(0, p.days - 3)
    return [{ plan, last: Math.min(DAYS - 1, last), days: p.days, cards: twice || !p.days ? 0 : Math.min(p.fresh, p.left + p.perDay * Math.min(DAYS - 1, last)) }]
  })
  return { cards, exams, seconds, notes: notes.flatMap(n => { const day = !n.due || n.due <= today ? 0 : index.get(n.due); return day === undefined ? [] : [{ day, path: n.path, words: n.words }] }) }
}

/** The free parts of a day, within the times for learning and between the appointments. */
export function freeTime(day: string, busy: Span[], times: StudyTimes, now: number): Span[] {
  if (isQuietDay(day, times)) return []
  const weekend = [0, 6].includes(new Date(day + 'T00:00:00Z').getUTCDay())
  const from = Math.max(momentOf(day, weekend ? times.studyWeekendFrom : times.studyFrom), roundUp(now))
  return gapsIn(from, momentOf(day, weekend ? times.studyWeekendTo : times.studyTo), busy, GAP)
}
/** Minutes to learn in a free part, without the breaks. */
const roomIn = (s: Span) => { const n = Math.floor((s.end - s.start) / MIN); return Math.floor(n / (BLOCK + BREAK)) * BLOCK + Math.min(BLOCK, n % (BLOCK + BREAK)) }

export function planWeek(todo: Todo, busy: Span[], times: StudyTimes, today: string, now: number): Week {
  const free = Array.from({ length: DAYS }, (_, i) => freeTime(addDays(today, i), busy, times, now))
  const room = free.map(f => Math.min(Number(times.studyMinutes) || 60, f.reduce((n, s) => n + roomIn(s), 0)))
  const spare = [...room]
  const work: Work[][] = room.map(() => [])
  const left: Work[] = []
  const put = (i: number, w: Work) => {
    spare[i]! -= w.minutes
    const same = work[i]!.find(x => x.kind === w.kind && x.to === w.to)
    if (same) { same.count += w.count; same.minutes += w.minutes } else work[i]!.push(w)
  }
  const minutes = (cards: number, seconds: number) => Math.max(1, Math.ceil(cards * seconds / 60))
  // Due cards cannot be learned earlier. What does not fit goes on to the next day.
  let rest = 0
  for (let i = 0; i < DAYS; i++) {
    rest += todo.cards[i]!
    const n = Math.min(rest, Math.floor(spare[i]! * 60 / todo.seconds))
    if (n) { put(i, { kind: 'cards', name: '', to: '', count: n, minutes: Math.min(spare[i]!, minutes(n, todo.seconds)) }); rest -= n }
  }
  if (rest) left.push({ kind: 'cards', name: '', to: '', count: rest, minutes: minutes(rest, todo.seconds) })
  // New cards take longer. They go wherever there is most time until the exam, a few at a time.
  const slow = Math.max(20, todo.seconds * 3)
  for (const e of todo.exams) {
    const base = { name: e.plan.name, to: e.plan.deck }
    const eve = e.days - 1
    if (eve >= 0 && eve < DAYS && spare[eve]! >= 20) put(eve, { kind: 'test', ...base, count: 0, minutes: 20 })
    let open = e.cards
    while (open > 0) {
      const n = Math.min(5, open)
      const need = minutes(n, slow)
      let best = -1
      for (let i = 0; i <= e.last; i++) if (spare[i]! >= need && (best < 0 || spare[i]! > spare[best]!)) best = i
      if (best < 0) break
      put(best, { kind: 'exam', ...base, count: n, minutes: need })
      open -= n
    }
    if (open) left.push({ kind: 'exam', ...base, count: open, minutes: minutes(open, slow) })
  }
  for (const n of [...todo.notes].sort((a, b) => a.day - b.day)) {
    const w: Work = { kind: 'note', name: '', to: n.path, count: 0, minutes: Math.max(3, Math.min(30, Math.ceil(n.words / 200))) }
    const i = spare.findIndex((s, d) => d >= n.day && s >= w.minutes)
    if (i < 0) left.push(w)
    else put(i, w)
  }
  return { left, days: free.map((f, i) => ({ day: addDays(today, i), free: room[i]!, sessions: sessionsOf(work[i]!, f) })) }
}

/** Puts the work of a day into its free parts, with a break after each block. */
function sessionsOf(work: Work[], free: Span[]): Session[] {
  const out: Session[] = []
  const queue = work.map(w => ({ ...w }))
  for (const f of free) {
    let from = f.start
    while (queue.length && f.end - from >= Math.min(GAP, queue[0]!.minutes) * MIN) {
      let room = Math.min(BLOCK, Math.floor((f.end - from) / MIN))
      const session: Session = { start: from, end: from, work: [] }
      while (queue.length && room > 0) {
        const w = queue[0]!
        if (w.minutes <= room) { session.work.push(w); queue.shift(); room -= w.minutes; session.end += w.minutes * MIN; continue }
        // Cards can be shared between two blocks. A note or a practice exam is better kept in one piece.
        if (!w.count && session.work.length) break
        const share = Math.max(w.count ? 1 : 0, Math.floor(w.count * room / w.minutes))
        session.work.push({ ...w, minutes: room, count: share })
        w.minutes -= room; w.count -= share
        session.end += room * MIN
        room = 0
      }
      // Nobody begins at 17:43.
      session.end = Math.min(f.end, Math.ceil(session.end / (5 * MIN)) * 5 * MIN)
      out.push(session)
      from = session.end + BREAK * MIN
    }
  }
  return out
}
