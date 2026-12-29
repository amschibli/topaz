import { describe, expect, it } from 'vitest'
import { diffLines } from '../src/ai/diff.ts'
import { aboutCards, addCards, cardsTogether, lostCards, newCards, readCards } from '../src/ai/cards.ts'
import { readPaper, sourceOf } from '../src/ai/document.ts'
import { applyEdits, listPlaces, lostSchedules, rank, readNote, readProposal, searchNotes } from '../src/ai/tools.ts'
import { parseNote } from '../src/cards/parse.ts'
import { DEFAULTS } from '../src/cards/settings.ts'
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

describe('documents', () => {
  it('are a text of the AI, or notes that are there', () => {
    expect(readPaper(vault, { title: ' My  text ', content: '\n## A\n' })).toEqual({ title: 'My text', content: '## A' })
    expect(readPaper(vault, { title: 'Both', paths: ['Leaf', 'Biology/Leaf.md', 'Garden.md'] })).toEqual({ title: 'Both', paths: ['Biology/Leaf.md', 'Garden.md'] })
    for (const input of [{ content: 'x' }, { title: 'x' }, { title: 'x', content: 'x', paths: ['Garden.md'] }, { title: 'x', paths: ['Nothing.md'] }, { title: 'x', content: 'key [secret hidden]' }]) expect(() => readPaper(vault, input), JSON.stringify(input)).toThrow()
  })
  it('take a text like a note, without putting it among the notes', () => {
    const from = sourceOf(vault, { title: 'Why / how?', content: 'So.' })
    expect(from.paths).toEqual(['Why - how-.md'])
    expect(from.vault.notes.get(from.paths[0]!)!.text).toBe('So.')
    expect(from.vault.notes.get('Garden.md')).toBe(vault.notes.get('Garden.md'))
    expect(vault.notes.has(from.paths[0])).toBe(false)
  })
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
  it('finds a folder by the last part of its path', () => {
    const deep = vaultOf({ 'Study/Databases 2/01 Windows.md': 'a', 'Study/Databases 2/More/02 Views.md': 'b', 'Study/Databases 20/x.md': 'c', 'Views/y.md': 'd', 'Study/Views/z.md': 'e' })
    expect(searchNotes(deep, { query: '', folder: 'databases 2' }).text).toBe('Study/Databases 2/01 Windows.md\nStudy/Databases 2/More/02 Views.md')
    // One with exactly this path comes first.
    expect(searchNotes(deep, { query: '', folder: '/Views/' }).text).toBe('Views/y.md')
    expect(searchNotes(deep, { query: '', folder: 'Nope' }).found).toBe(0)
  })
  it('reads notes by path or name, long ones in parts', () => {
    expect(readNote(vault, { path: 'leaf' })).toMatchObject({ path: 'Biology/Leaf.md', text: expect.stringContaining('Linked from: Garden.md') })
    expect(readNote(vault, { path: 'Long.md' }).text).toContain('offset 30000 of 70000')
    expect(readNote(vault, { path: 'Long.md', offset: 60_000 }).text).not.toContain('offset')
    expect(() => readNote(vault, { path: 'Nope' })).toThrow(/no note/)
    expect(() => readNote(vault, { path: '' })).toThrow(/no note/)
  })
})

it('tells the folders and tags', () => {
  expect(listPlaces(vault)).toBe('Folders, with the number of notes directly in them:\n(no folder): 4\nBiology: 1\n\nTags, with the number of notes:\n#bio: 1')
  expect(listPlaces(vault, { folder: 'Nope' })).toContain('(none)')
})

