import { describe, expect, it } from 'vitest'
import { parseNote } from '../src/cards/parse.ts'
import { DEFAULTS as S } from '../src/cards/settings.ts'
import { LinkIndex, findWikilinks } from '../src/links.ts'
import { outlineOf, headingIndex, sectionOf } from '../src/outline.ts'
import { copyPath, copyText, mergeNotes, nameFrom, partOf, sectionPart, splitNote, withFiles } from '../src/reshape.ts'

const vault = (texts: Record<string, string>) => new Map(Object.entries(texts).map(([path, text]) => [path, { path, text }]))
const split = (texts: Record<string, string>, path: string, heading: string, to = 'New.md') => {
  const notes = vault(texts)
  const text = texts[path]!
  const r = splitNote(notes, [], path, sectionPart(text, headingIndex(outlineOf(text), heading)), to, S)
  return { text: r.text, old: r.texts.get(path)!, texts: r.texts }
}
const select = (text: string, words: string) => partOf('A.md', text, text.indexOf(words), text.indexOf(words) + words.length, S)

describe('copying a note', () => {
  it('starts to learn from the beginning, and has no other names', () => {
    const text = '---\ntags: [flashcards]\naliases: [Other]\nsr-due: 2026-12-30\nsr-interval: 3\nsr-ease: 250\n---\nA::B <!--SR:!2026-12-28,3,250-->\nC::D\n<!--SR:!2026-12-28,3,250-->\n\nQ\n?\nA\n<!--SR:!2026-12-28,3,250-->\n'
    expect(copyText(text)).toBe('---\ntags: [flashcards]\n---\nA::B\nC::D\n\nQ\n?\nA\n')
    expect(copyText(text.replaceAll('\n', '\r\n'))).toBe('---\r\ntags: [flashcards]\r\n---\r\nA::B\r\nC::D\r\n\r\nQ\r\n?\r\nA\r\n')
    expect(copyText('plain\n')).toBe('plain\n')
  })
  it('finds a free name', () => {
    const name = (x: string, n: number) => (n > 1 ? `${x} (copy ${n})` : `${x} (copy)`)
    expect(copyPath('B/x.md', name, () => false)).toBe('B/x (copy).md')
    expect(copyPath('x.md', name, p => p === 'x (copy).md')).toBe('x (copy 2).md')
  })
  it('shows its own drawings', () => {
    expect(withFiles('![[a.svg|300]] ![[b.png]] ![](F/a.svg)', 'N.md', ['F/a.svg', 'b.png'], new Map([['F/a.svg', 'F/a 2.svg']]))).toBe('![[a 2.svg|300]] ![[b.png]] ![](F/a%202.svg)')
  })
})

