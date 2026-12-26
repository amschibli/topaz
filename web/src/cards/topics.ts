import { nameOf } from '../links.ts'
import { cardOf, type Item } from './deck.ts'
import type { Question } from './parse.ts'
import type { CardSettings } from './settings.ts'
import { MATURE } from './stats.ts'

export interface Topic {
  /** The path of a deck or a note. */
  id: string
  name: string
  /** Cards that were studied at least once. */
  seen: number
  /** Those of them that were often answered with Again or Hard and do not sit well yet. */
  weak: Item[]
  /** The others that do not sit well yet. */
  rest: Item[]
}
export type By = 'deck' | 'note'
/** With fewer cards, one bad day would make a topic look weak. */
const ENOUGH = 4

/**
 * What the user forgets most. This rests on the schedules in the notes, so it also knows the answers given in Obsidian and on
 * other devices. A card that was difficult once but now waits for weeks is learned, and no longer counts.
 */
export function weakTopics(questions: Question[], s: Pick<CardSettings, 'baseEase'>, by: By): Topic[] {
  const topics = new Map<string, Topic>()
  for (const q of questions) {
    for (const id of by === 'note' ? [q.path] : q.decks) {
      let t = topics.get(id)
      if (!t) topics.set(id, (t = { id, name: by === 'note' ? nameOf(id) : id.replaceAll('/', ' / '), seen: 0, weak: [], rest: [] }))
      q.cards.forEach((c, index) => {
        if (c.locked || !c.schedule) return
        t.seen++
        if (c.schedule.interval >= MATURE) return
        ;(c.schedule.ease <= s.baseEase - 40 ? t.weak : t.rest).push({ q, index })
      })
    }
  }
  return [...topics.values()].filter(t => t.weak.length && t.seen >= ENOUGH).sort((a, b) => share(b) - share(a) || b.weak.length - a.weak.length || a.name.localeCompare(b.name))
}
export const share = (t: Topic) => t.weak.length / t.seen
/** With one or two decks, the notes say more about where the gaps are. */
export function bestView(questions: Question[]): By { return new Set(questions.flatMap(q => q.decks)).size > 2 ? 'deck' : 'note' }

/** A round about one topic: first of all what is weak, then what is still fresh in it. */
export function topicRound(t: Topic, count = 20, random = Math.random): Item[] {
  const ease = (i: Item) => cardOf(i).schedule!.ease
  const items = [...[...t.weak].sort((a, b) => ease(a) - ease(b)), ...t.rest].slice(0, count)
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[items[i], items[j]] = [items[j]!, items[i]!]
  }
  return items
}
