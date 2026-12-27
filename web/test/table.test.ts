import { describe, expect, it } from 'vitest'
import { planImport } from '../src/cards/convert.ts'
import { parseNote, type Question } from '../src/cards/parse.ts'
import { DEFAULTS as S } from '../src/cards/settings.ts'
import { findColumns, findSeparator, looksLikeHtml, readTable, tableNotes, tableText, writeTable, type TableOptions } from '../src/cards/table.ts'

const O: TableOptions = { question: 0, answer: 1, titles: false, deck: 'Biology', both: false, html: false }
const existing = (files: Record<string, string>) => ({ questions: Object.entries(files).flatMap(([p, text]) => parseNote(p, text, S)), textOf: (p: string) => files[p] })
const cardsOf = (text: string) => parseNote('Flashcards/Biology.md', text, S).map(q => [q.cards[0]!.front, q.cards[0]!.back])

describe('reading a table', () => {
  it('knows quotation marks, line breaks and Excel', () => {
    expect(readTable('sep=;\r\n"a;b";"say ""hi"""\r\n\r\n"two\r\nlines";x;\r\n', ';')).toEqual([['a;b', 'say "hi"'], ['two\nlines', 'x', '']])
    expect(readTable('\uFEFFa,b', ',')).toEqual([['a', 'b']])
    expect(readTable('', ',')).toEqual([])
  })
  it('takes quotation marks that are only text as they are', () => {
    expect(readTable('"Hallo" sagen\tsay hello\n"open\tb\nc\td', '\t')).toEqual([['"Hallo" sagen', 'say hello'], ['"open', 'b'], ['c', 'd']])
  })
  it('finds what separates the columns', () => {
    expect(findSeparator('Zelle, tierisch;kleinste Einheit\nKern;enthält DNA, RNA')).toBe(';')
    expect(findSeparator('ir\tto go, to leave\nver\tto see')).toBe('\t')
    expect(findSeparator('"a","b"\n"c, d","e"')).toBe(',')
    expect(findSeparator('one line')).toBe('\t')
  })
  it('reads "ü" from every program', () => {
    expect(tableText(new TextEncoder().encode('für'))).toBe('für')
    expect(tableText(Uint8Array.from([0x66, 0xfc, 0x72]))).toBe('für')
    expect(tableText(Uint8Array.from([0xff, 0xfe, 0x66, 0, 0xfc, 0, 0x72, 0]))).toBe('für')
  })
  it('finds the columns by their names', () => {
    expect(findColumns([['Nr', 'Antwort', 'Frage']])).toEqual({ question: 2, answer: 1, titles: true })
    expect(findColumns([['Frage', 'question']])).toMatchObject({ titles: false, question: 0, answer: 1 })
  })
})

describe('importing a table', () => {
  it('makes cards that read back as they were, whatever is in them', () => {
    const rows = [['What is a<b & c>d?', 'x::y'], ['*star* $5 [[x]]', '#tag\nsecond line'], ['5 == 5', '<!-- no --> #61; =='], ['?', 'a question mark']]
    const plan = planImport(tableNotes(rows, O).notes, existing({}), () => false, S)
    expect(plan).toMatchObject({ cards: 4, skipped: 0, files: [{ path: 'Flashcards/Biology.md' }] })
    const read = parseNote('Flashcards/Biology.md', plan.files[0]!.text, S)
    expect(read).toHaveLength(4)
    // And out again, to other programs.
    expect(readTable(writeTable(read, ',').text, ',')).toEqual(rows)
  })
  it('adds only what is new the next time', () => {
    const rows = [['a', '1'], ['b', '2']]
    const text = planImport(tableNotes(rows, O).notes, existing({}), () => false, S).files[0]!.text.replace('a::1', 'a::1\n<!--SR:!2027-01-05,11,270-->')
    const again = planImport(tableNotes([...rows, ['c', '3']], O).notes, existing({ 'Flashcards/Biology.md': text }), p => p === 'Flashcards/Biology.md', S)
    expect(again).toMatchObject({ cards: 1, known: 2, changes: [], files: [{ path: 'Flashcards/Biology 2.md' }] })
    expect(cardsOf(again.files[0]!.text)).toEqual([['c', '3']])
  })
  it('leaves out rows without an answer, and the names of the columns', () => {
    const { notes, incomplete } = tableNotes([['Frage', 'Antwort'], ['a', ''], ['b'], ['c', 'd']], { ...O, titles: true })
    expect([notes.map(n => n.front), incomplete]).toEqual([['c'], 2])
  })
  it('asks in both directions, and takes over formatting only if wanted', () => {
    const rows = [['<b>ir</b>', 'to go<br>to leave']]
    expect([looksLikeHtml(rows), looksLikeHtml([['a<b', '<p> starts a paragraph']])]).toEqual([true, false])
    const make = (o: Partial<TableOptions>) => parseNote('x.md', planImport(tableNotes(rows, { ...O, ...o }).notes, existing({}), () => false, S).files[0]!.text, S)[0]!
    expect(make({ html: true, both: true })).toMatchObject({ type: 'multi-reversed', cards: [{ front: '**ir**', back: 'to go\nto leave' }, {}] })
    expect(writeTable([make({})], '\t').text).toBe('\uFEFF<b>ir</b>\tto go<br>to leave\r\n')
  })
})

describe('exporting a table', () => {
  const out = (text: string) => { const q: Question[] = parseNote('n.md', '#flashcards\n\n' + text, S); const r = writeTable(q, ';'); return { rows: readTable(r.text, ';'), skipped: r.skipped } }
  it('writes plain text, but keeps formulas and code', () => {
    expect(out('**What** is [[Cell|a cell]]?::see [this](https://example.org) $a_1^2 * b * c$ `x * y * z`').rows).toEqual([['What is a cell?', 'see this $a_1^2 * b * c$ x * y * z']])
  })
  it('asks for each gap, and both directions only once', () => {
    expect(out('The ==sun== is hot\n\nir:::to go').rows).toEqual([['The [...] is hot', 'sun'], ['ir', 'to go']])
  })
  it('counts cards that are only a picture', () => {
    expect(out('![[heart.png]]::the heart\n\nLook: ![[a.png]]::a; b')).toEqual({ rows: [['Look:', 'a; b']], skipped: 1 })
  })
})
