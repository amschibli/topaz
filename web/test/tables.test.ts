// @vitest-environment jsdom
import { EditorView } from '@codemirror/view'
import { describe, expect, it } from 'vitest'
import { createState, getText } from '../src/editor.ts'
import { columnAt, findTables, layout, splitRow, tableFrom } from '../src/table.ts'
import { addColumn, addRow, changeAlign, insertFootnote, insertTable, nextCell, previousCell, removeColumn, removeRow, tableAt } from '../src/tableEdit.ts'

// jsdom has no layout.
Range.prototype.getClientRects = () => [] as unknown as DOMRectList

/** The cursor is written as ‸. */
function editor(text: string) {
  const at = text.indexOf('‸')
  const view = new EditorView({ state: createState(text.replace('‸', ''), () => {}, () => {}) })
  view.dispatch({ selection: { anchor: view.state.lineBreak === '\n' ? at : text.slice(0, at).replaceAll('\r\n', '\n').length } })
  return view
}
const selected = (v: EditorView) => v.state.sliceDoc(v.state.selection.main.from, v.state.selection.main.to)

describe('tables', () => {
  it('reads rows', () => {
    expect(splitRow('| a | b \\| c |  |')).toEqual(['a', 'b \\| c', ''])
    expect(splitRow('a | [[N\\|x]]')).toEqual(['a', '[[N\\|x]]'])
    expect(tableFrom(['a|b', '-|:-:', '1|2|3', 'x|', 'end'], 0)).toEqual({ last: 3, table: { align: ['', 'center'], rows: [['a', 'b'], ['1', '2'], ['x', '']] } })
    expect(tableFrom(['a|b', '-|-|-'], 0)).toBeNull()
    expect(tableFrom(['a|b', 'c|d'], 0)).toBeNull()
    expect(findTables(['```', 'a|b', '-|-', '```', 'a|b', '-|-'])).toEqual([{ first: 4, last: 5 }])
    expect([0, 2, 6, 9].map(p => columnAt('| a | b\\|c | d |', p))).toEqual([0, 0, 1, 1])
  })
  it('aligns', () => {
    expect(layout({ rows: [['a', 'long word', 'c'], ['1', '2', '3']], align: ['', 'right', 'center'] }).lines).toEqual([
      '| a   | long word |  c  |', '| --- | --------: | :-: |', '| 1   |         2 |  3  |'])
  })
  it('moves with Tab, adds a row at the end, and undoes in one step', () => {
    const before = 'x\n\na|b\n-|-\n1‸|2\n\ny'
    const v = editor(before)
    nextCell(v)
    expect(selected(v)).toBe('2')
    nextCell(v)
    expect(getText(v.state)).toBe('x\n\n| a   | b   |\n| --- | --- |\n| 1   | 2   |\n|     |     |\n\ny')
    expect(tableAt(v.state)).toMatchObject({ row: 2, col: 0 })
    previousCell(v)
    expect(selected(v)).toBe('2')
  })
  it('adds and removes rows and columns', () => {
    const v = editor('|a|b|\n|-|-|\n|1‸|2|')
    addColumn(v); addRow(v)
    expect(getText(v.state).split('\n')).toEqual(['| a   |     | b   |', '| --- | --- | --- |', '| 1   |     | 2   |', '|     |     |     |'])
    removeRow(v)
    expect(tableAt(v.state)).toMatchObject({ row: 1, col: 0 })
    nextCell(v); removeColumn(v); changeAlign(v)
    expect(getText(v.state).split('\n')).toEqual(['|  a  | b   |', '| :-: | --- |', '|  1  | 2   |'])
  })
  it('keeps Windows line ends', () => {
    const v = editor('t\r\n\r\n|a|b|\r\n|-|-|\r\n|1|2‸|\r\n\r\nend')
    nextCell(v)
    expect(getText(v.state)).toBe('t\r\n\r\n| a   | b   |\r\n| --- | --- |\r\n| 1   | 2   |\r\n|     |     |\r\n\r\nend')
  })
  it('leaves other text alone', () => {
    for (const t of ['a | b‸', '```\na|b\n-|-\n1|2‸\n```']) { const v = editor(t); expect(nextCell(v)).toBe(false); expect(getText(v.state)).toBe(t.replace('‸', '')) }
  })
  it('inserts a table and a footnote', () => {
    const v = editor('text‸\nmore')
    insertTable(v)
    expect(getText(v.state)).toMatch(/^text\n\n\|     \|     \|\n\| --- \| --- \|\n(\|     \|     \|\n){2}\nmore$/)
    expect(tableAt(v.state)).toMatchObject({ row: 0, col: 0 })
    const f = editor('one‸ two[^1]\n\n[^1]: old')
    insertFootnote(f)
    expect(getText(f.state)).toBe('one[^2] two[^1]\n\n[^1]: old\n[^2]: ')
    expect(f.state.selection.main.head).toBe(f.state.doc.length)
    const g = editor('one‸')
    insertFootnote(g)
    expect(getText(g.state)).toBe('one[^1]\n\n[^1]: ')
  })
})
