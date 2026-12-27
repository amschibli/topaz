/**
 * Scheduling of the Obsidian Spaced Repetition plugin (its SM-2 variant).
 * Adapted from https://github.com/st3v3nmw/obsidian-spaced-repetition, MIT License,
 * Copyright (c) 2021 - 2024 Stephen Mwangi.
 */
import { t } from '../i18n.ts'
import type { CardSettings } from './settings.ts'

export type Rating = 'again' | 'hard' | 'good' | 'easy'
/** What FSRS knows about a card. `at` is the exact time when it is due. */
export interface FsrsState { at: string; stability: number; difficulty: number; state: number; reps: number; lapses: number; steps: number; last: string | null }
/** With FSRS, `ease` stands for the difficulty, so that everything else can go on with it. */
export interface Schedule { due: string; interval: number; ease: number; fsrs?: FsrsState }

/** "2026-12-25" in local time. Before `startOfDay` it is still yesterday. */
export function today(startOfDay = '00:00:00', now = new Date()): string {
  const [h = 0, m = 0, s = 0] = startOfDay.split(':').map(Number)
  const d = new Date(now)
  if (d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds() < h * 3600 + m * 60 + s) d.setDate(d.getDate() - 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export const addDays = (day: string, n: number) => new Date(Date.parse(day) + Math.round(n) * 86_400_000).toISOString().slice(0, 10)
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)

/** How many cards are due in n days. Used to spread the load. */
export type Histogram = Map<number, number>

function leastUsed(h: Histogram, original: number, fuzz: number): number {
  if (!h.has(original)) return original
  let best = original
  for (let i = 1; i <= fuzz; i++) {
    for (const ivl of [original - i, original + i]) {
      if (!h.has(ivl)) return ivl
      if (h.get(ivl)! < h.get(best)!) best = ivl
    }
  }
  return best
}

export function calculate(rating: Rating, oldInterval: number, ease: number, s: CardSettings, histogram: Histogram): { interval: number; ease: number } {
  // The plugin has a bonus for overdue cards, but for cards read from notes it always comes out as 0 days.
  let interval = Math.max(1, oldInterval)
  if (rating === 'easy') {
    ease += 20
    interval = ((interval * ease) / 100) * s.easyBonus
  } else if (rating === 'good') {
    interval = (interval * ease) / 100
  } else {
    ease = Math.max(130, ease - 20)
    interval = rating === 'hard' ? Math.max(1, interval * s.lapsesIntervalChange) : 0
  }
  if (s.loadBalance) {
    interval = Math.round(interval)
    if (interval > 7) {
      const fuzz = interval <= 21 ? 1 : interval <= 180 ? Math.min(3, Math.floor(interval * 0.05)) : Math.min(7, Math.floor(interval * 0.025))
      interval = leastUsed(histogram, interval, fuzz)
    }
  }
  interval = Math.round(Math.min(interval, s.maximumInterval) * 10) / 10
  return { interval, ease }
}

/** Starting ease of a new card: cards in the same note pull it towards their average. */
export function initialEase(eases: number[], noteEase: number | null, s: CardSettings): number {
  let avg = 0
  if (eases.length) {
    const weight = Math.min(1, Math.log(eases.length + 0.5) / Math.log(64))
    avg = (eases.reduce((a, b) => a + b, 0) / eases.length) * weight + s.baseEase * (1 - weight)
  }
  const ease = avg && noteEase ? (avg + noteEase) / 2 : avg || noteEase
  return ease ? Math.round(ease) : s.baseEase
}

/** When a card comes again, for the buttons. */
export function waitText(s: Schedule, now = Date.now()): string {
  const minutes = s.fsrs && s.interval < 1 ? Math.round((Date.parse(s.fsrs.at) - now) / 60_000) : 0
  return minutes > 0 && minutes < 60 ? t`${minutes} min` : intervalText(s.interval)
}
export function intervalText(days: number): string {
  if (days === 0) return t`today`
  const months = Math.round(days / 3.04375) / 10
  const years = Math.round(days / 36.525) / 10
  return months < 1 ? t`${days} d` : years < 1 ? t`${months} mo` : t`${years} y`
}
