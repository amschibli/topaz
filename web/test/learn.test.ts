// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { questionsOf, reviewQueue, turnFor } from '../src/cards/deck.ts'
import { DEFAULTS } from '../src/cards/settings.ts'
import { minutesOf, readFocus, startFocus, takeFocus } from '../src/learn/focus.ts'
import { focusLine, lastDays, learnedLine, readDay } from '../src/learn/journal.ts'
import { addTag, dueNotes, rateNote, reviewOf } from '../src/learn/notes.ts'
import { examShares, progressOf, startOfDay, unsureCards, type ExamStart, type Plan } from '../src/learn/plans.ts'
import { writeSchedule } from '../src/cards/parse.ts'
import { clean } from '../src/settings/schema.ts'

const note = (path: string, text: string) => ({ path, text })
const vault = (...list: { path: string; text: string }[]) => ({ notes: new Map(list.map(n => [n.path, n])) }) as never

const cards = questionsOf(vault(note('a.md', `#flashcards/net
Q1::A
<!--SR:!2026-12-20,3,250-->
Q2::A
<!--SR:!2027-01-20,9,250-->
Q3::A
<!--SR:!2027-01-02,30,250-->
Q4::A
<!--SR:!2026-12-28,5,250-->
` + Array.from({ length: 10 }, (_, i) => `New ${i}::A\n`).join('')), note('b.md', '#flashcards/other\nX::Y\n')), DEFAULTS)

/** New cards that a session of this deck offers. */
const offered = (plans: Plan[], deck: string, list: typeof cards, today: string, start?: ExamStart, newLimit = Infinity) =>
  reviewQueue(list, deck, today, DEFAULTS, () => 0.5, { newLimit, exams: examShares(plans, list, today, start) }).filter(i => !i.q.cards[i.index]!.schedule)