describe('flashcards from the chat', () => {
  const s = DEFAULTS
  const card = (front: string, back = 'A', kind?: string) => ({ front, back, ...(kind && { kind }) })
  const make = (path: string, cards: unknown, more = {}, settings = s) => {
    const { proposal, skipped } = readCards(vault, { path, cards, ...more }, settings)
    const before = vault.notes.get(proposal.path)?.text ?? ''
    const after = addCards(proposal, before, settings)
    return { proposal, skipped, before, after, found: parseNote(proposal.path, after, settings) }
  }
  it('always show up, also if the note had no tag for them', () => {
    const { proposal, before, after, found } = make('Garden', [card('What do plants need?', 'Water'), card('Two\nlines?', 'yes::no'), card('dog', 'Hund', 'both_ways'), card('Leaves are ==green==.', '', 'gaps')], { topic: '#Biology/My garden' })
    expect(proposal).toMatchObject({ path: 'Garden.md', create: false })
    expect(after.startsWith(before)).toBe(true)
    expect(after).toContain('#flashcards/Biology/My-garden\n\nWhat do plants need?::Water\n')
    expect(found.map(q => q.type)).toEqual(['basic', 'multi', 'reversed', 'cloze'])
    expect(found[0]!.decks).toEqual(['flashcards/Biology/My-garden'])
    const added = newCards('Garden.md', before, after, s)
    expect(added).toEqual({ cards: 4, deck: 'flashcards/Biology/My-garden' })
    expect(aboutCards(added)).toContain('4 new flashcards now. They are on the page “Flashcards”, in the deck “flashcards/Biology/My-garden”')
    expect(aboutCards(newCards('Garden.md', before, before, s))).toBe('')
    // Only the new ones count for the deck. Under two headings, it is the one above.
    expect(newCards('a.md', '#flashcards/x\n\nA::1\n', '#flashcards/x\n\nA::1\n\n#flashcards/y\n\nB::1\n', s)).toEqual({ cards: 1, deck: 'flashcards/y' })
    expect(newCards('a.md', '', '#flashcards/x\n\n# One\n\nA::1\n\n# Two\n\nB::1\n', s)).toEqual({ cards: 2, deck: 'flashcards/x' })
  })
  it('go into a new note, or below the cards that are there, with other settings too', () => {
    expect(make('School/New', [card('Q')])).toMatchObject({ proposal: { path: 'School/New.md', create: true }, after: '#flashcards\n\nQ::A\n' })
    const own = { ...s, flashcardTags: ['#cards'], singleLineCardSeparator: ';;' }
    expect(make('School/New', [card('Q')], {}, own).after).toBe('#cards\n\nQ;;A\n')
    const folders = { ...s, convertFoldersToDecks: true }
    expect(make('Leaf', [card('Q')], {}, folders).found).toHaveLength(2)
    expect(() => make('New', [card('Q')], {}, folders)).toThrow(/in a folder/)
  })
  it('leave out what the note asks already, and say what is wrong', () => {
    const all = vaultOf({ 'Deck.md': '#flashcards/x\n\nOld?::yes\n<!--SR:!2027-01-01,3,250-->\n' })
    const { proposal, skipped } = readCards(all, { path: 'Deck', cards: [card('old?'), card('New?'), card('New?')] }, s)
    expect([proposal.cards, skipped]).toEqual([['New?::A'], 2])
    expect(addCards(proposal, all.notes.get('Deck.md').text, s)).toBe('#flashcards/x\n\nOld?::yes\n<!--SR:!2027-01-01,3,250-->\n\nNew?::A\n')
    expect(() => readCards(all, { path: 'Deck', cards: [card('Old?')] }, s)).toThrow(/already/)
    expect(() => make('Garden', [card('Q'), card('Q2', '')])).toThrow(/Card 2/)
    expect(() => make('Garden', [card('no gap', '', 'gaps')])).toThrow(/==answer==/)
    expect(() => make('Garden', [null])).toThrow(/Card 1/)
    for (const bad of [undefined, [], 'x']) expect(() => make('Garden', bad)).toThrow(/missing/)
    for (const bad of ['', '../x', '.obsidian/x']) expect(() => make(bad, [card('Q')]), bad).toThrow()
  })
  it('of several notes lead to the deck they share', () => {
    const made = (path: string, deck: string, status = 'applied'): any => ({ kind: 'proposal', id: path, status, cards: 3, deck, proposal: { kind: 'cards', path } })
    expect(cardsTogether([made('a.md', 'flashcards/DB/Views'), made('b.md', 'flashcards/DB/Windows'), made('c.md', 'other', 'undone')])).toEqual({ cards: 6, deck: 'flashcards/DB' })
    expect(cardsTogether([made('a.md', 'x'), made('b.md', 'y')])).toBeNull()
    // One note has its own button.
    expect(cardsTogether([made('a.md', 'x'), made('a.md', 'x')])).toBeNull()
    expect(cardsTogether([])).toBeNull()
  })
  it('are noticed if a change writes them without the tag', () => {
    expect(lostCards('a.md', '', '# Cards\n\nOne?::1\nTwo?::2\n', s)).toBe(2)
    expect(lostCards('a.md', '', '#flashcards\n\nOne?::1\n', s)).toBe(0)
    // Code, a highlighted word, and what was there before.
    expect(lostCards('a.md', 'x::y\n', 'x::y\n\nUse `std::sort`, it is ==fast==.\n', s)).toBe(0)
    expect(newCards('a.md', '', '#flashcards\n\nOne?::1\n', null)).toEqual({ cards: 0 })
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
