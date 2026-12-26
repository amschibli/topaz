import { describe, expect, it } from 'vitest'
import { askAbout, replaceQuestion } from '../src/cards/improve.ts'
import { parseNote } from '../src/cards/parse.ts'
import { DEFAULTS as s } from '../src/cards/settings.ts'

const SR = '<!--SR:!2027-01-01,3,150-->'
const two = [{ front: 'Q1', back: 'A1' }, { front: 'Q2', back: 'A2' }]
/** Replaces the question at a place in the note. */
const put = (text: string, cards = two, at = 0) => replaceQuestion(text, parseNote('A.md', text, s)[at]!, cards, s)

describe('putting new cards in the place of an old one', () => {
  it('keeps everything around it', () => {
    expect(put(`#flashcards\n\nIntro.\n\nOld::Card\n${SR}\n\nMore text.\n`)).toBe('#flashcards\n\nIntro.\n\nQ1::A1\n\nQ2::A2\n\nMore text.\n')
    // Cards line by line stay line by line, and the others keep their schedules.
    const next = put(`#flashcards\n\nOne::1\n${SR}\nOld::Card\n${SR}\nThree::3\n${SR}\n`, two, 1)
    expect(next).toBe(`#flashcards\n\nOne::1\n${SR}\nQ1::A1\nQ2::A2\nThree::3\n${SR}\n`)
  })
  it('works at the end of a note and with Windows line ends', () => {
    expect(put('#flashcards\r\n\r\nOld::Card')).toBe('#flashcards\r\n\r\nQ1::A1\r\n\r\nQ2::A2')
  })
  it('keeps lists, the deck of the card and its block id', () => {
    expect(put('#flashcards\n\n- Old::Card\n- Other::Card')).toBe('#flashcards\n\n- Q1::A1\n- Q2::A2\n- Other::Card')
    expect(put('#flashcards/bio Old::Card ^abc')).toBe('#flashcards/bio Q1::A1\n\n#flashcards/bio Q2::A2 ^abc')
  })
  it('gives longer cards the empty lines they need', () => {
    const long = [{ front: 'Q', back: 'a\nb' }]
    const next = put('#flashcards\n\nOne::1\nOld::Card\nThree::3', long, 1)!
    expect(next).toBe('#flashcards\n\nOne::1\n\nQ\n?\na\nb\n\nThree::3')
    expect(parseNote('A.md', next, s).map(q => q.cards[0]!.back)).toEqual(['1', 'a\nb', '3'])
  })
  it('replaces a card over several lines', () => {
    expect(put(`#flashcards\n\nOld\n?\nCard\nmore\n${SR}\n\nEnd`)).toBe('#flashcards\n\nQ1::A1\n\nQ2::A2\n\nEnd')
  })
  it('leaves a sentence with blanks in the note as text', () => {
    expect(put(`#flashcards\n\nCells have a ==nucleus== and ==ribosomes==. ^x\n${SR}\n\nEnd`)).toBe('#flashcards\n\nCells have a nucleus and ribosomes. ^x\n\nQ1::A1\n\nQ2::A2\n\nEnd')
  })
  it('changes nothing if the card is gone or the new one is unusable', () => {
    const q = parseNote('A.md', '#flashcards\n\nOld::Card', s)[0]!
    expect(replaceQuestion('#flashcards\n\nNew::Card', q, two, s)).toBeNull()
    expect(() => put('#flashcards\n\nOld::Card', [{ front: '', back: 'x' }])).toThrow(/cannot be saved/)
  })
})

it('tells the AI about all cards of the same text', () => {
  const [both] = parseNote('A.md', '#flashcards\n\n- Dog:::Hund', s)
  expect(askAbout({ q: both!, index: 0 })).toEqual({ front: 'Dog', back: 'Hund', others: [{ front: 'Hund', back: 'Dog' }] })
  const [blanks] = parseNote('A.md', '#flashcards\n\nThe ==heart== pumps ==blood==.', s)
  expect(askAbout({ q: blanks!, index: 1 })).toEqual({ front: 'The heart pumps [...].', back: 'The heart pumps blood.', others: [{ front: 'The [...] pumps blood.', back: 'The heart pumps blood.' }] })
})
