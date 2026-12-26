import type { DayCounts } from '../api.ts'
import type { Settings } from '../settings/schema.ts'

/** How far the goal of today is. */
export interface Goal {
  kind: 'cards' | 'minutes'
  done: number
  target: number
  /** Also when nothing is left to learn, because nobody should be kept from their goal by having no cards. */
  reached: boolean
}
type Wanted = Pick<Settings, 'goalKind' | 'goalCards' | 'goalMinutes'>

/** `left` are the cards that are due or new, `focus` the minutes of the focus timer. */
export function goalOf(want: Wanted, count: DayCounts[string] | undefined, focus: number, left: number): Goal | null {
  if (want.goalKind === 'off') return null
  const cards = want.goalKind === 'cards'
  const [answers, , seconds = 0] = count ?? [0, 0]
  const target = Number(cards ? want.goalCards : want.goalMinutes)
  const done = cards ? answers : focus + Math.floor(seconds / 60)
  return { kind: want.goalKind, done, target, reached: done >= target || (cards && left === 0) }
}
/** Thinking longer than this about one card is more likely a break. */
const LONGEST = 120
export const secondsFor = (from: number, to: number) => Math.max(0, Math.min(LONGEST, Math.round((to - from) / 1000)))
