import { expect, it } from 'vitest'
import { parseNote } from '../src/cards/parse.ts'
import { DEFAULTS as s } from '../src/cards/settings.ts'
import { untaggedCards, untaggedNotes, withCardTag } from '../src/cards/untagged.ts'

it('finds flashcards that never show up, but not everything with two colons', () => {
  const count = (text: string, settings = s) => untaggedCards('a.md', text, settings)
  expect(count('# Cells\n\nWhat makes energy?::Mitochondria\n**Why?**::Because\nWord:::Wort\n')).toBe(3)
  expect(count('What is long?\n?\nThis answer\n')).toBe(1)
  expect(count('#flashcards\n\nWhat?::That\n')).toBe(0)
  expect(count('The router is fe80::1. Is it on?\n\nstatus:: done\n')).toBe(0)
  expect(count('Is `std::sort` fast? Yes.\n')).toBe(0)
  expect(count('What?::That\n', { ...s, convertFoldersToDecks: true })).toBe(0)
  expect(count('What?::That\n', { ...s, flashcardTags: ['#cards'] })).toBe(1)
})
it('puts the tag where it counts for all cards, and changes nothing else', () => {
  const note = '---\nip: 10.0.0.1\n---\n# A\n\nWhat?::That\n'
  expect(withCardTag(note, s)).toBe('---\nip: 10.0.0.1\n---\n#flashcards\n\n# A\n\nWhat?::That\n')
  expect(withCardTag('What?::That\r\n', s)).toBe('#flashcards\r\n\r\nWhat?::That\r\n')
  expect(parseNote('a.md', withCardTag(note, s), s)).toHaveLength(1)
  const notes = new Map([['b.md', note], ['a.md', note], ['c.md', 'Nothing']].map(([path, text]) => [path!, { path, text }])) as any
  expect(untaggedNotes({ notes }, s)).toEqual([{ path: 'a.md', count: 1 }, { path: 'b.md', count: 1 }])
})
