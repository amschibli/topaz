// @vitest-environment jsdom
import { cursorDocEnd, deleteCharBackward, deleteCharForward, undo } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import { afterEach, expect, it, vi } from 'vitest'
import { findBoxes } from '../src/cards/boxLines.ts'
import { boxesOf } from '../src/cards/occlusion.ts'
import { parseNote } from '../src/cards/parse.ts'
import { DEFAULTS as CARDS } from '../src/cards/settings.ts'
import { createState, getText } from '../src/editor.ts'
import { DEFAULTS } from '../src/settings/schema.ts'
import type { LinkHost } from '../src/wikilinks.ts'

const LIST = '- ==Aorta== %%box 12 30 20 8%%\n- ==Left ventricle== %%box 40 55 15 10%%'
const SR = '<!--SR:!2030-01-01,9,210!2030-01-02,9,210-->'
const NOTE = `#flashcards\n\n![[heart.png]]\n${LIST}\n${SR}\n\nend`
const boxes = vi.fn()
const host = { cards: (text: string) => parseNote('a.md', text, CARDS), html: (x: string) => x, resolve: () => null, file: () => '/heart.png', boxes } as unknown as LinkHost
let view: EditorView
const open = (text: string, o = {}) => {
  view = new EditorView({ parent: document.body, state: createState(text, () => {}, () => {}, host, { ...DEFAULTS, ...o }) })
  return view
}
afterEach(() => { view.destroy(); boxes.mockClear() })
const text = () => getText(view.state)
const go = (at: number) => view.dispatch({ selection: { anchor: at }, userEvent: 'select' })
const type = (insert: string) => view.dispatch(view.state.replaceSelection(insert), { userEvent: 'input.type' })
/** The cards are still there, with their dates. */
const whole = () => { const [q] = parseNote('a.md', text(), CARDS); expect(boxesOf(q!)?.boxes.map(b => b.label)).toEqual(['Aorta', 'Left ventricle']); expect(q!.cards.every(c => c.schedule)).toBe(text().includes('SR:')) }
const start = NOTE.indexOf('- ==Aorta')
const end = NOTE.indexOf(SR) + SR.length

it('shows the words and a button, and changes nothing in the file', () => {
  for (const simple of [true, false]) {
    open(NOTE, { simple })
    for (const at of [0, start, end]) {
      go(at)
      expect([...view.dom.querySelectorAll('.box-lines li')].map(e => e.textContent)).toEqual(['Aorta', 'Left ventricle'])
      expect(view.contentDOM.textContent).not.toMatch(/%%|SR:/)
    }
    expect(text()).toBe(NOTE)
    view.dom.querySelector<HTMLButtonElement>('.box-lines button')!.click()
    expect(boxes).toHaveBeenLastCalledWith('heart.png')
    view.destroy()
  }
  open(NOTE, { markup: 'source' })
  expect(view.contentDOM.textContent).toContain('%%box')
})
it('leaves other lists and code alone', () => {
  expect(findBoxes('![[a.png]]\n- one\n- two %%note%%')).toEqual([])
  expect(findBoxes(`${LIST}\n`)).toEqual([])
  expect(findBoxes(`![[a.png]]\n${LIST}\nmore`)).toEqual([])
  expect(findBoxes(`![[a.png]]\n${LIST}\n\n![[b.png]]\n${LIST}`).map(b => b.target)).toEqual(['a.png', 'b.png'])
  open('```\n' + `![[a.png]]\n${LIST}\n` + '```\n')
  expect(view.dom.querySelector('.box-lines')).toBeNull()
})
it('puts what is written next to them into a paragraph of its own', () => {
  for (const simple of [true, false]) for (const at of [start, end]) {
    open(NOTE, { simple })
    go(at)
    type('x')
    type('y')
    expect(text()).toBe(NOTE.replace(SR, `${SR}\n\nxy`))
    whole()
    undo(view)
    expect(text()).toBe(NOTE)
    view.destroy()
  }
  for (const tail of ['', '\n']) {
    open(`#flashcards\n\n![[heart.png]]\n${LIST}${tail}`)
    cursorDocEnd(view)
    type('x')
    expect(text()).toBe(`#flashcards\n\n![[heart.png]]\n${LIST}\n\nx`)
    whole()
    view.destroy()
  }
  open(NOTE)
})
it('is only deleted on purpose', () => {
  open(NOTE)
  go(end)
  deleteCharBackward(view)
  expect(text()).toBe(NOTE)
  expect([view.state.selection.main.from, view.state.selection.main.to]).toEqual([start, end])
  deleteCharBackward(view)
  expect(text()).toBe('#flashcards\n\n![[heart.png]]\n\n\nend')
  undo(view)
  whole()
  // Pulling the next line up would make it a part of the list.
  go(end + 2)
  deleteCharBackward(view)
  go(end)
  deleteCharForward(view)
  expect(text()).toBe(NOTE)
  // Everything else is as before.
  go(NOTE.length)
  deleteCharBackward(view)
  expect(text()).toBe(NOTE.slice(0, -1))
})
