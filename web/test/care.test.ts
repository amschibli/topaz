import { describe, expect, it } from 'vitest'
import { cardLine, difficultCards, drawExam } from '../src/cards/exam.ts'
import { cardOf } from '../src/cards/deck.ts'
import { CLOZE, parseNote } from '../src/cards/parse.ts'
import { DEFAULTS } from '../src/cards/settings.ts'
import { inspect } from '../src/cleanup.ts'
import { LinkIndex } from '../src/links.ts'
import { linkMention, mentionsOf } from '../src/mentions.ts'
import { connect } from '../src/meta.ts'
import { cleanTag, renameTag } from '../src/renameTag.ts'
import { nextDay, nextTask, readRule } from '../src/tasks/repeat.ts'
import { tasksOf } from '../src/tasks/tasks.ts'

const note = (path: string, text: string) => ({ path, text })

describe('repeating tasks', () => {
  const next = (rule: string, from: string) => { const r = readRule(rule); return r && nextDay(r, from) }
  it.each([
    ['every day', '2026-12-31', '2027-01-01'], ['every 3 days', '2026-02-27', '2026-03-02'], ['every other day', '2026-01-01', '2026-01-03'],
    ['every week', '2026-12-25', '2027-01-01'], ['every week on Monday, Thursday', '2026-12-25', '2026-12-28'], ['every week on Monday and Thursday', '2026-12-28', '2026-12-31'],
    ['every 2 weeks on Friday', '2026-12-25', '2027-01-08'], ['every 2 weeks on Tuesday, Friday', '2026-12-22', '2026-12-25'], ['every 2 weeks on Tuesday, Friday', '2026-12-25', '2027-01-05'],
    ['every weekday', '2026-12-25', '2026-12-28'], ['every Sunday', '2026-12-27', '2027-01-03'],
    ['every month', '2026-01-31', '2026-02-28'], ['every 3 months', '2026-11-30', '2027-02-28'], ['every year', '2028-02-29', '2029-02-28'],
    ['every month on the 1st', '2026-12-01', '2027-01-01'], ['every month on the 1st, 15th', '2026-12-01', '2026-12-15'], ['every month on the 31st', '2026-01-31', '2026-03-31'],
    ['every month on the last', '2026-01-31', '2026-02-28'], ['every month on the 2nd Tuesday', '2026-12-08', '2027-01-12'], ['every month on the last Friday', '2026-12-24', '2026-12-25'],
  ])('%s after %s is %s', (rule, from, to) => expect(next(rule, from)).toBe(to))
  it('leaves other rules to Obsidian', () => {
    for (const r of ['', 'every', 'daily', 'every January on the 15th', 'every 0 days', 'every week on Funday', 'every month on the 0th', 'every year on the 1st']) expect(readRule(r), r).toBeNull()
    expect(tasksOf(note('a.md', '- [ ] a 🔁 every blue moon 📅 2026-01-01\n- [ ] b 🔁 every day')).map(t => [t.repeats, t.foreign])).toEqual([[true, true], [true, false]])
  })
  it('makes the next task and moves all its days', () => {
    expect(nextTask('\t- [ ] Water #garden 🔼 🔁 every week 🛫 2026-12-23 📅 2026-12-25 ^abc', '2026-12-30')).toBe('\t- [ ] Water #garden 🔼 🔁 every week 🛫 2026-12-30 📅 2027-01-01')
    expect(nextTask('- [ ] a 🔁 every 2 days when done ➕ 2026-01-01 📅 2026-12-01', '2026-12-25')).toBe('- [ ] a 🔁 every 2 days when done ➕ 2026-12-25 📅 2026-12-27')
    expect(nextTask('- [ ] a [repeat:: every month]  [due:: 2026-01-31]', '2026-02-01')).toBe('- [ ] a [repeat:: every month]  [due:: 2026-02-28]')
    expect(nextTask('- [ ] a 🔁 every day', '2026-12-25')).toBe('- [ ] a 🔁 every day')
    expect(nextTask('- [ ] a 🔁 every blue moon', '2026-12-25')).toBeNull()
  })
})

describe('mentions', () => {
  it('finds names outside of links, code and properties', () => {
    const text = '---\nx: Garden\n---\nThe garden, [[Garden]] and `Garden` #Garden Gardens [a](Garden.md) https://x.y/Garden\n```\nGarden\n```\n| Plot | b |\n'
    const found = mentionsOf('P/Garden.md', ['Plot', 'ab', '2026'], [note('P/Garden.md', 'Garden'), note('A.md', text), note('B.md', 'ab 2026')])
    expect(found.map(m => [m.path, text.slice(m.from, m.to)])).toEqual([['A.md', 'garden'], ['A.md', 'Plot']])
    const [a, b] = found
    expect(linkMention(text, a!, 'garden', 'Garden')).toContain('The [[garden]], [[Garden]]')
    expect(linkMention(text, b!, 'Plot', 'Garden')).toContain('| [[Garden\\|Plot]] | b |')
    expect(linkMention('changed ' + text, a!, 'garden', 'Garden')).toBe('changed ' + text)
  })
  it('treats signs in names as text and prefers longer names', () => {
    const text = 'C++ (basics) and Obst, Obstbäume'
    expect(mentionsOf('C++ (basics).md', [], [note('a.md', text)]).map(m => text.slice(m.from, m.to))).toEqual(['C++ (basics)'])
    expect(mentionsOf('Obst.md', ['Obstbäume'], [note('b.md', text)]).map(m => text.slice(m.from, m.to))).toEqual(['Obst', 'Obstbäume'])
  })
})

