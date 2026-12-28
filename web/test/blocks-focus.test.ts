// @vitest-environment jsdom
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { expect, it } from 'vitest'
import { richBlocks } from '../src/blocks.ts'

const wait = (ms: number) => new Promise(done => setTimeout(done, ms))

it('leads to the text of a formula, also if the news of a lost focus came late', async () => {
  const view = new EditorView({ parent: document.body, state: EditorState.create({ doc: 'Text\n\n$$\nx^2\n$$\n\nEnd', extensions: [richBlocks] }) })
  view.focus()
  view.dispatch({ selection: { anchor: 1 } })
  await wait(40)
  expect(view.dom.querySelector('.math-block')).not.toBeNull()
  // What CodeMirror sends when the focus is gone, although it is back.
  view.dispatch({ effects: view.state.facet(EditorView.focusChangeEffect).map(f => f(view.state, false)!) })
  view.dispatch({ selection: { anchor: 8 } })
  await wait(40)
  expect(view.hasFocus).toBe(true)
  expect(view.dom.querySelector('.math-block')).toBeNull()
  view.destroy()
})
