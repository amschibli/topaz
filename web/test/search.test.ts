import { describe, expect, it } from 'vitest'
import { mistakes } from '../src/fuzzy.ts'
import { filterOf, find, readQuery, search, withFilter } from '../src/search.ts'

const day = (s: string) => new Date(s + 'T10:00').getTime()
const now = new Date('2026-12-25T15:00')
const notes = [
  { path: 'School/Netzwerk.md', text: '# Router\nThe OSI model #exam' },
  { path: 'School/Year 2/Biology.md', text: '#exam/bio Photosynthesis in plants\n## Netzwerkkabel\n' },
  { path: 'Work/Server.md', text: 'rm -rf /tmp/x\nafter:nginx.service path:/etc\nplants' },
  { path: 'Daily/2026-10-14.md', text: 'Talked about plants' },
  { path: 'Schoolbook.md', text: 'plants plants' },
]
const times = new Map([['School/Netzwerk.md', day('2026-12-25')], ['School/Year 2/Biology.md', day('2026-12-20')], ['Work/Server.md', day('2025-03-01')], ['Daily/2026-10-14.md', day('2026-12-24')], ['Schoolbook.md', day('2026-11-02')]])
const paths = (q: string) => find(notes, q, { times, now }).hits.map(h => h.path.split('/').at(-1)!.replace('.md', ''))

describe('filters', () => {
  it('by folder, with everything below it', () => {
    expect(paths('folder:School')).toEqual(['Netzwerk', 'Biology'])
    expect(paths('folder:"school/year 2"')).toEqual(['Biology'])
    expect(paths('plants -folder:School')).toEqual(['2026-10-14', 'Schoolbook', 'Server'])
  })
  it('by the time of the last change, and by the day in the name', () => {
    expect(paths('changed:today')).toEqual(['Netzwerk'])
    expect(paths('changed:7d')).toEqual(['Netzwerk', '2026-10-14', 'Biology'])
    expect(paths('changed:2026-10')).toEqual(['2026-10-14'])
    expect(paths('changed:2025')).toEqual(['Server'])
    expect(paths('after:2026-11-02 before:2026-12-24')).toEqual(['Biology', 'Schoolbook'])
    expect(paths('plants before:1y')).toEqual(['Server'])
    // Without known times only the name counts.
    expect(find(notes, 'changed:2026', { now }).hits.map(h => h.path)).toEqual(['Daily/2026-10-14.md'])
  })
  it('by tag, and without some words', () => {
    expect(paths('tag:exam')).toEqual(['Netzwerk', 'Biology'])
    expect(paths('-tag:#exam plants')).toEqual(['2026-10-14', 'Schoolbook', 'Server'])
    expect(paths('plants -"talked about"')).toEqual(['Biology', 'Schoolbook', 'Server'])
  })
  it('leaves commands and settings alone, and dates that are half typed', () => {
    expect(paths('rm -rf')).toEqual(['Server'])
    expect(paths('after:nginx.service')).toEqual(['Server'])
    expect(paths('path:/etc')).toEqual(['Server'])
    expect(paths('plants after:')).toHaveLength(4)
    expect(paths('plants after:2026-1')).toHaveLength(4)
    expect(paths('plants changed:2026-13')).toHaveLength(4)
    expect(paths('folder:')).toEqual([])
    for (const q of ['"', '-"', '-', 'tag:"', '- "a']) expect(() => paths(q), q).not.toThrow()
  })
  it('can be read from and written into the search', () => {
    expect(filterOf('a folder:"Year 2" b -tag:x', 'folder')).toBe('Year 2')
    expect(filterOf('a -tag:x', 'tag')).toBe('')
    expect(withFilter('plants  folder:A x', 'folder', 'Year 2')).toBe('plants x folder:"Year 2"')
    expect(withFilter('plants folder:"Year 2"', 'folder', '')).toBe('plants')
    expect(withFilter('"two  words" -tag:x', 'tag', 'y')).toBe('"two words" -tag:x tag:y')
    expect(readQuery('New note folder:Work after:2026').plain).toBe('New note')
    expect(readQuery('"New note" -"old one"').plain).toBe('New note')
    // As a phone types it, in English and German.
    expect(paths('“in plants”')).toEqual(['Biology'])
    expect(paths('plants -«talked about» folder:„Daily“')).toEqual([])
    expect(withFilter('plants folder:«Year 2»', 'folder', 'A')).toBe('plants folder:A')
  })
})

