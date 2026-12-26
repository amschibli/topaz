import { expect, it } from 'vitest'
import { COLORS, groupNotes } from '../src/graphColors.ts'

const note = (path: string, text = '') => ({ path, text })
it('gives each top folder a color, and keeps them when notes are added', () => {
  const notes = [note('Work/a.md'), note('Work/x/b.md'), note('Home/c.md'), note('d.md')]
  const g = groupNotes(notes, 'folder')
  expect(g.names).toEqual(['Home', 'Work'])
  expect(['Work/x/b.md', 'Home/c.md', 'd.md', 'gone.md'].map(g.of)).toEqual([1, 0, -1, -1])
  expect(groupNotes([...notes, note('Home/e.md'), note('Home/f.md')], 'folder').names).toEqual(['Home', 'Work'])
})
it('looks deeper if all is in one folder', () => {
  expect(groupNotes([note('Vault/A/1.md'), note('Vault/B/2.md'), note('Vault/3.md')], 'folder').names).toEqual(['A', 'B'])
  expect(groupNotes([note('Vault/1.md'), note('Vault/2.md')], 'folder').names).toEqual(['Vault'])
})
it('leaves the smallest groups gray if there are too many', () => {
  const notes = Array.from({ length: 12 }, (_, i) => Array.from({ length: i + 1 }, (_, n) => note(`F${String(i).padStart(2, '0')}/${n}.md`))).flat()
  const g = groupNotes(notes, 'folder')
  expect(g.names).toHaveLength(COLORS)
  expect(g.names[0]).toBe('F04')
  expect(g.of('F03/0.md')).toBe(-1)
})
it('colors by the first tag that has a color', () => {
  const g = groupNotes([note('a.md', '#Linux/web and #todo'), note('b.md', '#linux'), note('c.md', 'none')], 'tag')
  expect(g.names).toEqual(['linux'])
  expect(['a.md', 'b.md', 'c.md'].map(g.of)).toEqual([0, 0, -1])
  expect(groupNotes([note('A/a.md', '#x')], 'none')).toMatchObject({ names: [] })
})
it('spends no color on a tag that no note would show', () => {
  // "b" is only on a note that already has the color of "a", so the ninth tag gets its place.
  const g = groupNotes([note('0.md', '#a #b'), ...'cdefghi'.split('').map(x => note(x + '.md', '#' + x))], 'tag')
  expect(g.names).toEqual(['a', 'c', 'd', 'e', 'f', 'g', 'h', 'i'])
  expect(g.of('0.md')).toBe(0)
})
