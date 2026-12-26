import { inDeck } from '../cards/deck.ts'
import type { Question } from '../cards/parse.ts'
import { daysBetween } from '../cards/schedule.ts'
import { MATURE } from '../cards/stats.ts'

/** An exam, and the cards to know by then. An empty deck means all cards. */
export interface Plan { name: string; date: string; deck: string }
export const isPlan = (v: unknown): v is Plan => {
  const p = v as Plan | null
  return !!p && typeof p === 'object' && typeof p.name === 'string' && typeof p.deck === 'string' && typeof p.date === 'string' && /^\d{4}-\d\d-\d\d$/.test(p.date) && !Number.isNaN(Date.parse(p.date))
}

export interface Progress {
  days: number; total: number; due: number
  fresh: number; learning: number; solid: number
  /** New cards to learn each day, so that the last two days are free for repeating. */
  perDay: number
  /** Those of today that are still left. */
  left: number
}
/** New cards of each deck with an exam when the day began. */
export interface ExamStart { day: string; fresh: Record<string, number> }
export const isExamStart = (v: unknown): v is ExamStart => {
  const s = v as ExamStart | null
  return !!s && typeof s === 'object' && typeof s.day === 'string' && !!s.fresh && typeof s.fresh === 'object' && !Array.isArray(s.fresh) && Object.values(s.fresh).every(n => typeof n === 'number')
}
export function progressOf(p: Plan, questions: Question[], today: string, start?: ExamStart): Progress {
  const r: Progress = { days: daysBetween(today, p.date), total: 0, due: 0, fresh: 0, learning: 0, solid: 0, perDay: 0, left: 0 }
  for (const q of questions) {
    if (!inDeck(q, p.deck)) continue
    for (const c of q.cards) {
      if (c.locked) continue
      r.total++
      if (!c.schedule) { r.fresh++; continue }
      if (c.schedule.due <= today) r.due++
      // Such a card is not even asked again before the exam, or sits well anyway.
      if ((c.schedule.due > p.date && r.days >= 0) || c.schedule.interval >= MATURE) r.solid++
      else r.learning++
    }
  }
  if (r.days >= 0) {
    const before = start?.day === today && Object.hasOwn(start.fresh, p.deck) ? start.fresh[p.deck]! : 0
    const learned = Math.max(0, before - r.fresh)
    r.perDay = Math.ceil((r.fresh + learned) / Math.max(1, r.days - 2))
    r.left = Math.min(r.fresh, Math.max(0, r.perDay - learned))
  }
  return r
}
/** What to note for today, or null if everything is there already. */
export function startOfDay(plans: Plan[], questions: Question[], today: string, old: ExamStart): ExamStart | null {
  const fresh = old.day === today ? old.fresh : {}
  const missing = plans.filter(p => p.date >= today && !Object.hasOwn(fresh, p.deck))
  return missing.length ? { day: today, fresh: { ...fresh, ...Object.fromEntries(missing.map(p => [p.deck, progressOf(p, questions, today).fresh])) } } : null
}
/** New cards for one session of a deck with an exam ahead, or null without one. When today is done, there is another portion for those who want more. */
export function planLimit(plans: Plan[], deck: string, questions: Question[], today: string, start?: ExamStart): number | null {
  const limits = plans.filter(p => p.deck === deck && p.date >= today).map(p => progressOf(p, questions, today, start)).map(p => (p.left || p.due ? p.left : p.perDay))
  return limits.length ? Math.max(...limits) : null
}
