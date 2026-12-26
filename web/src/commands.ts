import { EditorSelection } from '@codemirror/state'
import type { Command, EditorView } from '@codemirror/view'
import { startCompletion } from '@codemirror/autocomplete'
import { inCode } from './code.ts'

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
export const code = wrap('`')

/** What stands before the text of a line: signs of quotes, headings, lists and tasks. */
const BEFORE = /^(?:\s|>)*(?:#{1,6}\s|(?:[-*+]|\d+[.)])\s(?:\[.\]\s)?)?\s*/
const MARKED = /==(?=\S)(.+?)(?<=\S)==/g
/**
 * Marks the selected text, or the word at the cursor, as with a highlighter. A highlight ends with its line, so every line gets its own.
 * What is highlighted already loses it.
 */
export const highlight: Command = view => {
  const { state } = view
  view.dispatch(state.changeByRange(r => {
    const first = state.doc.lineAt(r.from)
    const last = state.doc.lineAt(r.to)
    // Inside of one highlight, or exactly around it.
    if (first.number === last.number) for (const m of first.text.matchAll(MARKED)) {
      const [from, to] = [first.from + m.index, first.from + m.index + m[0].length]
      if (r.from < from || r.to > to || (r.empty && (r.from === from || r.from === to))) continue
      const inside = (pos: number) => Math.min(Math.max(pos - 2, from), to - 4)
      return { changes: [{ from, to: from + 2 }, { from: to - 2, to }], range: EditorSelection.range(inside(r.from), inside(r.to)) }
    }
    const at = r.empty ? state.wordAt(r.head) : r
    if (!at) return { changes: { from: r.head, insert: '====' }, range: EditorSelection.cursor(r.head + 2) }
    const parts: { from: number; to: number; text: string }[] = []
    for (let n = first.number; n <= last.number; n++) {
      const line = state.doc.line(n)
      let from = Math.max(at.from, line.from + BEFORE.exec(line.text)![0].length)
      let to = Math.min(at.to, line.to)
      while (from < to && /\s/.test(state.sliceDoc(from, from + 1))) from++
      while (from < to && /\s/.test(state.sliceDoc(to - 1, to))) to--
      const text = state.sliceDoc(from, to)
      if (text && !/^(?:[-*_]{3,}|[`~]{3,}.*)$/.test(text) && !inCode(state, from, 1)) parts.push({ from, to, text })
    }
    const all = parts.length > 0 && parts.every(p => /^==(?:(?!==).)+==$/.test(p.text))
    const changes = state.changes(parts.map(p => { const bare = p.text.replaceAll('==', ''); return { from: p.from, to: p.to, insert: all ? bare : `==${bare}==` } }))
    if (r.empty) return { changes, range: EditorSelection.cursor(Math.min(r.head + 2, changes.newLength)) }
    return { changes, range: EditorSelection.range(changes.mapPos(r.from, -1), changes.mapPos(r.to, 1)) }
  }), { userEvent: 'input' })
  return true
}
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
