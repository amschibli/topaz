/** Changes the text of a card where it stands in its note. When it comes back stays as it is. */
import { t } from '../i18n.ts'
import { cardText } from './convert.ts'
import type { Item } from './deck.ts'
import { MARK, OWN } from './improve.ts'
import { readOcclusion } from './occlusion.ts'
import { blockId, CLOZE, locate, parseNote, replaceQuestion, withoutId, type Question } from './parse.ts'
import type { CardSettings } from './settings.ts'

/** A sentence with gaps is one text. Everything else has two sides. */
export type CardFields = { text: string } | { front: string; back: string }
/** What stands before the question, and belongs to the note or names the deck. */
const startOf = (q: Question) => OWN.exec(q.key)?.[0] ?? (q.type === 'basic' || q.type === 'reversed' ? MARK.exec(q.key)?.[0] : undefined) ?? ''

/** Null for pictures with hidden parts, which have a window of their own. */
export function fieldsOf(q: Question): CardFields | null {
  if (q.type === 'cloze') return readOcclusion(q.key) ? null : { text: withoutId(q.key).slice(startOf(q).length) }
  const { front, back } = q.cards[0]!
  const start = startOf(q)
  return { front: front.startsWith(start.trim()) ? front.slice(start.trim().length).trim() : front, back }
}

const tidy = (s: string) => s.replace(/\r\n?/g, '\n').trim()
const gapOf = (back: string) => new RegExp(`${CLOZE.answer}([^]*?)${CLOZE.end}`).exec(back)?.[1] ?? back
/** Which card each new one was before. If gaps were added or removed, those with the same answer keep their dates. */
function wasBefore(old: Question, now: Question): (number | null)[] {
  if (old.type !== 'cloze' || old.cards.length === now.cards.length) return now.cards.map((_, i) => i)
  const left = old.cards.map(c => gapOf(c.back))
  return now.cards.map(c => { const i = left.indexOf(gapOf(c.back)); if (i < 0) return null; left[i] = '\0'; return i })
}

/** The note with the changed card, and the card in it. Null if the card is no longer there. Throws if it would not be this one card afterwards. */
export function editCard(text: string, old: Question, fields: CardFields, s: CardSettings): { text: string; q: Question; was: (number | null)[] } | null {
  const q = locate(text, old, s)
  if (!q) return null
  const id = blockId(q.key)
  const before = parseNote(q.path, text, s)
  const at = before.findIndex(x => x.from === q.from)
  const start = startOf(q)
  const bodies: (string | null)[] = []
  let sides: { front: string; back: string } | null = null
  if ('text' in fields) bodies.push(tidy(fields.text))
  else {
    const { front, back } = sides = { front: tidy(fields.front), back: tidy(fields.back) }
    if (!front || !back) throw new Error(t`A card needs a question and an answer.`)
    const both = q.type.endsWith('reversed')
    if (q.type.startsWith('multi')) bodies.push(`${front}\n${both ? s.multilineReversedCardSeparator : s.multilineCardSeparator}\n${back}`)
    else if (!(front + back).includes('\n')) bodies.push(front + (both ? s.singleLineReversedCardSeparator : s.singleLineCardSeparator) + back)
    // Only what does not fit as it is gets written differently.
    const end = '\n' + s.multilineCardEndMarker
    const other = cardText(both ? 'reversed' : 'basic', front, back, [], s)
    bodies.push(other && s.multilineCardEndMarker && other.endsWith(end) && !q.key.endsWith(end) ? other.slice(0, -end.length) : other)
  }
  for (const [n, body] of bodies.entries()) {
    if (!body) continue
    const full = start + body + (id && ' ^' + id)
    const put = (was: (number | null)[]) => {
      const next = replaceQuestion(q.path, text, q, full, was, s)
      if (next === null) return null
      const list = parseNote(q.path, next, s)
      const now = list[at]
      if (!now || (now.type === 'cloze') !== (q.type === 'cloze') || now.type.endsWith('reversed') !== q.type.endsWith('reversed')) return null
      if (!list.every((x, i) => i === at || x.key === before[i]!.key)) return null
      // As it was typed, unless something in it had to be written differently.
      const read = fieldsOf(now)
      if (sides && n < bodies.length - 1 && !(read && 'front' in read && read.front === sides.front && read.back === sides.back)) return null
      if (!sides && now.key !== full) return null
      return { text: next, q: now }
    }
    const first = put(q.cards.map((_, i) => i))
    if (!first) continue
    const was = wasBefore(q, first.q)
    const done = put(was)
    if (done) return { ...done, was }
  }
  throw new Error('text' in fields ? t`This would no longer be one flashcard. It needs at least one gap, and no blank lines.` : t`This would no longer be one flashcard. Open the note and change it there.`)
}

/** The round goes on with the changed card. One whose gap is gone falls out. */
export const withEdited = (list: Item[], old: Question, now: Question, was: (number | null)[]): Item[] => list.flatMap(x => {
  if (x.q.path !== old.path || x.q.key !== old.key || x.q.nth !== old.nth) return [x]
  const index = was.indexOf(x.index)
  return index < 0 ? [] : [{ q: now, index }]
})
