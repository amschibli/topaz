import { expect, it } from 'vitest'
import { findPathLinks, findWikilinks, LinkIndex, relink } from '../src/links.ts'
import { fold, search } from '../src/search.ts'

it('finds links with headings, aliases and table escapes, but not in code', () => {
  const text = '[[A]] ![[B#Part one|the b]] `[[no]]` [[C\\|c]] [[#Here]] [[]]\n```\n[[no]]\n```\n[[D]]\n~~~\n[[no]]'
  expect(findWikilinks(text).map(l => [l.target, l.heading, l.alias])).toEqual([
    ['A', '', ''], ['B', 'Part one', 'the b'], ['C', '', 'c'], ['', 'Here', ''], ['D', '', ''],
  ])
})

it('resolves names and paths like Obsidian', () => {
  const ix = new LinkIndex(['Note.md', 'a/Dup.md', 'b/Dup.md', 'a/deep/Only.md', 'v1.2.md'])
  expect(ix.resolve('note', 'a/x.md')).toBe('Note.md')
  expect(ix.resolve('Dup', 'b/x.md')).toBe('b/Dup.md')
  expect(ix.resolve('Dup', 'x.md')).toBe('a/Dup.md')
  expect(ix.resolve('deep/Only', 'x.md')).toBe('a/deep/Only.md')
  expect(ix.resolve('v1.2', 'x.md')).toBe('v1.2.md')
  expect(ix.resolve('Missing', 'x.md')).toBeNull()
  expect(ix.linkText('b/Dup.md', 'x.md')).toBe('b/Dup')
})

it('keeps every link pointing at the same note after a rename', () => {
  const notes = [
    { path: 'Old.md', text: 'self [[Old#H]]' },
    { path: 'Ref.md', text: '[[old|alias]] `[[Old]]` ![[Old#H\\|x]] [[Other]] [[Old.png]]' },
    { path: 'a/Other.md', text: '' },
  ]
  expect(Object.fromEntries(relink(notes, new Map([['Old.md', 'b/New.md']])))).toEqual({
    'b/New.md': 'self [[New#H]]',
    'Ref.md': '[[New|alias]] `[[Old]]` ![[New#H\\|x]] [[Other]] [[Old.png]]',
  })
  // The new name would capture links meant for another note.
  expect(relink(notes, new Map([['Old.md', 'Other.md']])).get('Ref.md')).toContain('[[a/Other]]')
})

it('searches names and text, ignoring case and accents', () => {
  const notes = [
    { path: 'Español.md', text: 'uno' },
    { path: 'x.md', text: 'first\nEl ESPAÑOL es fácil\nlast' },
    { path: 'y.md', text: 'nothing' },
  ]
  expect(search(notes, 'espanol').map(h => h.path)).toEqual(['Español.md', 'x.md'])
  expect(search(notes, 'facil espanol')[0]!.snippet).toEqual({ text: 'El ESPAÑOL es fácil', marks: [[3, 10], [14, 19]] })
  expect(search(notes, '"es facil"').map(h => h.path)).toEqual(['x.md'])
  expect(search(notes, '"facil es"')).toEqual([])
  for (const s of ['İstanbul', '한국어', 'ß', '👩‍🔬 é']) expect(fold(s)).toHaveLength(s.length)
})

it('stays fast on a large vault', () => {
  const notes = Array.from({ length: 5000 }, (_, i) => ({ path: `n${i}.md`, text: `Zeile ${i} über Pflanzen\n`.repeat(100) }))
  search(notes, 'warm up')
  const t = performance.now()
  expect(search(notes, 'pflanzen 4999')[0]!.path).toBe('n4999.md')
  expect(performance.now() - t).toBeLessThan(500)
})
it('does not take what follows a line like ```js in a block of code for the end of it', () => {
  expect(findWikilinks('```\n[[a]]\n```js\n[[b]]\n```\r\n[[c]]').map(l => l.target)).toEqual(['c'])
})
it('follows files with brackets in their name', () => {
  expect(findPathLinks('[a](<x (1).pdf>) [b](y%20(2).pdf) [c](z.md#h)').map(l => l.target)).toEqual(['x (1).pdf', 'y (2).pdf', 'z.md'])
})