it('puts names first, then headings, then the newest', () => {
  expect(paths('netzwerk')).toEqual(['Netzwerk', 'Biology'])
  expect(paths('plants')).toEqual(['2026-10-14', 'Biology', 'Schoolbook', 'Server'])
  const many = Array.from({ length: 100 }, (_, i) => ({ path: `n${i}.md`, text: 'word' }))
  expect(find(many, 'word')).toMatchObject({ total: 100, instead: [] })
  expect(find(many, 'word').hits).toHaveLength(60)
  expect(find([{ path: 'a.md', text: 'word' }, { path: 'b.md', text: 'x\n#tag word\n### My Word' }, { path: 'c.md', text: '# word' }], 'word').hits.map(h => h.path)).toEqual(['b.md', 'c.md', 'a.md'])
})

describe('typing mistakes', () => {
  it('counts them', () => {
    expect(mistakes('netzwrk', 'netzwerk', 1)).toBe(1)
    expect(mistakes('netwzerk', 'netzwerk', 1)).toBe(1)
    expect(mistakes('etzwerk', 'netzwerk', 1)).toBe(1)
    expect(mistakes('netzwerkk', 'netzwerk', 1)).toBe(1)
    expect(mistakes('netzwrk', 'netzwerkkabel', 1)).toBe(1.5)
    expect(mistakes('fotosintese', 'photosynthesis', 2)).toBe(Infinity)
    expect(mistakes('haus', 'baum', 1)).toBe(Infinity)
  })
  it('tries similar words if one is nowhere', () => {
    const r = find(notes, 'photosyntesis', { now })
    expect(r.instead).toEqual([['photosyntesis', ['photosynthesis']]])
    expect(r.hits[0]).toMatchObject({ path: 'School/Year 2/Biology.md', snippet: { marks: [[10, 24]] } })
    expect(find(notes, 'plnats netzwrk').instead).toEqual([['plnats', ['plants']], ['netzwrk', ['netzwerk']]])
    expect(find(notes, 'plnats folder:Work').hits.map(h => h.path)).toEqual(['Work/Server.md'])
  })
  it('only then', () => {
    expect(find(notes, 'plant').instead).toEqual([])
    // Both are somewhere, but never together.
    expect(find(notes, 'nginx photosynthesis')).toEqual({ hits: [], total: 0, instead: [] })
    for (const q of ['"plnats"', 'ozi', '10.4.0.1', 'zzzzzzzz', 'plnats folder:Nowhere']) expect(find(notes, q), q).toEqual({ hits: [], total: 0, instead: [] })
  })
  it('stays fast on a large vault', () => {
    const letters = (n: number) => Array.from({ length: 7 }, (_, i) => String.fromCharCode(97 + (Math.floor(n / 7 ** i) * 11 + i * 5) % 26)).join('')
    const many = Array.from({ length: 4000 }, (_, i) => ({ path: `n${i}.md`, text: Array.from({ length: 300 }, (_, j) => letters((i * 37 + j * 101) % 60_000)).join(' ') + (i === 7 ? ' photosynthesis' : '') }))
    search(many, 'warm up')
    const start = performance.now()
    expect(find(many, 'photosyntesis', { version: '1' }).hits.map(h => h.path)).toEqual(['n7.md'])
    const first = performance.now()
    find(many, 'photosyntesi', { version: '1' })
    console.log(`first ${Math.round(first - start)} ms, then ${Math.round(performance.now() - first)} ms`)
    expect(performance.now() - start).toBeLessThan(2500)
  })
})
it('finds letters that a Mac or a PDF wrote as two characters', () => {
  const two = (s: string) => s.normalize('NFD')
  const notes = [{ path: two('Übung Prüfung.md'), text: two('Erste Zeile für uns\nDie Lösung für die Prüfung steht hier') }]
  for (const q of ['Lösung', 'losung', two('Lösung')]) {
    const hit = find(notes, q).hits[0]!
    expect(notes[0]!.text.slice(hit.at!.from, hit.at!.to)).toBe(two('Lösung'))
    expect(hit.snippet!.text).toBe(two('Die Lösung für die Prüfung steht hier'))
    expect(hit.snippet!.marks.map(([a, b]) => hit.snippet!.text.slice(a, b))).toEqual([two('Lösung')])
  }
  expect(find(notes, 'Übung').total).toBe(1)
  expect(find(notes, '"für die Prüfung"').total).toBe(1)
})
