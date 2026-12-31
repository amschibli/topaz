import { EditorSelection, EditorState, Prec, StateField, type ChangeSpec, type SelectionRange, type Text, type Transaction, type TransactionSpec } from '@codemirror/state'
import { Decoration, EditorView, keymap, type DecorationSet } from '@codemirror/view'
import type { Question } from '../cards/parse.ts'
import { findBoxes } from '../cards/boxLines.ts'
import { linkHost, refreshLinks } from '../wikilinks.ts'

/**
 * Flashcards in the simple mode. `richBlocks` shows them as cards, and the comment that says when a card is due is not visible at all.
 * Because nobody sees that comment, writing next to it must never remove it or separate it from its card.
 */
export interface NoteCard {
  from: number
  to: number
  /** Both sides, or null for a text with blanks, which stays a text. */
  sides: { front: string; back: string; both: boolean } | null
  /** The hidden comment with the line break in front of it. */
  hidden: { from: number; to: number } | null
}
const COMMENT = /(?:\n> \[!sr\|card-metadata\][^\n]*\n> |[ \t]*\n?[ \t]*)<!--SR:.+?-->/

export function noteCard(text: string, q: Pick<Question, 'from' | 'to' | 'type' | 'cards'>): NoteCard {
  const m = COMMENT.exec(text.slice(q.from, q.to))
  const [card] = q.cards
  // The dot of a list in front of a single line is not part of the question.
  return {
    from: q.from, to: q.to,
    sides: q.type !== 'cloze' && card?.front && card.back ? { front: /\n/.test(card.front) ? card.front : card.front.replace(/^[-*+] (?=.)/, ''), back: card.back, both: q.cards.length > 1 } : null,
    hidden: m && m.index > 0 ? { from: q.from + m.index, to: q.from + m.index + m[0].length } : null,
  }
}

interface Value { cards: NoteCard[]; hidden: DecorationSet }
const NONE: Value = { cards: [], hidden: Decoration.none }
function find(state: EditorState): Value {
  const text = state.doc.toString()
  // Those from a picture hide their comment themselves.
  const boxes = findBoxes(text)
  const cards = (state.facet(linkHost)?.cards?.(text) ?? []).filter(q => !boxes.some(b => b.from < q.to && b.to > q.from)).map(q => noteCard(text, q))
  return cards.length ? { cards, hidden: Decoration.set(cards.flatMap(c => (c.hidden ? [Decoration.replace({}).range(c.hidden.from, c.hidden.to)] : [])), true) } : NONE
}
const field = StateField.define<Value>({
  create: find,
  update: (v, tr) => (tr.docChanged || tr.effects.some(e => e.is(refreshLinks)) ? find(tr.state) : v),
  provide: f => [EditorView.decorations.from(f, v => v.hidden), EditorView.atomicRanges.of(view => view.state.field(f, false)?.hidden ?? Decoration.none)],
})
/** The flashcards of the note, if they are shown as cards. */
export const cardsOf = (state: EditorState) => state.field(field, false)?.cards ?? NONE.cards

/** The cursor stands in front of a hidden comment, never behind it. Whoever selects a whole card selects its comment as well. */
function place(r: SelectionRange, cards: NoteCard[]): SelectionRange {
  let [from, to] = [r.from, r.to]
  for (const { from: start, hidden } of cards) {
    if (!hidden) continue
    if (!r.empty && from <= start && to >= hidden.from && to <= hidden.to) to = hidden.to
    else {
      if (from > hidden.from && from <= hidden.to) from = hidden.from
      if (to > hidden.from && to <= hidden.to) to = hidden.from
    }
  }
  if (from === r.from && to === r.to) return r
  return r.head < r.anchor ? EditorSelection.range(to, from) : EditorSelection.range(from, to)
}

const guard = EditorState.transactionFilter.of((tr: Transaction): Transaction | readonly TransactionSpec[] => {
  const cards = cardsOf(tr.startState).filter(c => c.hidden)
  if (!cards.length) return tr
  if (!tr.docChanged) {
    if (!tr.selection || !tr.isUserEvent('select')) return tr
    const ranges = tr.selection.ranges.map(r => place(r, cards))
    return ranges.every((r, i) => r === tr.selection!.ranges[i]) ? tr : [tr, { selection: EditorSelection.create(ranges, tr.selection.mainIndex) }]
  }
  const typed = tr.isUserEvent('input')
  if (!typed && !tr.isUserEvent('delete') && !tr.isUserEvent('move')) return tr
  const doc = tr.startState.doc
  const changes: ChangeSpec[] = []
  let touched = false
  let cursor: number | null = null
  let refused = false
  tr.changes.iterChanges((from, to, _a, _b, insert: Text) => {
    const c = cards.find(c => from <= c.hidden!.to && to >= c.hidden!.from)
    const h = c?.hidden
    // Also what goes far beyond the card: that was selected on purpose.
    if (!c || !h || (from <= c.from && to >= h.to) || (from < h.from && to > h.to)) { changes.push({ from, to, insert }); return }
    if (tr.isUserEvent('move')) { refused = true; return }
    if (from <= c.from && to >= h.from) {
      // The whole card goes, for example with the command that deletes a line.
      touched = true
      changes.push({ from, to: to > h.from ? Math.min(h.to + 1, doc.length) : h.to, insert })
      cursor = from
    } else if (from === to && from === h.to && insert.lines > 1 && insert.line(1).length === 0) changes.push({ from, to, insert })
    else if (insert.length) {
      // What starts a new line goes below the comment, everything else belongs to the card.
      const first = insert.line(1)
      const rest = insert.slice(first.length)
      if (rest.length === 0 && to <= h.from) { changes.push({ from, to, insert }); return }
      touched = true
      const start = Math.min(from, h.from)
      changes.push({ from: start, to: Math.min(to, h.from), insert: insert.slice(0, first.length) })
      if (rest.length) changes.push({ from: h.to, insert: rest })
      cursor = rest.length ? h.to : start
    } else if (from === h.to && (to >= doc.length || doc.lineAt(to).length === 0)) {
      // An empty line below the card.
      touched = true
      changes.push({ from, to })
      cursor = h.from
    } else if (to > h.from) {
      touched = true
      if (from < h.from) changes.push({ from, to: h.from })
      cursor = Math.min(from, h.from)
    } else changes.push({ from, to, insert })
  }, true)
  if (refused) return []
  if (!touched) return tr
  const set = tr.startState.changes(changes)
  const event = typed ? 'input' : 'delete'
  return [{ changes: set, selection: { anchor: set.mapPos(cursor!, typed ? 1 : -1) }, scrollIntoView: true, userEvent: event }]
})

/** Over the hidden comment to the next line, where the cursor would otherwise stop. */
const over = (view: EditorView) => {
  const { main } = view.state.selection
  const h = main.empty ? cardsOf(view.state).find(c => c.hidden?.from === main.head)?.hidden : null
  if (!h || h.to >= view.state.doc.length) return false
  view.dispatch({ selection: { anchor: h.to + 1 }, scrollIntoView: true, userEvent: 'select' })
  return true
}

export const noteCards = [field, guard, Prec.high(keymap.of([{ key: 'ArrowRight', run: over }]))]
