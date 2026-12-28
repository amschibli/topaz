import { t } from '../i18n.ts'
import { cardText } from './convert.ts'
import type { Item } from './deck.ts'
import { CLOZE, clozeText, locate, parseNote, type Question } from './parse.ts'
import type { CardSettings } from './settings.ts'

/** The start of a line in a list or a quote. It belongs to the note and not to the question. */
export const MARK = /^\s*(?:(?:[-*+]|\d+[.)]|>)\s+)+/
/** The deck that a card names itself. */
export const OWN = /^\s*#[^\s#]+\s+/
const plain = (s: string) => s.replace(new RegExp(`[${Object.values(CLOZE).join('')}]`, 'g'), '')
const sides = (c: { front: string; back: string }) => ({ front: plain(c.front).replace(MARK, ''), back: plain(c.back).replace(MARK, '') })
/** What the AI has to know about a card. The others of the same text are replaced together with it. */
export const askAbout = ({ q, index }: Item) => ({ ...sides(q.cards[index]!), others: q.cards.filter((_, i) => i !== index).map(sides) })

const schedules = (s: string) => s.match(/<!--SR:/g)?.length ?? 0

/** Puts new cards where a question was. Null if it is no longer there. Throws if they could not be read as cards there. */
export function replaceQuestion(text: string, question: Pick<Question, 'path' | 'key' | 'nth'>, cards: { front: string; back: string }[], s: CardSettings): string | null {
  const q = locate(text, question, s)
  if (!q) return null
  const parts = cards.map(c => {
    const part = cardText('basic', c.front, c.back, [], s)
    if (!part) throw new Error(t`This card cannot be saved as a flashcard: “${c.front || t`without a question`}”. Change or deselect it.`)
    return part
  })
  const nl = text.includes('\r\n') ? '\r\n' : '\n'
  const id = / \^[a-zA-Z0-9-]+$/.exec(q.key)?.[0] ?? ''
  const body = q.key.slice(0, q.key.length - id.length)
  const oneLine = parts.every(p => !p.includes('\n'))
  const lines = (at: string) => at.split(/\r?\n/)
  const [above, below] = [text.slice(0, q.from), text.slice(q.to)]
  const free = { above: !lines(above).at(-2)?.trim(), below: !lines(below)[1]?.trim() }
  let put: string
  if (q.type === 'cloze') {
    // The sentence is part of the note, so only its blanks go away.
    put = [clozeText(body, s) + id, ...parts].join('\n\n')
  } else {
    // A list stays a list. Longer cards cannot be in one.
    const start = OWN.exec(body)?.[0] ?? (oneLine ? MARK.exec(body)?.[0] ?? '' : '')
    put = parts.map(p => start + p).join(oneLine && (MARK.test(start) || !free.above || !free.below) ? '\n' : '\n\n') + id
  }
  const tight = oneLine && q.type !== 'cloze'
  const next = above + (tight || free.above ? '' : nl) + put.replaceAll('\n', nl) + (tight || free.below ? '' : nl) + below
  const [before, after] = [parseNote(q.path, text, s), parseNote(q.path, next, s)]
  const kept = schedules(text) - schedules(text.slice(q.from, q.to))
  if (after.length !== before.length - 1 + cards.length || schedules(next) !== kept) throw new Error(t`The new cards do not fit in the place of the old one. Open the note and change it there.`)
  return next
}
