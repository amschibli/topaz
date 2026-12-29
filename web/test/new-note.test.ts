import { expect, it } from 'vitest'
import { freeName } from '../src/workspace/NewNote.tsx'

const vault = (...paths: string[]) => ({ notes: new Map(paths.map(p => [p, {}])) }) as unknown as Parameters<typeof freeName>[0]
it('finds a name for a note without one', () => {
  expect(freeName(vault(), '', 'New note')).toBe('New note')
  expect(freeName(vault('new note.md', 'New note 2.md'), '', 'New note')).toBe('New note 3')
  expect(freeName(vault('New note.md'), 'School', 'New note')).toBe('New note')
  expect(freeName(vault('School/New note.md'), 'School', 'New note')).toBe('New note 2')
})
