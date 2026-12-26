import type { DayCounts } from '../api.ts'
import type { Question } from './parse.ts'
import { addDays, daysBetween } from './schedule.ts'

export interface Stats {
  fresh: number; young: number; mature: number
  /** Cards due on each of the next days. Overdue cards count for today. */
  ahead: { day: string; count: number }[]
  behind: { day: string; count: number }[]
  /** Days in a row with reviews, up to today or yesterday. */
  streak: number
  /** Share of answers that were not "Again" in the days shown, or null without answers. */
  remembered: number | null
}
/** The usual border, also in Anki: a card seen again after three weeks or more sits well. */
export const MATURE = 21

export function statsOf(questions: Question[], counts: DayCounts, today: string, days = 30): Stats {
  const s: Stats = {
    fresh: 0, young: 0, mature: 0, streak: 0, remembered: null,
    ahead: Array.from({ length: days }, (_, i) => ({ day: addDays(today, i), count: 0 })),
    behind: Array.from({ length: days }, (_, i) => { const day = addDays(today, i - days + 1); return { day, count: counts[day]?.[0] ?? 0 } }),
  }
  for (const q of questions) for (const c of q.cards) {
    if (c.locked) continue
    if (!c.schedule) { s.fresh++; continue }
    if (c.schedule.interval >= MATURE) s.mature++
    else s.young++
    const slot = s.ahead[Math.max(0, daysBetween(today, c.schedule.due))]
    if (slot) slot.count++
  }
  const done = (day: string) => (counts[day]?.[0] ?? 0) > 0
  // A day that is not over yet does not break the row.
  for (let d = done(today) ? today : addDays(today, -1); done(d); d = addDays(d, -1)) s.streak++
  const total = s.behind.reduce((n, b) => n + b.count, 0)
  if (total) s.remembered = 1 - s.behind.reduce((n, b) => n + (counts[b.day]?.[1] ?? 0), 0) / total
  return s
}

/** A round number at or above the largest value, that can be halved. */
export function niceMax(n: number): number {
  if (n <= 2) return 2
  const p = 10 ** Math.floor(Math.log10(n))
  return [1, 2, 4, 6, 8, 10].map(x => x * p).find(x => x >= n && x % 2 === 0)!
}
