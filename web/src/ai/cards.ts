/** Flashcards from the chat. The AI only says what is asked and answered. How that is written into a note is up to the app. */
import { appendCards, cardText } from '../cards/convert.ts'
import { deckTag, parseNote } from '../cards/parse.ts'
import type { CardSettings } from '../cards/settings.ts'
import { pathProblem } from '../links.ts'
import { fold } from '../search.ts'
import { HIDDEN } from '../secrets.ts'
import type { Vault } from '../vault.ts'
import type { Item } from './chats.ts'
import { ToolError } from './tools.ts'

/** Cards as they are written into the note. `tag` is for a note that has none for flashcards yet. */
export interface CardProposal { kind: 'cards'; path: string; create: boolean; cards: string[]; tag: string }
const KINDS = { question: 'basic', both_ways: 'reversed', gaps: 'cloze' } as const

export function addCards(p: CardProposal, text: string, s: CardSettings): string {
  return appendCards(p.path, text, p.cards, { ...s, flashcardTags: [p.tag, ...s.flashcardTags] })
}

/** Checks the cards before the user sees them. `skipped` are questions that the note asks already. */
export function readCards(vault: Pick<Vault, 'notes' | 'links'>, input: Record<string, unknown>, s: CardSettings): { proposal: CardProposal; skipped: number } {
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
  const wanted = text(input.path).replace(/^\/+/, '')
  if (!wanted) throw new ToolError('The path is missing.')
  const found = vault.notes.has(wanted) ? wanted : vault.links.resolve(wanted, '')
  const path = found || (/\.md$/i.test(wanted) ? wanted : wanted + '.md')
  const problem = found ? null : pathProblem(path)
  if (problem) throw new ToolError(problem)
  if (!Array.isArray(input.cards) || !input.cards.length) throw new ToolError('The cards are missing.')

  const before = found ? vault.notes.get(found)!.text : ''
  const asked = new Set(parseNote(path, before, s).flatMap(q => (q.type === 'cloze' ? [q.key] : q.cards.map(c => c.front))).map(q => fold(q).trim()))
  const cards: string[] = []
  let skipped = 0
  input.cards.forEach((c, i) => {
    const [front, back] = [text(c?.front), text(c?.back)]
    if ((front + back).includes(HIDDEN)) throw new ToolError(`Card ${i + 1} must not contain “${HIDDEN}”.`)
    if (asked.has(fold(front))) { skipped++; return }
    const kind = Object.hasOwn(KINDS, text(c?.kind)) ? text(c.kind) as keyof typeof KINDS : 'question'
    const written = cardText(KINDS[kind], front, back, [], s)
    if (written === null) {
      throw new ToolError(`Card ${i + 1} cannot be written. ${kind === 'gaps' ? 'A card with gaps is a sentence in "front" with each gap as ==answer==.' : 'It needs a question in "front" and an answer in "back", without unclosed code blocks.'}`)
    }
    asked.add(fold(front))
    cards.push(written)
  })
  if (!cards.length) throw new ToolError('The note has all of these cards already.')
  const topic = text(input.topic).replace(/^#/, '').split('/').filter(x => x.trim()).map(deckTag)
  const proposal: CardProposal = { kind: 'cards', path, create: !found, cards, tag: [s.flashcardTags[0]!, ...topic].join('/') }
  try { addCards(proposal, before, s) } catch (e) {
    throw new ToolError(!s.convertFoldersToDecks || path.includes('/') ? `The cards would not show up in this note: ${e instanceof Error ? e.message : ''} Another note may work.` : 'The user has folders as decks, so the note must be in a folder.')
  }
  return { proposal, skipped }
}

/** How many cards a change writes that would never show up, because the note has no tag for flashcards. */
export function lostCards(path: string, before: string, after: string, s: CardSettings): number {
  if (s.convertFoldersToDecks || parseNote(path, after, s).length) return 0
  // A highlighted word is only meant as a card in a note that has the tag.
  const cards = (text: string) => parseNote(path, `${text}\n\n${s.flashcardTags[0]}\n`, s).filter(q => q.type !== 'cloze').length
  return Math.max(0, cards(after) - cards(before))
}

/** How many flashcards a change adds, and the deck that all of them are in. */
export function newCards(path: string, before: string, after: string, s: CardSettings | null): { cards: number; deck?: string } {
  if (!s) return { cards: 0 }
  const id = (q: { key: string; nth: number }) => `${q.nth} ${q.key}`
  const [old, list] = [parseNote(path, before, s), parseNote(path, after, s)]
  const cards = Math.max(0, list.length - old.length)
  if (!cards) return { cards }
  const had = new Set(old.map(id))
  // Below different headings they are in different subdecks. Then it is the one above.
  return { cards, deck: sharedDeck(list.filter(q => !had.has(id(q))).map(q => q.decks[0]!)) }
}

/** The deck that all of these are in, or empty. */
export function sharedDeck(decks: string[]): string {
  const [first, ...rest] = decks.map(d => d.split('/'))
  return (first ?? []).filter((_, i) => rest.every(d => first!.slice(0, i + 1).every((part, k) => part === d[k]))).join('/')
}

/** What the answer to one question added to several notes: how many cards, and the deck with all of them. Null if there is no such deck. */
export function cardsTogether(items: Item[]): { cards: number; deck: string } | null {
  const made = items.flatMap(i => (i.kind === 'proposal' && i.status === 'applied' && i.cards && i.deck ? [{ path: i.proposal.path, cards: i.cards, deck: i.deck }] : []))
  if (new Set(made.map(m => m.path)).size < 2) return null
  const deck = sharedDeck(made.map(m => m.deck))
  return deck ? { cards: made.reduce((sum, m) => sum + m.cards, 0), deck } : null
}

/** What the AI is told after a change, so that it neither guesses nor claims more. */
export const aboutCards = ({ cards, deck }: { cards: number; deck?: string }) => (cards
  ? ` The note has ${cards} new flashcard${cards === 1 ? '' : 's'} now. They are on the page “Flashcards”${deck ? `, in the deck “${deck}”` : ''}. The user sees a button that opens it, so give no link to it.` : '')