describe('taking a part out of a note', () => {
  it('leaves a link, and all links lead to the same text', () => {
    const { text, old, texts } = split({
      'A.md': '# A\n\nsee [[#Sub]] and [[#Rest]]\n\n## Part\n\ntext [[#Rest]] [[#Sub]]\n\n### Sub\n\nsub ^b1\n\n## Rest\n\nend\n',
      'L.md': '[[A]] [[A#Part]] [[A#Part|p]] ![[A#Sub]] [[A#Part#Sub]] [[A#^b1]] [[A#Rest]] [x](A.md#Part) [y](A.md#Sub)\n`[[A#Part]]`\n',
    }, 'A.md', 'Part')
    expect(text).toBe('## Part\n\ntext [[A#Rest]] [[#Sub]]\n\n### Sub\n\nsub ^b1\n')
    expect(old).toBe('# A\n\nsee [[New#Sub]] and [[#Rest]]\n\n[[New]]\n\n## Rest\n\nend\n')
    expect(texts.get('L.md')).toBe('[[A]] [[New]] [[New|p]] ![[New#Sub]] [[New#Part#Sub]] [[New#^b1]] [[A#Rest]] [x](New.md) [y](New.md#Sub)\n`[[A#Part]]`\n')
  })
  it('knows headings that are there twice', () => {
    const { texts } = split({
      'A.md': '# One\n\n## Exercises\n\n1\n\n# Two\n\n## Exercises\n\n2\n', 'L.md': '[[A#Exercises]] [[A#Two#Exercises]]',
    }, 'A.md', 'One')
    expect(texts.get('L.md')).toBe('[[New#Exercises]] [[A#Two#Exercises]]')
  })
  it('keeps cards in their deck, on both sides', () => {
    const text = '---\ntags:\n  - bio\n  - flashcards/bio\n---\na::b\n\n## Part\n\n#flashcards/cell\n\nc::d\n<!--SR:!2026-12-28,3,250-->\n\n## Rest\n\ne::f\n'
    const { text: now, old } = split({ 'A.md': text }, 'A.md', 'Part')
    const decks = (t: string) => parseNote('x.md', t, S).map(q => q.decks[0]!.split('/').slice(0, 2).join('/'))
    expect(decks(text)).toEqual(['flashcards/bio', 'flashcards/cell', 'flashcards/cell'])
    expect(decks(now)).toEqual(['flashcards/cell'])
    expect(decks(old)).toEqual(['flashcards/bio', 'flashcards/cell'])
    expect(now).toContain('SR:!2026-12-28')
    // The tag stands above the part.
    const above = split({ 'A.md': '#flashcards/x\n\n## Part\n\nc::d\n\n## Rest\n\ne::f\n' }, 'A.md', 'Part')
    expect([decks(above.text), decks(above.old)]).toEqual([['flashcards/x'], ['flashcards/x']])
  })
  it('takes footnotes along', () => {
    const { text, old } = split({ 'A.md': 'x[^1]\n\n## Part\n\ny[^2] z[^1]\n\n## End\n\n[^1]: one\n[^2]: two\n  more\n' }, 'A.md', 'Part')
    expect(text).toBe('## Part\n\ny[^2] z[^1]\n\n[^2]: two\n  more\n[^1]: one\n')
    expect(old).toBe('x[^1]\n\n[[New]]\n\n## End\n\n[^1]: one\n')
  })
  it('goes to another folder with paths that still work', () => {
    const notes = vault({ 'F/A.md': '# A\n\n## Part\n\n![](./img/p.png) [[B]]\n', 'F/B.md': '', 'G/B.md': '' })
    const { text } = splitNote(notes, ['F/img/p.png'], 'F/A.md', sectionPart(notes.get('F/A.md')!.text, 1), 'G/New.md', S)
    expect(text).toBe('## Part\n\n![](../F/img/p.png) [[F/B]]\n')
  })
  it('never takes half of something', () => {
    const cards = '#flashcards\n\nQuestion\n?\nAnswer\n<!--SR:!2026-12-28,3,250-->\n\nend'
    const p = select(cards, 'Answer')!
    expect(cards.slice(p.from, p.to)).toBe('Question\n?\nAnswer\n<!--SR:!2026-12-28,3,250-->')
    const code = 'a\n```\none\ntwo\n```\nb'
    const c = select(code, 'one')!
    expect(code.slice(c.from, c.to)).toBe('```\none\ntwo\n```')
    const text = '---\nx: 1\n---\n## Head\n\nsome words here\n\n## Next\n'
    expect(select(text, 'words')).toMatchObject({ inline: true })
    const h = select(text, 'Head')!
    expect(text.slice(h.from, h.to)).toBe('## Head\n\nsome words here')
    expect(select(text, 'x: 1')).toBeNull()
  })
  it('puts the link where the part was', () => {
    const at = (text: string, words: string) => splitNote(vault({ 'A.md': text }), [], 'A.md', select(text, words)!, 'New.md', S)
    expect(at('one two three\n', 'two').texts.get('A.md')).toBe('one [[New]] three\n')
    const list = at('- a\n  - b\n    - c\n- d\n', '- b\n    - c')
    expect([list.text, list.texts.get('A.md')]).toEqual(['- b\n  - c\n', '- a\n  - [[New]]\n- d\n'])
    expect(at('a\r\nb\r\nc\r\n', 'b').texts.get('A.md')).toBe('a\r\n\r\n[[New]]\r\n\r\nc\r\n')
    expect(at('all\n', 'all').texts.get('A.md')).toBe('[[New]]\n')
  })
  it('suggests a name', () => {
    expect(nameFrom('## **Cell** [[Bio|division]]: 1/2\n\ntext')).toBe('Cell division 1 2')
    expect(nameFrom('- [ ] do it\n')).toBe('do it')
    expect(nameFrom('word '.repeat(30)).length).toBeLessThanOrEqual(60)
    expect(nameFrom('\n\n')).toBe('')
  })
})

