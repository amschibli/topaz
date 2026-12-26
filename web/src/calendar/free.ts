/** Free time between appointments, for learning, for tasks, and to tell others when to meet. */
import type { Settings } from '../settings/schema.ts'

export interface Span { start: number; end: number }
export const MIN = 60_000
const STEP = 5 * MIN
/** Nobody begins at 17:43. */
export const roundUp = (at: number) => Math.ceil(at / STEP) * STEP
export const momentOf = (day: string, time: string) => { const [y, m, d] = day.split('-').map(Number); const [h, min] = time.split(':').map(Number); return new Date(y!, m! - 1, d, h, min).getTime() }

/** What is left between two moments, without gaps shorter than `least` minutes. */
export function gapsIn(from: number, to: number, busy: Span[], least: number): Span[] {
  const out: Span[] = []
  const add = (end: number) => { if (end > from && end - from >= least * MIN) out.push({ start: from, end }) }
  for (const b of [...busy].sort((a, c) => a.start - c.start)) {
    if (b.end <= from || b.start >= to) continue
    add(Math.min(b.start, to))
    from = Math.max(from, roundUp(b.end))
  }
  add(to)
  return out
}

export type Hours = Pick<Settings, 'freeFrom' | 'freeTo' | 'freeWeekend'>
const isWeekend = (day: string) => [0, 6].includes(new Date(day + 'T00:00:00Z').getUTCDay())
/** The free times of these days, within the hours that the user keeps for appointments and tasks. Days without any are left out. */
export const freeDays = (days: string[], busy: Span[], hours: Hours, least: number, now: number): { day: string; spans: Span[] }[] =>
  days.filter(d => hours.freeWeekend || !isWeekend(d))
    .map(day => ({ day, spans: gapsIn(Math.max(momentOf(day, hours.freeFrom), roundUp(now)), momentOf(day, hours.freeTo), busy, least) }))
    .filter(d => d.spans.length)
