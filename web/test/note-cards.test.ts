// @vitest-environment jsdom
import { deleteCharBackward, deleteCharForward, insertNewlineAndIndent, moveLineDown, selectAll, undo } from '@codemirror/commands'
import { insertNewlineContinueMarkup } from '@codemirror/lang-markdown'
import { EditorView } from '@codemirror/view'
import { afterEach, expect, it, vi } from 'vitest'
import { parseNote } from '../src/cards/parse.ts'
import { readSettings } from '../src/cards/settings.ts'
import { createState, getText } from '../src/editor.ts'
import { DEFAULTS } from '../src/settings/schema.ts'
import type { LinkHost } from '../src/wikilinks.ts'

const s = readSettings(null)
const SR = '<!--SR:!2030-01-01,9,210-->'
const host = { cards: (text: string) => parseNote('a.md', text, s), html: (text: string) => `<p>${text}</p>`, resolve: () => null, file: () => null } as unknown as LinkHost
let view: EditorView
const open = (text: string, simple = true) => {
  view = new EditorView({ parent: document.body, state: createState(text, () => {}, () => {}, host, { ...DEFAULTS, simple }) })
  return view
}
const go = (at: number, head = at) => view.dispatch({ selection: { anchor: at, head }, userEvent: 'select' })
const type = (insert: string) => view.dispatch(view.state.replaceSelection(insert), { userEvent: 'input.type' })
const enter = () => insertNewlineContinueMarkup(view) || insertNewlineAndIndent(view)
const text = () => getText(view.state)
const schedules = () => parseNote('a.md', text(), s).map(q => q.cards[0]!.schedule?.due ?? null)
afterEach(() => view.destroy())

const NOTE = `#flashcards\n\nCapital?::Bern\n${SR}\n\nLight?\n?\nSun\n${SR}\n\nThe ==sun== shines\n${SR}\n\nend`
it('shows cards, hides when they are due, and changes nothing in the file', () => {
  open(NOTE)
  expect([...view.dom.querySelectorAll('.note-card')].map(e => e.textContent)).toEqual(['Capital?Bern', 'Light?Sun'])
  expect(view.contentDOM.textContent).not.toContain('SR:')
  expect(view.contentDOM.textContent).toContain('shines')
  expect(text()).toBe(NOTE)
  view.destroy()
  open(NOTE, false)
  expect(view.dom.querySelector('.note-card')).toBeNull()
  expect(view.contentDOM.textContent).toContain('SR:')
})

const ONE = `#flashcards\n\nCapital?::Bern\n${SR}`
const end = ONE.indexOf('Bern') + 4
it.each([['at the end of the note', ''], ['with a line below', '\nnext'], ['with an empty line below', '\n\nnext']])('keeps the schedule when someone writes after the card, %s', (_, rest) => {
  open(ONE + rest)
  go(end + SR.length + 1)
  expect(view.state.selection.main.head).toBe(end)
  type('e')
  expect(text()).toBe(`#flashcards\n\nCapital?::Berne\n${SR}${rest}`)
  enter()
  type('more')
  expect(text()).toBe(`#flashcards\n\nCapital?::Berne\n${SR}\nmore${rest}`)
  expect(schedules()[0]).toBe('2030-01-01')
  undo(view); undo(view)
  expect(schedules()[0]).toBe('2030-01-01')
})
it('leaves out the dot of a list', () => {
  open('#flashcards\n\n- Capital?::Bern\n\nend')
  expect(view.dom.querySelector('.note-card')!.textContent).toBe('Capital?Bern')
})
it('puts pasted lines below the schedule', () => {
  open(ONE)
  go(end)
  view.dispatch(view.state.replaceSelection(view.state.toText('!\n\nmore')), { userEvent: 'input.paste' })
  expect(text()).toBe(`#flashcards\n\nCapital?::Bern!\n${SR}\n\nmore`)
  expect(view.state.selection.main.head).toBe(text().length)
})
it('does not delete the schedule from either side', () => {
  open(ONE + '\nnext')
  go(end)
  deleteCharForward(view)
  expect(text()).toBe(ONE + '\nnext')
  go(ONE.length + 1)
  deleteCharBackward(view)
  expect(text()).toBe(ONE + '\nnext')
  expect(view.state.selection.main.head).toBe(end)
  deleteCharBackward(view)
  expect(text()).toBe(`#flashcards\n\nCapital?::Ber\n${SR}\nnext`)
  moveLineDown(view)
  expect(schedules()).toEqual(['2030-01-01'])
})
it('takes an empty line below the card away', () => {
  open(ONE + '\n')
  go(ONE.length + 1)
  deleteCharBackward(view)
  expect(text()).toBe(ONE)
  expect(view.state.selection.main.head).toBe(end)
})
it('deletes the schedule together with the whole card', () => {
  open(ONE + '\n\nnext')
  go(end)
  // What the command for a line does, which needs a real window.
  view.dispatch({ changes: { from: ONE.indexOf('Capital'), to: end + 1 }, userEvent: 'delete.line' })
  expect(text()).toBe('#flashcards\n\n\nnext')
  view.destroy()
  open(ONE + '\n\nnext')
  go(ONE.indexOf('Capital'), end)
  deleteCharBackward(view)
  expect(text()).toBe('#flashcards\n\n\n\nnext')
  selectAll(view)
  deleteCharBackward(view)
  expect(text()).toBe('')
})
it('works with Windows line ends, and with the comment on the same line', () => {
  open((ONE + '\nx').replaceAll('\n', '\r\n'))
  go(end)
  enter()
  expect(text()).toBe(`#flashcards\r\n\r\nCapital?::Bern\r\n${SR}\r\n\r\nx`)
  view.destroy()
  open(`#flashcards\n\nCapital?::Bern ${SR}`)
  go(end)
  type('e')
  enter()
  expect(text()).toBe(`#flashcards\n\nCapital?::Berne ${SR}\n`)
})
it('explains errors of the browser in clear words, and leaves those of Topaz as they are', async () => {
  const { problemOf } = await import('../src/problem.ts')
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
  expect(problemOf(new Error('This username is taken'))).toBe('This username is taken')
  expect(problemOf(new TypeError("Cannot read properties of undefined (reading 'x')"))).toMatch(/^That did not work/)
  expect(problemOf(new DOMException('x', 'QuotaExceededError'))).toMatch(/no room left/)
  expect(quiet).toHaveBeenCalledTimes(2)
  quiet.mockRestore()
})