describe('putting notes together', () => {
  const texts = {
    'A.md': '---\ntags: [bio]\ndate: 2026-12-01\n---\n# A\n\n[[B]] and [[C#Sub]]\n\n## Sub\n\na[^1]\n\n[^1]: from a\n',
    'B.md': '---\ntags: [bio, exam]\ndate: 2026-12-02\nroom: 12\n---\nb [[A]] [[#Sub]]\n\n## Sub\n\nb[^1]\n\n[^1]: from b\n',
    'C.md': '# C\n\n## Sub\n\nc [[B]]\n',
    'L.md': '[[A]] [[B]] [[B|b]] ![[B]] [[B#Sub]] [[C]] [[C#Sub]] [b](B.md)\n\n| [[B]] | x |\n',
  }
  const { texts: now } = mergeNotes(vault(texts), [], ['A.md', 'B.md', 'C.md'], S)
  it('puts them below each other', () => {
    expect(now.get('A.md')).toBe([
      '---\ntags: [bio, exam]\ndate: 2026-12-01\nroom: 12\n---\n# A\n\n[[#B|B]] and [[#C#Sub]]\n\n## Sub\n\na[^1]\n\n[^1]: from a',
      '# B\n\ndate: 2026-12-02\n\nb [[A]] [[#B#Sub]]\n\n## Sub\n\nb[^1-2]\n\n[^1-2]: from b',
      '# C\n\n## Sub\n\nc [[#B|B]]\n'].join('\n\n'))
  })
  it('changes the links to them', () => {
    expect(now.get('L.md')).toBe('[[A]] [[A#B|B]] [[A#B|b]] ![[A#B]] [[A#B#Sub]] [[A#C|C]] [[A#C#Sub]] [b](A.md#B)\n\n| [[A#B\\|B]] | x |\n')
    const index = new LinkIndex(['A.md', 'L.md'])
    const all = now.get('A.md')!
    for (const l of findWikilinks(now.get('L.md')!)) {
      expect(index.resolve(l.target, 'L.md')).toBe('A.md')
      if (l.heading) expect(sectionOf(all, l.heading)).not.toBeNull()
    }
    expect(sectionOf(all, 'B#Sub')).toContain('b[^1-2]')
    expect(sectionOf(all, 'C#Sub')).toContain('c [[')
  })
  it('keeps each card in its deck, with its time', () => {
    const cards = { 'A.md': '---\ntags: [flashcards/a]\n---\na::b\n', 'B.md': '---\ntags: [flashcards/b]\n---\nc::d\n<!--SR:!2026-12-28,3,250-->\n', 'C.md': 'e::f\n\n#flashcards/c\n\ng::h\n' }
    const { texts: t, cards: n } = mergeNotes(vault(cards), [], ['A.md', 'B.md', 'C.md'], S)
    expect(n).toEqual([4, 4])
    expect(parseNote('A.md', t.get('A.md')!, S).map(q => [q.decks[0], !!q.cards[0]!.schedule])).toEqual([['flashcards/a', false], ['flashcards/b', true], ['flashcards/c', false], ['flashcards/c', false]])
    // Text with "::" becomes a card if the note has a deck now.
    expect(mergeNotes(vault({ 'A.md': 'std::map\n', 'B.md': cards['A.md'] }), [], ['A.md', 'B.md'], S).cards).toEqual([1, 2])
  })
  it('closes open code, and keeps properties it cannot read', () => {
    const { texts: t } = mergeNotes(vault({ 'A.md': '```\ncode', 'B.md': '---\na: [\n---\nx\n' }), [], ['A.md', 'B.md'], S)
    expect(t.get('A.md')).toBe('```\ncode\n```\n\n# B\n\n```yaml\na: [\n```\n\nx\n')
  })
  it('knows other names, folders and line breaks', () => {
    const { texts: t } = mergeNotes(vault({ 'A.md': 'a\r\n', 'F/B.md': '---\naliases: [Bee]\n---\n![](./p.png)\nx\n', 'L.md': '[[Bee]] [[F/B]]' }), ['F/p.png'], ['A.md', 'F/B.md'], S)
    expect(t.get('A.md')).toBe('---\r\naliases:\r\n  - Bee\r\n---\r\na\r\n\r\n# B\r\n\r\n![](./F/p.png)\r\nx\r\n')
    expect(t.get('L.md')).toBe('[[A#B|Bee]] [[A#B|F/B]]')
  })
})
