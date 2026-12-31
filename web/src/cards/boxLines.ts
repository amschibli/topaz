/**
 * The lines below a picture with hidden parts, in the editor: "- ==Aorta== %%box 12 30 20 8%%". Nobody has to read or write those numbers, so
 * the editor shows only the words and a button (`richBlocks`). Because the lines are not visible, writing next to them must not break them.
 */
import { EditorState, StateField, type Transaction, type TransactionSpec } from '@codemirror/state'
import { t } from '../i18n.ts'
import { inCode } from '../code.ts'
import { readOcclusion } from './occlusion.ts'

export interface BoxLines { from: number; to: number; target: string; words: string[] }
// A line right below would belong to the list, and then it would be no picture card any more.
const LINES = /(^|\n)([^\n]*!\[[^\n]*)\n((?:[ \t]*[-*+] [^\n]*%%[ \t]*box [^\n]*%%[ \t]*(?:\n|$))+)((?:> \[!sr\|card-metadata\][^\n]*\n> |[ \t]*)<!--SR:.+?-->[ \t]*(?=\n|$))?(?=[ \t]*(?:\n|$))/g

export function findBoxes(text: string): BoxLines[] {
  if (!text.includes('%%')) return []
  return [...text.matchAll(LINES)].flatMap(m => {
    const [, before, picture, lines, schedule = ''] = m as unknown as [string, string, string, string, string?]
    const read = readOcclusion(`${picture}\n${lines}`)
    if (!read) return []
    const from = m.index + before.length + picture.length + 1
    return [{ from, to: from + (lines + schedule).trimEnd().length, target: read.target, words: read.boxes.map(b => b.text.replace(/==|\{\{|\}\}/g, '').trim()) }]
  })
}

const find = (state: EditorState) => findBoxes(state.doc.toString()).filter(b => !inCode(state, b.from))
const field = StateField.define<BoxLines[]>({ create: find, update: (v, tr) => (tr.docChanged ? find(tr.state) : v) })
export const boxLinesOf = (state: EditorState) => state.field(field, false) ?? []

const guard = EditorState.transactionFilter.of((tr: Transaction): Transaction | readonly TransactionSpec[] => {
  const all = boxLinesOf(tr.startState)
  if (!tr.docChanged || !all.length || !(tr.isUserEvent('input') || tr.isUserEvent('delete'))) return tr
  const doc = tr.startState.doc
  const { main, ranges } = tr.startState.selection
  if (ranges.length > 1) return tr
  let answer: readonly TransactionSpec[] | null = null
  tr.changes.iterChanges((from, to, _a, _b, insert) => {
    if (answer) return
    for (const b of all) {
      const text = insert.toString()
      if (from === to && (from === b.from || from === b.to || (from === b.to + 1 && doc.lineAt(from).length === 0))) {
        // What is written next to them goes into a paragraph of its own.
        const at = Math.max(from, b.to)
        const added = '\n'.repeat(at === b.to ? 2 : 1) + text.replace(/^\n+/, '')
        answer = [{ changes: { from: at, insert: tr.startState.toText(added.replaceAll('\n', tr.startState.lineBreak)) }, selection: { anchor: at + added.length }, scrollIntoView: true, userEvent: 'input' }]
      } else if (from !== to && !text && main.empty) {
        // The first time it is only selected, so that nobody deletes cards by accident.
        if (from <= b.from && to >= b.to) answer = [{ selection: { anchor: b.from, head: b.to }, userEvent: 'select' }]
        else if (from === b.from - 1 && to === b.from) answer = []
        else if (from >= b.to) {
          const after = tr.newDoc.sliceString(b.to, Math.min(tr.newDoc.length, b.to + 2))
          if (/^[^\n]|^\n[^\n]/.test(after)) answer = []
        }
      }
      if (answer) return
    }
  }, true)
  return answer ?? tr
})
export const boxLines = [field, guard]

/** The words below the picture, and the button to change the boxes. */
export function showBoxes(words: string[], edit: (() => void) | null): HTMLElement {
  // Around it, because the editor has to know its margin.
  const box = document.createElement('div')
  box.className = 'box-lines'
  const list = document.createElement('ul')
  for (const w of words) list.append(Object.assign(document.createElement('li'), { textContent: w }))
  box.append(list)
  if (edit) {
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: t`Edit boxes` })
    button.addEventListener('click', edit)
    box.append(button)
  }
  return box
}
