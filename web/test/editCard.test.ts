import { describe, expect, it } from 'vitest'
import { editCard, fieldsOf, withEdited, type CardFields } from '../src/cards/edit.ts'
import { parseNote } from '../src/cards/parse.ts'
import { DEFAULTS as s } from '../src/cards/settings.ts'

const SR = '<!--SR:!2027-01-01,3,250-->'
const TWO = '<!--SR:!2027-01-01,3,250!2027-02-02,9,230-->'
const note = (card: string) => `#flashcards\n\nBefore?::1\n\n${card}\n\nAfter?::2\n`
const edit = (card: string, fields: CardFields, settings = s) => {
  const text = note(card)
  const r = editCard(text, parseNote('a.md', text, settings)[1]!, fields, settings)!
  expect(r.text.startsWith('#flashcards\n\nBefore?::1\n\n') && r.text.endsWith('\n\nAfter?::2\n')).toBe(true)
  return r.text.slice('#flashcards\n\nBefore?::1\n\n'.length, -'\n\nAfter?::2\n'.length)
}
const fields = (card: string) => fieldsOf(parseNote('a.md', note(card), s)[1]!)

describe('changing a card in its note', () => {
  it('keeps its form and its dates', () => {
    expect(edit(`Old?::yes\n${SR}`, { front: 'New?', back: 'no' })).toBe(`New?::no\n${SR}`)
    expect(edit(`dog:::Hund\n${TWO}`, { front: 'cat', back: 'Katze' })).toBe(`cat:::Katze\n${TWO}`)
    expect(edit(`Long?\n?\none\ntwo\n${SR}`, { front: 'Long?', back: 'one\nthree' })).toBe(`Long?\n?\none\nthree\n${SR}`)
    expect(edit('Old?::yes ^abc', { front: 'New?', back: 'no' })).toBe('New?::no ^abc')
    expect(edit('Old?::yes', { front: 'New?', back: 'no' })).toBe('New?::no')
  })
  it('shows what can be changed, without what belongs to the note', () => {
    expect(fields('- Old?::yes')).toEqual({ front: 'Old?', back: 'yes' })
    expect(edit('- Old?::yes', { front: 'New?', back: 'no' })).toBe('- New?::no')
    expect(edit('#flashcards/x Old?::yes', { front: 'New?', back: 'no' })).toBe('#flashcards/x New?::no')
    expect(fields('The ==leaf== is ==green== ^abc')).toEqual({ text: 'The ==leaf== is ==green==' })
    expect(fields('![[heart.png]]\n- ==Aorta== %%box 12 30 20 8%%')).toBeNull()
  })
  it('makes a longer card out of a short one if it has to', () => {
    expect(edit(`Old?::yes\n${SR}`, { front: 'New?', back: 'one\ntwo' })).toBe(`New?\n?\none\ntwo\n${SR}`)
    expect(fields(edit('Old?::yes', { front: 'What is a::b?', back: 'x' }))).toMatchObject({ back: 'x' })
  })
  it('keeps the dates of the gaps that are still there', () => {
    expect(edit(`The ==leaf== is ==green==\n${TWO}`, { text: 'A ==leaf== is ==green==' })).toBe(`A ==leaf== is ==green==\n${TWO}`)
    expect(edit(`The ==leaf== is ==green==\n${TWO}`, { text: 'The leaf is ==green==' })).toBe('The leaf is ==green==\n<!--SR:!2027-02-02,9,230-->')
  })
  it('refuses what would no longer be one card', () => {
    expect(() => edit('Old?::yes', { front: ' ', back: 'x' })).toThrow(/question and an answer/)
    expect(() => edit('The ==leaf==', { text: 'The leaf' })).toThrow(/at least one gap/)
    expect(() => edit('The ==leaf==', { text: 'The ==leaf==\n\nA ==tree==' })).toThrow(/at least one gap/)
    const q = parseNote('a.md', note('Old?::yes'), s)[1]!
    expect(editCard(note('Other?::yes'), q, { front: 'a', back: 'b' }, s)).toBeNull()
    expect(editCard(note('Old?::yes').replaceAll('\n', '\r\n'), q, { front: 'a', back: 'b' }, s)!.text).toBe(note('a::b').replaceAll('\n', '\r\n'))
  })
  it('goes on with the changed card in the round', () => {
    const [a, b] = parseNote('a.md', note('The ==leaf== is ==green=='), s) as [any, any]
    const list = [{ q: a, index: 0 }, { q: b, index: 0 }, { q: b, index: 1 }]
    const now = { ...b, key: 'new' }
    expect(withEdited(list, b, now, [1])).toEqual([{ q: a, index: 0 }, { q: now, index: 0 }])
  })
})
