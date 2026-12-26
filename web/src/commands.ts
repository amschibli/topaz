import { EditorSelection } from '@codemirror/state'
import type { Command, EditorView } from '@codemirror/view'
import { startCompletion } from '@codemirror/autocomplete'

const wrap = (mark: string): Command => view => {
  const { state } = view
  const n = mark.length
  view.dispatch(state.changeByRange(r => {
    if (state.sliceDoc(r.from - n, r.from) === mark && state.sliceDoc(r.to, r.to + n) === mark) {
      return { changes: [{ from: r.from - n, to: r.from }, { from: r.to, to: r.to + n }], range: EditorSelection.range(r.from - n, r.to - n) }
    }
    return { changes: [{ from: r.from, insert: mark }, { from: r.to, insert: mark }], range: EditorSelection.range(r.from + n, r.to + n) }
  }), { userEvent: 'input' })
  return true
}

const MARK = /^(\s*)(#{1,6} |[-*+] \[.\] |[-*+] )?/
/** Rewrites the start of every selected line. */
const prefix = (next: (current: string) => string, marks = MARK): Command => view => {
  const { state } = view
  const lines = new Set<number>()
  for (const r of state.selection.ranges) {
    for (let n = state.doc.lineAt(r.from).number; n <= state.doc.lineAt(r.to).number; n++) lines.add(n)
  }
  const changes = [...lines].map(n => {
    const line = state.doc.line(n)
    const [, indent, mark] = marks.exec(line.text)!
    const from = line.from + indent!.length
    return { from, to: from + (mark?.length ?? 0), insert: next(mark ?? '') }
  })
  const set = state.changes(changes)
  view.dispatch({ changes: set, selection: state.selection.map(set, 1), userEvent: 'input' })
  return true
}

export const bold = wrap('**')
export const italic = wrap('*')
export const heading = prefix(m => (m === '# ' ? '## ' : m === '## ' ? '### ' : m.startsWith('###') ? '' : '# '))
export const list = prefix(m => (/^[-*+] $/.test(m) ? '' : '- '))
export const task = prefix(m => (/^[-*+] \[/.test(m) ? '' : '- [ ] '))
/** Makes the line a heading, an item of a list or a task, whatever it was before. */
export const setLine = (mark: string) => prefix(() => mark, /^(\s*)(#{1,6} |(?:[-*+]|\d+[.)]) (?:\[.\] )?)?/)
export const quote = prefix(m => '> ' + m)
export const link: Command = view => {
  const { from, to } = view.state.selection.main
  view.dispatch({ changes: [{ from, insert: '[[' }, { from: to, insert: ']]' }], selection: { anchor: to + 2 }, userEvent: 'input' })
  if (from === to) startCompletion(view)
  return true
}
