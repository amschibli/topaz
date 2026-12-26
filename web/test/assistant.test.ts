import { describe, expect, it } from 'vitest'
import { diffLines } from '../src/ai/diff.ts'
import { applyEdits, lostSchedules, rank, readNote, readProposal, searchNotes } from '../src/ai/tools.ts'
import { LinkIndex } from '../src/links.ts'
import { connect } from '../src/meta.ts'

function vaultOf(files: Record<string, string>): any {
  const notes = new Map(Object.entries(files).map(([path, text]) => [path, { path, text }]))
  const links = new LinkIndex(notes.keys())
  return { notes, links, connections: connect(notes as any, links) }
}
const vault = vaultOf({
  'Biology/Leaf.md': '#bio\nLeaves use light.\nChlorophyll::green pigment\n<!--SR:!2027-01-01,3,250-->\n',
  'Garden.md': 'Water the plants. See [[Leaf]].\nThe light is good.',
  'Win.md': 'one\r\ntwo\r\nthree\r\n', 'Empty.md': '', 'Long.md': 'x'.repeat(70_000),
})

describe('what the AI can look up', () => {
  it('finds notes, best first, without schedules', () => {
    expect(rank(vault.notes.values(), 'chlorophyll light?').map(h => h.path)).toEqual(['Biology/Leaf.md', 'Garden.md'])
    const { text, found } = searchNotes(vault, { query: 'pigments 250' })
    expect(found).toBe(1)
    expect(text).toBe('Biology/Leaf.md\n  Chlorophyll::green pigment')
    expect(searchNotes(vault, { query: '', tag: '#bio' }).text).toBe('Biology/Leaf.md')
    expect(searchNotes(vault, { query: 'light', folder: 'biology/' }).found).toBe(1)
    expect(searchNotes(vault, { query: 'zebra' }).found).toBe(0)
    expect(() => searchNotes(vault, {})).toThrow()
  })
  it('reads notes by path or name, long ones in parts', () => {
    expect(readNote(vault, { path: 'leaf' })).toMatchObject({ path: 'Biology/Leaf.md', text: expect.stringContaining('Linked from: Garden.md') })
    expect(readNote(vault, { path: 'Long.md' }).text).toContain('offset 30000 of 70000')
    expect(readNote(vault, { path: 'Long.md', offset: 60_000 }).text).not.toContain('offset')
    expect(() => readNote(vault, { path: 'Nope' })).toThrow(/no note/)
    expect(() => readNote(vault, { path: '' })).toThrow(/no note/)
  })
})

describe('what the AI can propose', () => {
  const edit = (path: string, ...edits: [string, string][]) => readProposal(vault, 'propose_edit', { path, summary: 's', edits: edits.map(([old_text, new_text]) => ({ old_text, new_text })) })
  it('accepts only edits that fit the note exactly', () => {
    expect(edit('Garden', ['good', 'bad'])).toMatchObject({ kind: 'edit', path: 'Garden.md' })
    expect(() => edit('Garden', ['missing', 'x'])).toThrow(/not in the note/)
    expect(() => edit('Garden', ['t', 'x'])).toThrow(/more than once/)
    expect(() => edit('Garden', ['good', 'good'])).toThrow(/change nothing/)
    expect(() => edit('Garden', ['', 'x'])).toThrow(/empty/)
    expect(edit('Empty', ['', 'x'])).toMatchObject({ path: 'Empty.md' })
    expect(() => readProposal(vault, 'propose_edit', { path: 'Garden', edits: [{ old_text: 'a' }] })).toThrow(/incomplete/)
  })
  it('keeps Windows line ends and takes $ literally', () => {
    expect(applyEdits('one\r\ntwo\r\n', [{ old_text: 'one\ntwo', new_text: '1\n$&\n2' }])).toBe('1\r\n$&\r\n2\r\n')
  })
  it('creates notes only at free and valid paths', () => {
    const create = (path: string, content = 'x') => readProposal(vault, 'propose_note', { path, content })
    expect(create('/New/Note')).toEqual({ kind: 'create', path: 'New/Note.md', content: 'x' })
    expect(() => create('garden.md')).toThrow(/exists/)
    for (const bad of ['', '../x.md', '.obsidian/x.md', 'a/../../b.md']) expect(() => create(bad), bad).toThrow()
    expect(() => create('a.md', ' ')).toThrow(/content/)
  })
  it('notices lost schedules of flashcards', () => {
    const sr = '<!--SR:!2027-01-01,3,250-->'
    expect(lostSchedules(`a\n${sr}\n${sr}`, `b\n${sr}`)).toBe(1)
    expect(lostSchedules(`a\n${sr}`, `${sr}\nb`)).toBe(0)
  })
})

it('compares line by line', () => {
  const show = (a: string, b: string) => diffLines(a, b).map(l => ({ same: ' ', old: '-', new: '+', gap: '~' })[l.kind] + l.text).join('|')
  expect(show('1\n2\n3\n4\n5\n6\n7\n8\n9', '1\n2\n3\n4\nfive\n6\n7\n8\n9')).toBe('~| 3| 4|-5|+five| 6| 7|~'.replace(/^~\||\|~$/g, ''))
  expect(show('a\nb\nc', 'a\nc\nd')).toBe(' a|-b| c|+d')
  expect(show('a\n1\n2\n3\n4\n5\n6\nb', 'A\n1\n2\n3\n4\n5\n6\nB')).toBe('-a|+A| 1| 2|~| 5| 6|-b|+B')
})
