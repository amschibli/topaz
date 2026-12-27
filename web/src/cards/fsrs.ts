/**
 * FSRS, as the Obsidian Spaced Repetition plugin uses it: the same library in the same version, and the same way of writing it down.
 * Adapted from https://github.com/st3v3nmw/obsidian-spaced-repetition, MIT License, Copyright (c) 2021 - 2024 Stephen Mwangi.
 */
import { createEmptyCard, fsrs, Rating as Grade, State, type Card, type CardInput, type FSRS } from 'ts-fsrs'
import { today, type FsrsState, type Rating, type Schedule } from './schedule.ts'
import type { CardSettings } from './settings.ts'

export const usesFsrs = (s: Pick<CardSettings, 'algorithm'>) => s.algorithm === 'FSRS'

const NUMBER = String.raw`(\d+(?:\.\d+)?(?:e-?\d+)?)`
const TIME = String.raw`(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z)`
const SEGMENT = new RegExp(`^fsrs,${TIME},${NUMBER},${NUMBER},${NUMBER},([0-3]),(\\d+),(\\d+),(\\d+),(?:${TIME}|-)$`)

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
const easeOf = (difficulty: number) => Math.round(130 + ((10 - clamp(difficulty, 1, 10)) / 9) * 240)
const difficultyOf = (ease: number) => clamp(10 - ((clamp(ease, 130, 370) - 130) / 240) * 9, 1, 10)

const scheduleOf = (interval: number, fsrs: FsrsState, startOfDay: string): Schedule => ({ due: today(startOfDay, new Date(fsrs.at)), interval, ease: easeOf(fsrs.difficulty), fsrs })

/** A schedule as it stands in a note, or null if it is something else. */
export function readFsrs(segment: string, startOfDay: string): Schedule | null {
  const m = SEGMENT.exec(segment)
  if (!m || Number.isNaN(Date.parse(m[1]!)) || (m[9] && Number.isNaN(Date.parse(m[9])))) return null
  const [interval, stability, difficulty, state, reps, lapses, steps] = m.slice(2, 9).map(Number) as [number, number, number, number, number, number, number]
  return scheduleOf(interval, { at: m[1]!, stability, difficulty, state, reps, lapses, steps, last: m[9] ?? null }, startOfDay)
}
export const writeFsrs = ({ interval, fsrs: f }: Schedule & { fsrs: FsrsState }) => `fsrs,${f.at},${interval},${f.stability},${f.difficulty},${f.state},${f.reps},${f.lapses},${f.steps},${f.last ?? '-'}`

const DAY = 86_400_000
function cardOf(s: Schedule, now: Date): CardInput {
  if (s.fsrs) {
    const { at, stability, difficulty, state, reps, lapses, steps, last } = s.fsrs
    return {
      due: new Date(at), stability, difficulty, state, reps, lapses, learning_steps: steps, scheduled_days: s.interval,
      elapsed_days: last ? Math.max(0, Math.floor((now.getTime() - Date.parse(last)) / DAY)) : 0, last_review: last ? new Date(last) : null,
    }
  }
  // From the older calculation: how long it was kept so far tells how firmly it is known.
  const interval = Math.max(1, Math.round(s.interval))
  const [y, m, d] = s.due.split('-').map(Number) as [number, number, number]
  const last = new Date(y, m - 1, d - interval)
  return {
    due: new Date(y, m - 1, d), stability: interval, difficulty: difficultyOf(s.ease), elapsed_days: Math.max(0, Math.floor((now.getTime() - last.getTime()) / DAY)), scheduled_days: interval,
    learning_steps: 0, reps: Math.max(1, Math.round(Math.log2(interval + 1))), lapses: 0, state: State.Review, last_review: last,
  }
}

const GRADES = { again: Grade.Again, hard: Grade.Hard, good: Grade.Good, easy: Grade.Easy } as const
let made: { key: string; scheduler: FSRS } | null = null

/** What an answer leads to. `old` is null for a new card. */
export function nextFsrs(rating: Rating, old: Schedule | null, s: CardSettings, now: Date): Schedule {
  const key = `${s.fsrsDesiredRetention} ${s.maximumInterval}`
  if (made?.key !== key) made = { key, scheduler: fsrs({ request_retention: s.fsrsDesiredRetention, maximum_interval: s.maximumInterval, enable_short_term: true }) }
  const c: Card = made.scheduler.next(old ? cardOf(old, now) : createEmptyCard(now), now, GRADES[rating]).card
  return scheduleOf(c.scheduled_days, {
    at: c.due.toISOString(), stability: c.stability, difficulty: c.difficulty, state: c.state, reps: c.reps, lapses: c.lapses, steps: c.learning_steps, last: c.last_review ? c.last_review.toISOString() : null,
  }, s.startOfDay)
}
