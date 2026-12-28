import { describe, expect, it } from 'vitest'
import { answer, deckTree, pauseCard, questionsOf, reviewQueue, takeBack, turnFor } from '../src/cards/deck.ts'
import { parseNote } from '../src/cards/parse.ts'
import { DEFAULTS as S, type CardSettings } from '../src/cards/settings.ts'
import { copyDeck } from '../src/share/deck.ts'
import type { Vault } from '../src/vault.ts'

const DAY = '2026-12-28'
function vaultWith(text: string) {
  const notes = new Map([['Bio.md', { path: 'Bio.md', text }]])
  return { notes, text: () => notes.get('Bio.md')!.text, update(path: string, fn: (t: string) => string) { notes.set(path, { path, text: fn(notes.get(path)!.text) }) } }
}
const use = (v: ReturnType<typeof vaultWith>) => v as unknown as Vault

describe('pausing cards', () => {
  it.each([
    ['a new card', 'A::B\n', S, 'A::B\n<!--SR:!2000-01-01,1,250,suspended-->\n'],
    ['one with a date', 'A::B\n<!--SR:!2026-12-20,4,270-->\n', S, 'A::B\n<!--SR:!2026-12-20,4,270,suspended-->\n'],
    ['one with FSRS', 'A::B\n<!--SR:!fsrs,2026-12-20T10:00:00.000Z,3,5.5,5.5,2,1,0,0,2026-12-17T10:00:00.000Z-->\n', { ...S, algorithm: 'FSRS' }, null],
  ] as [string, string, CardSettings, string | null][])('%s', (_, text, s, after) => {
    const v = vaultWith('#flashcards/bio\n\n' + text)
    const item = reviewQueue(questionsOf(use(v), s), '', DAY, s)[0]!
    expect(item).toBeDefined()
    const undo = pauseCard(use(v), item, true, s)!
    if (after) expect(v.text()).toBe('#flashcards/bio\n\n' + after)
    expect(v.text()).toContain(',suspended')
    expect(reviewQueue(questionsOf(use(v), s), '', DAY, s)).toEqual([])
    expect(turnFor(use(v), item, s, DAY)).toBeNull()
    expect(deckTree(questionsOf(use(v), s), DAY)).toMatchObject({ due: 0, fresh: 0, total: 1 })
    // Twice changes nothing.
    expect(pauseCard(use(v), item, true, s)).toBeNull()
    expect(takeBack(use(v), undo, s)).toBe(true)
    expect(v.text()).toBe('#flashcards/bio\n\n' + text)
    pauseCard(use(v), item, true, s)
    const before = questionsOf(use(v), s)[0]!.cards[0]!.schedule
    pauseCard(use(v), { q: questionsOf(use(v), s)[0]!, index: 0 }, false, s)
    const [q] = questionsOf(use(v), s)
    expect(q!.cards[0]).toMatchObject({ locked: null, schedule: before })
  })
  it('leaves the other side of the card alone, also when that is answered', () => {
    const v = vaultWith('#flashcards\n\nA:::B\n<!--SR:!2026-12-20,4,270!2026-12-21,5,250-->\n')
    const [q] = questionsOf(use(v), S)
    pauseCard(use(v), { q: q!, index: 1 }, true, S)
    const queue = reviewQueue(questionsOf(use(v), S), '', DAY, S)
    expect(queue.map(i => i.index)).toEqual([0])
    answer(use(v), queue[0]!, { due: '2027-01-10', interval: 13, ease: 270 }, S)
    expect(v.text()).toContain('<!--SR:!2027-01-10,13,270!2026-12-21,5,250,suspended-->')
  })
})

describe('the copy of a deck', () => {
  const text = `---\ntags: [private]\n---\n#flashcards/school/bio\n\n## Cells\nWhat is this? ![[cell.png]] %%my remark%%::A cell, password: Zk4-made-up-9Qx\n<!--SR:!2026-12-20,4,270-->\n\nThe ==hidden== and ==other== word\n\n## Light\nA:::B\n`
  const questions = [...parseNote('School/Bio.md', text, S), ...parseNote('Other.md', '#flashcards/school/biology\n\nX::Y', S)]
  it('has the cards of this deck only, without what is not meant for others', () => {
    const copy = copyDeck(questions, 'flashcards/school/bio', S, target => (target === 'cell.png' ? 'Files/cell.png' : null))
    expect(copy.cards).toHaveLength(5)
    expect(copy.cards[0]).toMatchObject({ cloze: false, files: { 'cell.png': 'cell.png' } })
    expect(copy.cards.filter(c => c.cloze)).toHaveLength(2)
    expect(copy.media).toEqual([{ name: 'cell.png', path: 'Files/cell.png' }])
    expect([...new Set(copy.anki.map(n => n.deck))]).toEqual(['bio::Cells', 'bio::Light'])
    expect(copy.anki.flatMap(n => n.schedules).every(s => s === null)).toBe(true)
    const all = JSON.stringify([copy.cards, copy.anki.map(({ id: _, ...n }) => n)])
    for (const hidden of ['Zk4-made', 'my remark', '2026-12-20', 'private', 'school']) expect(all).not.toContain(hidden)
  })
})
