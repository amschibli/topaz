import { t } from './i18n.ts'
import { inCode } from './code.ts'
import { EditorSelection, Text, type EditorState } from '@codemirror/state'
import { keymap, showPanel, type Command, type EditorView, type Panel } from '@codemirror/view'
import { columnAt, layout, tableFrom, type Align, type Table } from './table.ts'

interface Place { table: Table; first: number; last: number; row: number; col: number }

/** The table the cursor is in. Lines count from 1, rows from 0 without the line of dashes. */
export function tableAt(state: EditorState): Place | null {
  const { main, ranges } = state.selection
  const here = state.doc.lineAt(main.head)
  if (ranges.length > 1 || !here.text.includes('|') || main.anchor < here.from || main.anchor > here.to) return null
  let top = here.number
  while (top > 1 && here.number - top < 5000 && state.doc.line(top - 1).text.includes('|')) top--
  const lines: string[] = []
  for (let n = top; n <= state.doc.lines; n++) {
    const { text } = state.doc.line(n)
    if (!text.includes('|')) break
    lines.push(text)
  }
  for (let i = 0; i <= here.number - top; i++) {
    const t = tableFrom(lines, i)
    if (!t) continue
    if (inCode(state, here.from)) return null
    const line = here.number - top - i
    return { table: t.table, first: top + i, last: top + t.last, row: line < 2 ? 0 : line - 1, col: Math.min(t.table.align.length - 1, columnAt(here.text, main.head - here.from)) }
  }
  return null
}

/** Writes the table back, aligned, and selects a cell. */
function put(view: EditorView, p: Place, table: Table, row: number, col: number, select = false) {
  const { doc } = view.state
  const { lines, cells } = layout(table)
  const from = doc.line(p.first).from
  const at = row === 0 ? 0 : row + 1
  const start = from + lines.slice(0, at).reduce((n, l) => n + l.length + 1, 0)
  const cell = cells[row]![col]!
  const to = doc.line(p.last).to
  const changed = doc.sliceString(from, to) !== lines.join('\n')
  view.dispatch({
    ...(changed && { changes: { from, to, insert: Text.of(lines) } }),
    selection: select ? EditorSelection.range(start + cell.from, start + cell.to) : EditorSelection.cursor(start + cell.to),
    scrollIntoView: true, userEvent: changed ? 'input.table' : 'select',
  })
  return true
}
const inTable = (fn: (view: EditorView, p: Place) => boolean): Command => view => {
  const p = tableAt(view.state)
  return p ? fn(view, p) : false
}
const insertAt = <T>(list: T[], i: number, x: T) => [...list.slice(0, i), x, ...list.slice(i)]
const without = <T>(list: T[], i: number) => list.filter((_, n) => n !== i)
const emptyRow = (t: Table) => t.align.map(() => '')

export const nextCell = inTable((view, p) => {
  const { table: t } = p
  if (p.col + 1 < t.align.length) return put(view, p, t, p.row, p.col + 1, true)
  const rows = p.row + 1 < t.rows.length ? t.rows : [...t.rows, emptyRow(t)]
  return put(view, p, { ...t, rows }, p.row + 1, 0, true)
})
export const previousCell = inTable((view, p) => (p.col > 0 ? put(view, p, p.table, p.row, p.col - 1, true)
  : p.row > 0 ? put(view, p, p.table, p.row - 1, p.table.align.length - 1, true) : true))
