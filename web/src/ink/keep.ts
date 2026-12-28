import { EditorSelection, EditorState, Prec, type ChangeSpec, type StateCommand, type TransactionSpec } from '@codemirror/state'
import { keymap } from '@codemirror/view'
import { findInk, INK, type InkLine } from './lines.ts'

/**
 * The line with the writing is not seen while typing. So a new line has to go below it and not between it and its text,
 * and what is deleted before or after it must not break it.
 */
export const keepInk = EditorState.transactionFilter.of(tr => {
  if (!tr.docChanged || !(tr.isUserEvent('input') || tr.isUserEvent('delete'))) return tr
  const all = findInk(tr.startState.doc)
  if (!all.length) return tr
  const { doc } = tr.startState
  const after = (i: InkLine) => all.findLast(x => x.anchor === i.anchor)!
  const changes: ChangeSpec[] = []
  /** Positions in the new text behind this one move by so much. */
  const moves: { from: number; by: number }[] = []
  let changed = false
  let cursor: number | null = null
  tr.changes.iterChanges((from, to, start, _end, inserted) => {
    const keep = () => { changes.push({ from, to, insert: inserted }) }
    const text = inserted.toString()
    const ink = all.find(i => to >= i.anchor && from <= i.to && !(from <= i.anchor && to >= i.to))
    if (!ink) return keep()
    const last = after(ink)
    // A new line at the end of the text.
    if (to === ink.anchorTo && from >= ink.anchor && text.includes('\n')) {
      const cut = text.indexOf('\n')
      changes.push({ from, to, insert: text.slice(0, cut) }, { from: last.to, insert: tr.startState.toText(text.slice(cut)) })
      moves.push({ from: start + cut + 1, by: last.to - ink.anchorTo })
      changed = true
      return
    }
    // The whole line is deleted with one of its line ends, so the writing goes with it.
    if (!text && ((from < ink.anchor && to === ink.anchorTo) || (from === ink.anchor && to > ink.anchorTo && to <= last.to))) {
      const end = from < ink.anchor ? last.to : Math.min(doc.length, last.to + 1)
      changes.push({ from, to: end })
      changed = true
      return
    }
    // Something from below is joined to the text. The writing stays with the line it is on.
    const joins = (from > ink.anchor || from === ink.anchorTo) && !text.includes('\n') && (to > last.to || (!text && from === ink.anchorTo && to > from))
    if (joins) {
      const at = Math.min(from, ink.anchorTo)
      const end = Math.max(to, Math.min(doc.length, last.to + 1))
      const line = doc.lineAt(end)
      changes.push({ from: at, to: ink.anchorTo, insert: text + (end > last.to ? doc.sliceString(end, line.to) : '') })
      if (end > last.to) changes.push({ from: last.to, to: line.to })
      cursor = at + text.length
      changed = true
      return
    }
    keep()
  })
  if (!changed) return tr
  const spec: TransactionSpec = { changes, effects: tr.effects, scrollIntoView: tr.scrollIntoView, userEvent: tr.isUserEvent('delete') ? 'delete' : 'input' }
  const set = tr.startState.changes(changes)
  if (cursor !== null) spec.selection = { anchor: cursor }
  else if (tr.selection) {
    const move = (pos: number) => Math.max(0, Math.min(set.newLength, pos + moves.reduce((n, m) => (pos >= m.from ? n + m.by : n), 0)))
    spec.selection = EditorSelection.create(tr.selection.ranges.map(r => EditorSelection.range(move(r.anchor), move(r.head))), tr.selection.mainIndex)
  }
  return [spec]
})

/** Moves lines with what is written on them, and past others with theirs. */
const moveLine = (up: boolean): StateCommand => ({ state, dispatch }) => {
  const { doc } = state
  if (state.readOnly || state.selection.ranges.length > 1 || !findInk(doc).length) return false
  const { main } = state.selection
  const isInk = (n: number) => n >= 1 && n <= doc.lines && (INK.test(doc.line(n).text) || /^[\s>]*<!--SR:/.test(doc.line(n).text))
  const block = (a: number, b: number): [number, number] => { while (a > 1 && isInk(a)) a--; while (isInk(b + 1)) b++; return [a, b] }
  const [a, b] = block(doc.lineAt(main.from).number, doc.lineAt(main.to).number)
  if (up ? a === 1 : b === doc.lines) return true
  const [c, d] = up ? block(a - 1, a - 1) : block(b + 1, b + 1)
  const [first, second] = up ? [[c, d], [a, b]] as const : [[a, b], [c, d]] as const
  const part = ([x, y]: readonly [number, number]) => doc.sliceString(doc.line(x).from, doc.line(y).to)
  const [one, two] = [part(first), part(second)]
  const by = up ? -(one.length + 1) : two.length + 1
  dispatch(state.update({
    changes: { from: doc.line(first[0]).from, to: doc.line(second[1]).to, insert: state.toText(`${two}\n${one}`) },
    selection: { anchor: main.anchor + by, head: main.head + by }, scrollIntoView: true, userEvent: 'move.line',
  }))
  return true
}
export const moveWithInk = Prec.high(keymap.of([{ key: 'Alt-ArrowUp', run: moveLine(true) }, { key: 'Alt-ArrowDown', run: moveLine(false) }]))