it('plans the cards for an exam', () => {
  const plan = { name: 'E', date: '2027-01-05', deck: 'flashcards/net' }
  // 11 days, of which 9 are for new cards.
  expect(progressOf(plan, cards, '2026-12-25')).toEqual({ days: 11, total: 14, due: 1, fresh: 10, learning: 2, solid: 2, perDay: 2, left: 2 })
  expect(progressOf({ ...plan, deck: '' }, cards, '2026-12-25').total).toBe(15)
  expect(progressOf(plan, cards, '2027-01-04').perDay).toBe(10)
  expect(progressOf(plan, cards, '2027-01-05')).toMatchObject({ days: 0, perDay: 10 })
  expect(progressOf(plan, cards, '2027-01-06')).toMatchObject({ days: -1, perDay: 0 })
  expect(offered([plan, { ...plan, date: '2026-12-28' }], 'flashcards/net', cards, '2026-12-25')).toHaveLength(10)
  // It is over, so the usual limit counts.
  expect(offered([plan], 'flashcards/net', cards, '2027-01-06', undefined, 4)).toHaveLength(4)
})
it('keeps to the plan of an exam whichever deck is open', () => {
  const plan = { name: 'E', date: '2027-01-05', deck: 'flashcards/net' }
  const decks = (list: ReturnType<typeof offered>) => list.map(i => i.q.decks[0]!.split('/')[1])
  expect(decks(offered([plan], 'flashcards/net', cards, '2026-12-25'))).toEqual(['net', 'net'])
  // The other deck has no exam.
  expect(decks(offered([plan], '', cards, '2026-12-25'))).toEqual(['net', 'net', 'other'])
  expect(decks(offered([plan], 'flashcards', cards, '2026-12-25', undefined, 0))).toEqual(['net', 'net'])
  // An exam about everything also counts in a single deck.
  expect(offered([{ ...plan, deck: '' }], 'flashcards/net', cards, '2026-12-25')).toHaveLength(2)
  // Cards for two exams are not learned twice.
  expect(offered([plan, { ...plan, deck: '' }], '', cards, '2026-12-25')).toHaveLength(2)
})
it.each(['SM-2-OSR', 'FSRS'])('does not call a card known that was only learned the evening before (%s)', algorithm => {
  const s = { ...DEFAULTS, algorithm } as typeof DEFAULTS
  const plan = { name: 'E', date: '2027-01-05', deck: '' }
  let text = '#flashcards\nQ::A\n'
  const list = () => questionsOf(vault(note('a.md', text)), s)
  const answer = (day: string, minutes: number) => {
    const turn = turnFor(vault(note('a.md', text)), { q: list()[0]!, index: 0 }, s, day, new Date(new Date(day + 'T18:00:00').getTime() + minutes * 60_000))
    if (turn) text = writeSchedule(text, turn.q, 0, turn.next.good, s)
  }
  answer('2027-01-04', 0)
  answer('2027-01-04', 11)
  expect(list()[0]!.cards[0]!.schedule!.due > plan.date).toBe(true)
  expect(progressOf(plan, list(), '2027-01-04')).toMatchObject({ solid: 0, learning: 1 })
  expect(unsureCards(plan, list(), '2027-01-04')).toHaveLength(1)
  // Known again on a later day.
  text = '#flashcards\nQ::A\n'
  answer('2026-12-28', 0)
  answer('2026-12-28', 11)
  answer(list()[0]!.cards[0]!.schedule!.due, 0)
  expect(progressOf(plan, list(), '2027-01-02')).toMatchObject({ solid: 1, learning: 0 })
  expect(unsureCards(plan, list(), '2027-01-02')).toEqual([])
  expect(unsureCards(plan, list(), '2027-01-06')).toEqual([])
})
it('knows what is left for today', () => {
  const plan = { name: 'E', date: '2027-01-05', deck: 'flashcards/net' }
  const none = { day: '', fresh: {} }
  const start = startOfDay([plan], cards, '2026-12-25', none)!
  expect(start).toEqual({ day: '2026-12-25', fresh: { 'flashcards/net': 10 } })
  expect(startOfDay([plan], cards, '2026-12-25', start)).toBeNull()
  expect(startOfDay([plan, { ...plan, deck: '' }], cards, '2026-12-25', start)!.fresh).toEqual({ 'flashcards/net': 10, '': 11 })
  expect(startOfDay([{ ...plan, date: '2026-12-24' }], cards, '2026-12-25', none)).toBeNull()
  // 19 in the morning for nine days are three a day.
  const at = (fresh: number, day = '2026-12-25') => ({ day, fresh: { 'flashcards/net': fresh } })
  expect(progressOf(plan, cards, '2026-12-25', at(11))).toMatchObject({ perDay: 2, left: 1 })
  expect(progressOf(plan, cards, '2026-12-25', at(19))).toMatchObject({ perDay: 3, left: 0 })
  expect(progressOf(plan, cards, '2026-12-25', at(19, '2026-12-24'))).toMatchObject({ perDay: 2, left: 2 })
  // Cards that were added since do no harm.
  expect(progressOf(plan, cards, '2026-12-25', at(4))).toMatchObject({ perDay: 2, left: 2 })
  // One card is due, so new ones wait. With nothing due there is another portion.
  expect(offered([plan], 'flashcards/net', cards, '2026-12-25', at(19))).toHaveLength(0)
  expect(offered([plan], 'flashcards/net', cards.filter(q => !q.cards[0]!.schedule), '2026-12-25', at(19))).toHaveLength(3)
})
it('only keeps valid plans', () => {
  const plan = { name: 'E', date: '2027-01-05', deck: '' }
  expect(clean({ plans: [plan], focusMinutes: '45' })).toEqual({ plans: [plan], focusMinutes: '45' })
  for (const bad of [[{ ...plan, date: 'soon' }], [{ ...plan, date: '2027-13-45' }], [null], 'x']) expect(clean({ plans: bad, focusMinutes: '7' })).toEqual({})
})

