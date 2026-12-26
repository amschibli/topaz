import { describe, expect, it } from 'vitest'
import { parseNote } from '../src/cards/parse.ts'
import { DEFAULTS } from '../src/cards/settings.ts'
import { docOf } from '../src/fileTexts.ts'
import { chosenBy, sourcesOf, summaryPath, summaryText, without, type Part } from '../src/learn/summary.ts'
import { LinkIndex } from '../src/links.ts'

const texts: Record<string, string> = {
  'Biology/Cells.md': `# Cells\n\n${'A cell has a nucleus. '.repeat(12)}\n\n## Energy: [[ATP]] #1\n\nMitochondria make energy.\npassword: hunter2hunter2\nWhat makes energy?::Mitochondria #flashcards/Bio <!--SR:!2026-12-30,3,250-->\n`,
  'Biology/Plants.md': '#exam/bio\nPlants make glucose.',
  'Templates/Biology.md': '#exam\n{{date}}',
  'Biology/Empty.md': '',
  'History.md': 'Rome.',
}
const notes = new Map(Object.entries(texts).map(([path, text]) => [path, { path, text }]))
const docs = [docOf('Biology/Lecture.pptx', ['Osmosis', null, 'Water moves\nthrough a membrane.']), docOf('Biology/photo.jpg', ['board'])]
const vault = { notes, links: new LinkIndex(notes.keys()), findFile: (t: string) => (t === 'Lecture.pptx' ? 'Biology/Lecture.pptx' : null) } as never
const questions = parseNote('Biology/Cells.md', texts['Biology/Cells.md']!, DEFAULTS)

describe('exam summary', () => {
  it('finds the notes of a deck, a folder or a tag', () => {
    const by = (kind: 'deck' | 'folder' | 'tag', name: string) => chosenBy({ kind, name }, notes.values(), docs, questions, 'Templates')
    expect(by('folder', 'Biology')).toEqual(['Biology/Cells.md', 'Biology/Lecture.pptx', 'Biology/Plants.md'])
    expect(by('tag', 'exam')).toContain('Biology/Plants.md')
    expect(by('deck', questions[0]!.decks[0]!)).toEqual(['Biology/Cells.md'])
    expect(by('deck', '')).toEqual(['Biology/Cells.md'])
    expect(by('deck', 'Other')).toEqual([])
  })
  it('gives each piece a link to its place, and hides secrets', () => {
    const list = sourcesOf(['Biology/Cells.md', 'Biology/Plants.md', 'Biology/Lecture.pptx', 'gone.md'], vault, docs, 'Biology/Summary.md', true)
    expect(list.map(s => s.link)).toEqual(['[[Cells]]', '[[Cells#Energy: ATP 1|Cells]]', '[[Plants]]', '[[Lecture.pptx#page=1|Lecture, slide 1]]', '[[Lecture.pptx#page=3|Lecture, slide 3]]'])
    expect(list[1]!.text).toContain('Mitochondria make energy.')
    expect(list[1]!.text).not.toMatch(/hunter2|SR:/)
    expect(list[4]!.text).toBe('Lecture › Slide 3\nWater moves through a membrane.')
  })
  it('writes a page in which each point has its source', () => {
    const sources = [{ path: 'a.md', text: '', link: '[[a]]' }, { path: 'a.md', text: '', link: '[[a]]' }, { path: 'b.md', text: '', link: '[[b#X|b]]' }]
    const parts: Part[] = [{ heading: 'One', points: [{ text: 'Two\nlines.', sources: [1, 2, 3] }, { text: 'Made up.', sources: [] }] }, { heading: 'Only made up', points: [{ text: 'No.', sources: [] }] }]
    expect(without(parts)).toBe(2)
    expect(summaryText('Bio', parts, sources, { all: false, about: 'by the AI' })).toBe('# Bio\n\n*by the AI*\n\n## One\n\n- Two lines. ([[a]], [[b#X|b]])\n')
    expect(summaryText('Bio', parts, sources, { all: true, about: 'by the AI' })).toContain('- Made up. (no source)\n\n## Only made up\n\n- No. (no source)\n')
  })
  it('chooses a free name next to the notes', () => {
    const paths = ['Bio/a.md', 'Bio/b.md', 'c.md']
    expect(summaryPath('Summary: 1/2 ', paths, () => false)).toBe('Bio/Summary 1 2.md')
    expect(summaryPath('S', paths, p => p === 'Bio/S.md')).toBe('Bio/S 2.md')
  })
})