/** To the cell below. In an empty last row it leaves the table, as in a list. */
const enter = inTable((view, p) => {
  const { table: t } = p
  if (p.row + 1 < t.rows.length) return put(view, p, t, p.row + 1, p.col)
  if (p.row === 0 || t.rows[p.row]!.some(c => c)) return put(view, p, { ...t, rows: [...t.rows, emptyRow(t)] }, p.row + 1, p.col)
  const line = view.state.doc.line(p.last)
  view.dispatch({ changes: { from: line.from, to: line.to }, selection: { anchor: line.from }, userEvent: 'input.table' })
  return true
})
const lineBreak = inTable(view => { view.dispatch(view.state.replaceSelection('<br>'), { userEvent: 'input' }); return true })
export const addRow = inTable((view, p) => put(view, p, { ...p.table, rows: insertAt(p.table.rows, p.row + 1, emptyRow(p.table)) }, p.row + 1, 0))
export const addColumn = inTable((view, p) => put(view, p, { rows: p.table.rows.map(r => insertAt(r, p.col + 1, '')), align: insertAt<Align>(p.table.align, p.col + 1, '') }, p.row, p.col + 1))
export const removeRow = inTable((view, p) => p.row === 0 || put(view, p, { ...p.table, rows: without(p.table.rows, p.row) }, Math.min(p.row, p.table.rows.length - 2), p.col))
export const removeColumn = inTable((view, p) => {
  if (p.table.align.length === 1) {
    view.dispatch({ changes: { from: view.state.doc.line(p.first).from, to: view.state.doc.line(p.last).to }, userEvent: 'delete' })
    return true
  }
  return put(view, p, { rows: p.table.rows.map(r => without(r, p.col)), align: without(p.table.align, p.col) }, p.row, Math.max(0, p.col - 1))
})
export const changeAlign = inTable((view, p) => {
  const next: Record<Align, Align> = { '': 'center', left: 'center', center: 'right', right: '' }
  return put(view, p, { ...p.table, align: p.table.align.map((a, i) => (i === p.col ? next[a] : a)) }, p.row, p.col)
})

export const insertTable: Command = view => {
  const { state } = view
  const line = state.doc.lineAt(state.selection.main.head)
  const { lines, cells } = layout({ rows: [['', ''], ['', ''], ['', '']], align: ['', ''] })
  const before = line.text.trim() ? ['', ''] : []
  const after = line.number < state.doc.lines && !state.doc.line(line.number + 1).text.trim() ? [] : ['']
  const from = line.text.trim() ? line.to : line.from
  const lead = before.length ? 2 : 0
  view.dispatch({
    changes: { from, to: line.to, insert: Text.of([...before, ...lines, ...after]) },
    selection: { anchor: from + lead + cells[0]![0]!.from }, scrollIntoView: true, userEvent: 'input.table',
  })
  return true
}

/** Puts "[^1]" at the cursor and its text at the end of the note. */
export const insertFootnote: Command = view => {
  const { doc, selection: { main } } = view.state
  const used = new Set([...doc.toString().matchAll(/\[\^([^\]\s]+)\]/g)].map(m => m[1]))
  let n = 1
  while (used.has(String(n))) n++
  const last = doc.line(doc.lines)
  // A list of footnotes goes on directly, anything else gets an empty line in between.
  const previous = last.text.trim() ? last : doc.lines > 1 ? doc.line(doc.lines - 1) : last
  const breaks = last.text.trim() ? (/^\[\^/.test(last.text) ? 1 : 2) : previous.text.trim() && !/^\[\^/.test(previous.text) && previous !== last ? 1 : 0
  const ref = `[^${n}]`
  const changes = view.state.changes([{ from: main.to, insert: ref }, { from: doc.length, insert: Text.of([...Array<string>(breaks).fill(''), `${ref}: `]) }])
  view.dispatch({ changes, selection: { anchor: changes.newLength }, scrollIntoView: true, userEvent: 'input' })
  return true
}

const ACTIONS: [label: string, title: string, run: Command][] = [
  [t`+ Row`, t`Add a row below`, addRow], [t`+ Column`, t`Add a column to the right`, addColumn],
  [t`− Row`, t`Delete this row`, removeRow], [t`− Column`, t`Delete this column`, removeColumn], [t`Align`, t`Align this column left, centered or right`, changeAlign],
]
function panel(view: EditorView): Panel {
  const dom = document.createElement('div')
  dom.className = 'table-bar'
  dom.setAttribute('role', 'toolbar')
  dom.setAttribute('aria-label', t`Table`)
  for (const [label, title, run] of ACTIONS) {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = label
    b.title = title
    b.setAttribute('aria-label', title)
    // The cursor has to stay in the table, and the keyboard of a phone open.
    b.addEventListener('pointerdown', e => e.preventDefault())
    b.addEventListener('mousedown', e => e.preventDefault())
    b.addEventListener('click', () => { run(view); view.focus() })
    dom.append(b)
  }
  return { dom, top: false }
}

export const tableTools = [
  keymap.of([{ key: 'Tab', run: nextCell, shift: previousCell }, { key: 'Enter', run: enter, shift: lineBreak }]),
  showPanel.compute(['doc', 'selection'], state => (tableAt(state) ? panel : null)),
]
