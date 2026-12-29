// @vitest-environment jsdom
import { undo } from '@codemirror/commands'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorView } from '@codemirror/view'
import { expect, it } from 'vitest'
import { createState, getText, replaceText } from '../src/editor.ts'
import { decorate, justOpened } from '../src/livePreview.ts'

// jsdom draws nothing, so nothing has a place.
Range.prototype.getClientRects = () => [] as unknown as DOMRectList
const make = (text: string) => createState(text, () => {}, () => {})

/** What a reader sees: the text minus everything a decoration replaces. */
function visible(text: string, cursor: number | null) {
  let state = make(text)
  if (cursor !== null) state = state.update({ selection: { anchor: cursor } }).state
  ensureSyntaxTree(state, text.length, 5000)
  let out = ''
  let pos = 0
  decorate(state, [{ from: 0, to: text.length }], cursor !== null).between(0, text.length, (from, to, d) => {
    if (d.spec.class || from === to) return
    out += text.slice(pos, from)
    pos = to
  })
  return out + text.slice(pos)
}

it.each([
  ['LF', 'a\nb\n'], ['CRLF', 'a\r\nb\r\n'], ['mixed', 'a\r\nb\nc'], ['lone CR', 'a\rb\nc'], ['BOM', '\uFEFFa\n'],
  ['spaced repetition', 'Q::A\n<!--SR:!2026-12-28,3,250-->\nX:::Y\n<!--SR:!2026-12-27,2,230!2026-12-29,4,250-->\n'],
  ['odd spacing', '---\na:   1\n---\n\n*  item  \n\t- [ ]  x\t\n\n\n'],
])('opening a note never changes it: %s', (_, text) => {
  expect(getText(make(text))).toBe(text)
})

it('applies server text exactly, including CRLF', () => {
  const view = new EditorView({ state: make('a\r\nb\r\nc\r\n') })
  replaceText(view, 'a\r\nB\r\nnew\r\nc\r\n')
  expect(getText(view.state)).toBe('a\r\nB\r\nnew\r\nc\r\n')
  view.destroy()
})

it('hides syntax except on the active line', () => {
  const text = '# Title\n**bold** and [x](https://e.com)\n'
  expect(visible(text, null)).toBe('Title\nbold and x\n')
  expect(visible(text, 0)).toBe('# Title\nbold and x\n')
  expect(visible(text, 10)).toBe('Title\n**bold** and [x](https://e.com)\n')
})

it('leaves wikilinks, code and frontmatter alone', () => {
  const text = '---\ntags: [a]\n---\n[[Note]]\n\n```\n**raw**\n```\n'
  expect(visible(text, null)).toBe(text)
})

it('ticks a task by changing one character', () => {
  const view = new EditorView({ state: make('text\n\n- [ ] do it\n'), parent: document.body })
  const box = view.dom.querySelector<HTMLInputElement>('.md-task')!
  box.click()
  expect(getText(view.state)).toBe('text\n\n- [x] do it\n')
  view.destroy()
})

it('leaves a picture on the first line as it is when a note opens, until someone goes there or writes', () => {
  const host = { resolve: () => null, file: (t: string) => '/api/attachment?path=' + t, suggestions: () => [], html: () => '', embed: () => null, follow() {}, searchTag() {}, attach() {} }
  const view = new EditorView({ state: createState('![[board.jpg]]\ntext\n$$x$$\n', () => {}, () => {}, host), parent: document.body })
  view.focus()
  expect(view.hasFocus).toBe(true)
  const picture = () => !!view.dom.querySelector('.md-media img')
  // The properties at the top are skipped by the app itself, not by the user.
  view.dispatch({ selection: { anchor: 0 } })
  expect(picture()).toBe(true)
  view.dispatch({ selection: { anchor: 1 }, userEvent: 'select' })
  expect(picture()).toBe(false)
  view.dispatch({ selection: { anchor: 16 }, userEvent: 'select' })
  expect(picture()).toBe(true)
  // Opened again with the cursor still on the picture.
  view.dispatch({ selection: { anchor: 1 }, userEvent: 'select' })
  view.dispatch({ effects: justOpened.of(null) })
  expect(picture()).toBe(true)
  view.dispatch({ changes: { from: 0, insert: 'a ' }, userEvent: 'input.type' })
  expect(picture()).toBe(false)
  view.destroy()
})
it.each([['CRLF', 'one\r\ntwo\r\n', 'a\nb', 'onea\r\nb\r\ntwo\r\n'], ['LF', 'one\ntwo\n', 'a\r\nb\r\nc', 'onea\nb\nc\ntwo\n'], ['mixed', 'one\r\ntwo\n', 'a\nb', 'onea\nb\r\ntwo\n']])('text that is put in gets the line ends of the note: %s', (_, text, put, want) => {
  const view = new EditorView({ state: make(text) })
  view.dispatch({ selection: { anchor: 3 } })
  view.dispatch(view.state.replaceSelection(put))
  expect(getText(view.state)).toBe(want)
  expect(view.state.sliceDoc(0, view.state.selection.main.head)).toBe(want.slice(0, want.indexOf(put.at(-1)!, 4) + 1))
  undo(view)
  expect(getText(view.state)).toBe(text)
  view.destroy()
})
