// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { linksFor } from '../src/embeds.ts'
import { LinkIndex } from '../src/links.ts'
import { appendQuote, findIn, flow, keepSpot, marksIn, pageAt, pdfLink, placeText, quote, readPages, readPlace, readSpot, textOf, topsOf, type Selection, whole } from '../src/pdf/place.ts'
import { readingHtml } from '../src/Reading.tsx'
import { fold } from '../src/search.ts'

it('reads and writes places as Obsidian does', () => {
  expect(readPlace('page=3&selection=4,0,5,12')).toEqual({ page: 3, selection: [4, 0, 5, 12] })
  expect(readPlace('page=3&selection=4,0,5,12&color=yellow')!.selection).toEqual([4, 0, 5, 12])
  expect(readPlace('page=12')).toEqual({ page: 12, selection: null })
  // The end is before the beginning, or something is missing.
  expect(['page=3&selection=5,0,4,1', 'page=3&selection=4,2,4,2', 'page=3&selection=1,2'].map(s => readPlace(s)!.selection)).toEqual([null, null, null])
  expect(['', 'page=0', 'page=x', 'Heading', 'mypage=3'].map(readPlace)).toEqual([null, null, null, null, null])
  expect(placeText({ page: 3, selection: [4, 0, 5, 12] })).toBe('page=3&selection=4,0,5,12')
  expect(pdfLink('Books/Bio 1.pdf', { page: 2, selection: null })).toBe('[[Books/Bio 1.pdf#page=2|Bio 1, page 2]]')
})
it('makes quotes of text that is spread over lines', () => {
  expect(flow('Das Chloro-\nphyll ist   grün.\nNord-\nSüd')).toBe('Das Chlorophyll ist grün. Nord- Süd')
  expect(quote('a\nb', '[[x]]')).toBe('> a b\n>\n> [[x]]\n')
  expect(appendQuote('', '> a\n')).toBe('> a\n')
  expect(appendQuote('text\n\n\n', '> a\n')).toBe('text\n\n> a\n')
  expect(appendQuote('one\r\ntwo\r\n', '> a\n>\n')).toBe('one\r\ntwo\r\n\r\n> a\r\n>\r\n')
})
it('finds the places that notes link to', () => {
  const notes = [
    { path: 'a.md', text: 'x [[Bio.pdf#page=2&selection=5,0,5,3|Bio]] and [[Bio.pdf]]\n`[[Bio.pdf#page=9]]`' },
    { path: 'b/c.md', text: '[[Bio.pdf#page=1]] [[Other.pdf#page=1]] [[note#page=1]]' },
  ]
  const marks = marksIn(notes, 'Books/Bio.pdf', t => 'Books/' + t)
  expect(marks.map(m => [m.note, placeText(m.place)])).toEqual([['b/c.md', 'page=1'], ['a.md', 'page=2&selection=5,0,5,3']])
  expect(notes[0]!.text.slice(marks[1]!.from, marks[1]!.to)).toBe('[[Bio.pdf#page=2&selection=5,0,5,3|Bio]]')
})
it('knows which page is where', () => {
  const tops = topsOf([1, 2, 1], 100)
  expect(tops).toEqual([12, 124, 336, 448])
  expect([0, 12, 123, 124, 335, 336, 9999].map(y => pageAt(tops, y))).toEqual([0, 0, 0, 1, 1, 2, 2])
})
it('searches across lines and gives the text back', () => {
  const pieces = [{ str: 'The Calvin', hasEOL: true }, { str: '' }, { str: 'cycle. Überall' }, { str: ' calvin cycle', hasEOL: true }]
  const hits = findIn(pieces, ' calvin  cycle', fold)
  expect(hits.map(h => textOf(pieces, h))).toEqual(['Calvin\ncycle', 'calvin cycle'])
  expect(hits[0]).toEqual([0, 4, 2, 5] satisfies Selection)
  expect(findIn(pieces, 'uberall', fold).map(h => textOf(pieces, h))).toEqual(['Überall'])
  expect(findIn(pieces, 'c.lvin (', fold)).toEqual([])
  expect(findIn([], 'x', fold)).toEqual([])
})
it('remembers the place in each file', () => {
  localStorage.clear()
  expect(readSpot('v', 'a.pdf')).toEqual({ page: 1, down: 0, zoom: 1 })
  keepSpot('v', 'a.pdf', { page: 7, down: 0.25, zoom: 1.2 })
  expect(readSpot('v', 'a.pdf')).toEqual({ page: 7, down: 0.25, zoom: 1.2 })
  localStorage.setItem('samidian-pdf:v', '{"a.pdf":{"page":"x"}}')
  expect(readSpot('v', 'a.pdf').page).toBe(1)
})
it('leads from finished text to the page', () => {
  const vault = { links: new LinkIndex(['a.md']), findFile: (t: string) => (t === 'Bio.pdf' ? 'My Books/Bio.pdf' : null), fileUrl: (p: string) => '/api/' + p, notes: new Map() }
  const html = (text: string) => readingHtml(text, linksFor(vault as never, 'a.md'))
  expect(html('[[Bio.pdf#page=3&selection=1,0,1,4|Bio, page 3]]')).toContain('<a href="#/My%20Books/Bio.pdf?page=3&amp;selection=1,0,1,4">Bio, page 3</a>')
  expect(html('[[Bio.pdf]]')).toContain('<a href="#/My%20Books/Bio.pdf">Bio.pdf</a>')
  expect(html('![[Bio.pdf#page=2]]')).toContain('href="#/My%20Books/Bio.pdf?page=2"')
  expect(html('[[Gone.pdf#page=2]]')).not.toContain('<a')
})
it('pages as people write them', () => {
  expect(readPages('3-5, 9; 4', 20)).toEqual([3, 4, 5, 9])
  expect(readPages(' 7 ', 7)).toEqual([7])
  for (const bad of ['', 'x', '5-3', '0', '19-21', '1-', '-3']) expect(readPages(bad, 20), bad).toBeNull()
})

it('puts words together that are divided at the end of a line', () => {
  expect(whole('which contain chloro-\nphyll. This green\npigment')).toBe('which contain chlorophyll.\nThis green\npigment')
  expect(whole('chloro\u00AD\nphyll')).toBe('chlorophyll\n')
  // Lists, numbers and names with a hyphen stay.
  for (const s of ['a - b\n- list', '1-\n2', 'Rhein-\nMain', 'one\ntwo']) expect(whole(s)).toBe(s)
})
