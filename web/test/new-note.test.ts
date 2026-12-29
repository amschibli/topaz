import { describe, expect, it } from 'vitest'
import { nameFor } from '../src/workspace/NameNotice.tsx'
import { freeName } from '../src/workspace/NewNote.tsx'

const vault = (...paths: string[]) => ({ notes: new Map(paths.map(p => [p, {}])) }) as unknown as Parameters<typeof freeName>[0]
it('finds a name for a note without one', () => {
  expect(freeName(vault(), '', 'New note')).toBe('New note')
  expect(freeName(vault('new note.md', 'New note 2.md'), '', 'New note')).toBe('New note 3')
  expect(freeName(vault('New note.md'), 'School', 'New note')).toBe('New note')
  expect(freeName(vault('School/New note.md'), 'School', 'New note')).toBe('New note 2')
})

describe('a name from the first line', () => {
  const suggest = (path: string, text: string, others: string[] = []) => nameFor({ notes: new Map([...others, path].map(p => [p, { path: p, text: p === path ? text : '' }])) } as never, path)
  it('is only for notes that nobody has named', () => {
    expect(suggest('Bio/New note 2.md', '---\ntags: [a]\n---\n\n# **Cell** division\n\ntext')).toBe('Cell division')
    expect(suggest('Neue Notiz.md', 'Für morgen: Käse')).toBe('Für morgen Käse')
    expect(suggest('New note about cells.md', 'Cells')).toBeNull()
    expect(suggest('Cells.md', 'Division')).toBeNull()
  })
  it('gets a number if it is taken, and is left out if it says nothing', () => {
    expect(suggest('Bio/New note.md', 'Cells', ['Bio/cells.md'])).toBe('Cells 2')
    for (const text of ['', '\n\n', '---', '***', '| a | b |\n', '![[a.png]]\ntext', '```js\nx\n```', 'New note']) expect(suggest('New note.md', text), text).toBeNull()
  })
})
