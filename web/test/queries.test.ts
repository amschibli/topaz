// @vitest-environment jsdom
import { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { findRich } from '../src/blocks.ts'
import { createState } from '../src/editor.ts'
import { isSavedSearch, onQueries, showQuery } from '../src/queries.ts'
import { enrich } from '../src/rich.ts'
import { readingHtml } from '../src/Reading.tsx'
import { find } from '../src/search.ts'

const notes = new Map([['A/web1.md', '#server nginx'], ['A/web2.md', '#server'], ['list.md', '```query\ntag:server\n```\n#server']])
let changed = () => {}
let stop = () => {}
const show = vi.fn()
beforeEach(() => {
  vi.useFakeTimers()
  stop = onQueries({ base: { files: () => [], href: () => null, edit: () => {} }, find: (q, limit) => find([...notes].map(([path, text]) => ({ path, text })), q, { limit }), watch: fn => { changed = fn; return () => { changed = () => {} } }, show })
})
afterEach(() => { stop(); vi.useRealTimers(); document.body.replaceChildren() })
const list = (query: string, source?: string) => { const el = document.createElement('div'); document.body.append(el); showQuery(el, query, source); return el }
const names = (el: HTMLElement) => [...el.querySelectorAll('a')].map(a => a.textContent)

it('lists the notes that match, without the one it is in', () => {
  const el = list('tag:server', 'list.md')
  expect(names(el)).toEqual(['web1', 'web2'])
  expect(el.querySelector('.live-head')!.textContent).toBe('tag:server2 notes')
  expect(el.querySelector('a')!.getAttribute('href')).toBe('#/A/web1.md')
  expect(names(list('tag:server\n  nginx'))).toEqual(['web1'])
})
it('follows changes, and forgets lists that are gone', () => {
  const el = list('tag:server', 'list.md')
  notes.set('A/web3.md', '#server')
  changed(); vi.advanceTimersByTime(1100)
  expect(names(el)).toEqual(['web1', 'web2', 'web3'])
  el.remove()
  notes.delete('A/web3.md')
  changed(); vi.advanceTimersByTime(1100)
  expect(names(el)).toEqual(['web1', 'web2', 'web3'])
})
it('shows text from notes only as text', () => {
  notes.set('<img src=x>.md', '#bad')
  const el = list('tag:bad')
  expect(el.querySelector('img')).toBeNull()
  expect(names(el)).toEqual(['<img src=x>'])
  notes.delete('<img src=x>.md')
})
it('works in the editor and in the reading view', () => {
  const text = 'a\n\n```query\ntag:server\n```\n'
  expect(findRich(createState(text, () => {}, () => {})).map(r => [r.kind, r.code])).toEqual([['query', 'tag:server']])
  const view = new EditorView({ state: createState(text, () => {}, () => {}), parent: document.body })
  expect(names(view.dom)).toEqual(['web1', 'web2', 'list'])
  view.destroy()
  const el = document.createElement('div')
  el.innerHTML = readingHtml(text, { href: () => null, image: () => null } as never)
  document.body.append(el)
  enrich(el, true)
  expect(names(el)).toEqual(['web1', 'web2', 'list'])
})
it('finds by a part of the path, as Obsidian does', () => {
  expect(names(list('path:"a/web"'))).toEqual(['web1', 'web2'])
  expect(names(list('tag:server -path:web2'))).toEqual(['web1', 'list'])
})
it('takes only saved searches that make sense', () => {
  expect([{ name: 'a', query: 'b' }, { name: '', query: 'b' }, { name: 'a' }, null].map(isSavedSearch)).toEqual([true, false, false, false])
})