it('reads notes again after growing breaks, in the form of the plugin', () => {
  const first = rateNote('---\ntags: [review]\n---\ntext\n', 'good', '2026-12-25', DEFAULTS)!
  expect(first).toEqual({ due: '2026-12-28', text: '---\ntags: [review]\nsr-due: 2026-12-28\nsr-interval: 3\nsr-ease: 250\n---\ntext\n' })
  const second = rateNote(first.text, 'easy', '2026-12-28', DEFAULTS)!
  expect(second.text).toMatch(/sr-due: 2027-01-\d\d\nsr-interval: \d+\nsr-ease: 270\n---\ntext\n$/)
  expect(rateNote('#review\r\n', 'hard', '2026-12-25', DEFAULTS)!.text).toBe('---\r\nsr-due: 2026-12-26\r\nsr-interval: 1\r\nsr-ease: 230\r\n---\r\n#review\r\n')
  expect(rateNote('---\na: [\n---\n', 'good', '2026-12-25', DEFAULTS)).toBeNull()
})
it('finds the notes to read', () => {
  const list = [
    note('new.md', '#review'), note('sub.md', '---\ntags: review/net\nsr-due: 2026-12-20\n---\n'), note('later.md', '#review\n'.replace(/^/, '---\nsr-due: 2027-01-01\n---\n')),
    note('odd.md', '---\nsr-due: next week\n---\n#review'), note('no.md', '#reviewed'), note('Templates/t.md', '#review'),
  ]
  expect(dueNotes(list, DEFAULTS, '2026-12-25').map(n => n.path)).toEqual(['sub.md', 'new.md'])
  expect(reviewOf(note('x.md', 'text'), DEFAULTS)).toBeNull()
})
it('adds a tag to those there are', () => {
  expect(addTag('text', 'review')).toBe('---\ntags:\n  - review\n---\ntext')
  expect(addTag('---\ntags: [a]\n---\n', 'review')).toBe('---\ntags: [a, review]\n---\n')
  expect(readDay('').minutes).toBe(0)
  expect(addTag('---\ntags: a, b\n---\n', 'review')).toContain('- b\n  - review')
  expect(addTag('---\na: [\n---\n', 'review')).toBeNull()
})

it('keeps what was learned in the daily notes', () => {
  const text = `# Day\n- 09:10 ${focusLine(25, 'Sub #nets\n: x')}\n- 10:00 ${focusLine(5, '')}\n* ${learnedLine('First\nmore')}\n- Fokus 15 min: Netze #focus\n#learned\n- 5 min walk\n- [x] #learnedly\n`
  expect(readDay(text)).toEqual({ minutes: 45, topics: [['Sub nets : x', 25], ['', 5], ['Netze', 15]], learned: ['First'] })
  const days = lastDays(new Map([['daily/2026-12-24.md', { text }]]), { folder: 'Daily', format: 'YYYY-MM-DD', template: '' }, 3, new Date(2026, 11, 25, 0, 30))
  expect(days.map(d => [d.day, d.path, d.minutes])).toEqual([['2026-12-23', null, 0], ['2026-12-24', 'daily/2026-12-24.md', 45], ['2026-12-25', null, 0]])
  // One note for the whole week is not counted seven times.
  const week = lastDays(new Map([['2026-12.md', { text }]]), { folder: '', format: 'YYYY-MM', template: '' }, 7, new Date(2026, 11, 25, 12))
  expect(week.map(d => d.minutes)).toEqual([0, 0, 0, 0, 0, 0, 45])
})

afterEach(() => localStorage.clear())
it('hands out the timer only once', () => {
  startFocus('db', ' Nets ', 25, 1000)
  expect(readFocus('db')).toEqual({ topic: 'Nets', minutes: 25, from: 1000 })
  expect(readFocus('other')).toBeNull()
  expect(minutesOf(readFocus('db')!, 1000 + 119_000)).toBe(1)
  expect(minutesOf(readFocus('db')!, 1e12)).toBe(25)
  expect(takeFocus('db')).toMatchObject({ topic: 'Nets' })
  expect(takeFocus('db')).toBeNull()
  localStorage.setItem('topaz-focus:db', '{broken')
  expect(readFocus('db')).toBeNull()
})