describe('renaming tags', () => {
  it('changes text and properties, with the tags below', () => {
    expect(renameTag('---\ntags: [Bio, bio/cells, other]\n---\n#bio and #bio/cells, #biology `#bio`\n```\n#bio\n```\n', 'bio', 'science/bio'))
      .toBe('---\ntags: [science/bio, science/bio/cells, other]\n---\n#science/bio and #science/bio/cells, #biology `#bio`\n```\n#bio\n```\n')
    expect(renameTag('---\r\ntags:\r\n  - "#a"\r\n  - b\r\n---\r\n#a\r\n', 'a', 'c')).toBe('---\r\ntags:\r\n  - "#c"\r\n  - b\r\n---\r\n#c\r\n')
    expect(renameTag('---\ntags: a, x\n---\n', 'a', 'b')).toBe('---\ntags: b, x\n---\n')
    expect(renameTag('---\ntags: [a, b]\n---\n', 'a', 'b')).toBe('---\ntags: [b]\n---\n')
    expect(renameTag('# a\nno tag #ab', 'a', 'b')).toBe('# a\nno tag #ab')
  })
  it('checks new names', () => {
    expect(['#x/y', ' größe ', '123', 'a b', 'a//b', '', 'y2'].map(cleanTag)).toEqual(['x/y', 'größe', null, null, null, null, 'y2'])
  })
})

describe('clean-up', () => {
  it('finds what needs a look', () => {
    const notes = new Map(([
      ['A.md', '[[B]] [[Gone]] ![[lost.png]] ![x](my%20pic.png)'], ['B.md', 'text cover: used.pdf'], ['C.md', '[[gone]]'], ['Alone.md', 'words'], ['Empty.md', '---\na: 1\n---\n\n'],
      ['Daily/2026-01-01.md', 'day'], ['Templates/T.md', '[[{{title}}]]'], ['A (conflict 2026-12-25 15.30.12).md', '[[A]]'],
    ] as const).map(([path, text]) => [path as string, note(path, text)]))
    const files = new Map(['my pic.png', 'used.pdf', 'old.jpg', 'plan.canvas', 'data.json'].map(f => [f, null]))
    const links = new LinkIndex(notes.keys())
    const findFile = (t: string) => new LinkIndex(files.keys()).resolve(t, '')
    const f = inspect({ notes, files, links, connections: connect(notes, links), findFile } as never)
    expect(f.broken.map(b => [b.target, b.file, b.places.map(p => p.path)])).toEqual([['Gone', false, ['A.md', 'C.md']], ['lost.png', true, ['A.md']]])
    expect([f.alone, f.empty, f.conflicts, f.unused, f.canvas]).toEqual([['Alone.md'], ['Empty.md'], ['A (conflict 2026-12-25 15.30.12).md'], ['old.jpg'], true])
  })
})

describe('exam', () => {
  const text = '#flashcards/a\n\nOne::1\n<!--SR:!2026-01-01,4,210-->\n\nTwo::2\n<!--SR:!2026-01-01,4,130-->\n\nThree::3\n<!--SR:!2026-01-01,4,250-->\n\nFour::4\n\n**Five** [[N|note]]::5\n'
  const q = parseNote('N.md', text, DEFAULTS)
  it('draws cards without looking at the schedule', () => {
    expect(drawExam(q, '', Infinity, false)).toHaveLength(5)
    expect(drawExam(q, 'flashcards/a', 2, false)).toHaveLength(2)
    expect(drawExam(q, 'b', 2, false)).toHaveLength(0)
    expect(drawExam(q, '', Infinity, true).every(i => cardOf(i).schedule)).toBe(true)
  })
  it('lists difficult cards, the hardest first', () => {
    expect(difficultCards(q, DEFAULTS).map(i => cardOf(i).front)).toEqual(['Two', 'One'])
    expect(cardLine(cardOf(drawExam(q, '', 5, false).find(i => cardOf(i).back === '5')!))).toBe('Five note')
    expect(cardLine({ front: `a ${CLOZE.ask}[...]${CLOZE.end}` })).toBe('a [...]')
  })
})
