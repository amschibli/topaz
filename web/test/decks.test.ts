// @vitest-environment jsdom
import { createElement } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { Decks } from '../src/cards/Decks.tsx'
import { DEFAULTS } from '../src/cards/settings.ts'
import type { Vault } from '../src/vault.ts'

const note = { path: 'Web.md', text: '#flashcards/web\n\n## HTML\na::b\n\n## React\nc::d\n' }
const vault = { notes: new Map([[note.path, note]]), findFile: () => null, subscribe: () => () => {} } as unknown as Vault

function show() {
  const box = document.createElement('div')
  const root = createRoot(box)
  flushSync(() => root.render(createElement(Decks, { vault, dbName: 'test', config: { settings: DEFAULTS, problem: null }, day: '2026-12-27', onOpen() {}, onAiSettings() {} })))
  return {
    names: () => [...box.querySelectorAll('.deck-name')].map(x => x.textContent),
    toggle: (name: string) => flushSync(() => box.querySelector<HTMLElement>(`[aria-label="Subdecks of “${name}”"]`)!.click()),
    close: () => root.unmount(),
  }
}

it('keeps subdecks closed until they are opened, and remembers it', () => {
  localStorage.clear()
  const first = show()
  expect(first.names()).toEqual(['flashcards', 'web'])
  first.toggle('web')
  expect(first.names()).toEqual(['flashcards', 'web', 'HTML', 'React'])
  first.close()
  const again = show()
  expect(again.names()).toEqual(['flashcards', 'web', 'HTML', 'React'])
  again.toggle('web')
  expect(again.names()).toEqual(['flashcards', 'web'])
  again.toggle('flashcards')
  expect(again.names()).toEqual(['flashcards'])
  again.close()
})
