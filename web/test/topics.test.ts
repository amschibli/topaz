// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { questionsOf } from '../src/cards/deck.ts'
import { keepListenOptions, languagesOf, listenOptions, listenQueue, spokenCard } from '../src/cards/listen.ts'
import { DEFAULTS } from '../src/cards/settings.ts'
import { bestView, share, topicRound, weakTopics } from '../src/cards/topics.ts'

afterEach(() => localStorage.clear())
const vault = (notes: Record<string, string>) => ({ notes: new Map(Object.entries(notes).map(([path, text]) => [path, { path, text }])) }) as never
const card = (q: string, interval: number, ease: number, due = '2026-12-26') => `${q}::Answer ${q}\n<!--SR:!${due},${interval},${ease}-->\n`
const notes = {
  'Bio.md': '#flashcards/bio\n' + card('Cell', 2, 130) + card('Leaf', 3, 200) + card('Root', 30, 130) + card('Stem', 5, 250) + 'New::Card\n',
  'Net.md': '#flashcards/net\n' + card('DNS', 2, 150) + card('TCP', 1, 170) + card('UDP', 1, 210) + card('ARP', 4, 250),
  'Few.md': '#flashcards/few\n' + card('One', 1, 130) + card('Two', 1, 130),
  'Good.md': '#flashcards/good\n' + ['a', 'b', 'c', 'd'].map(x => card(x, 5, 250)).join(''),
}

describe('weak topics', () => {
  const questions = questionsOf(vault(notes), DEFAULTS)
  it('puts first what is forgotten most', () => {
    const list = weakTopics(questions, DEFAULTS, 'deck')
    // Three of four in one, one of four in the other: "Root" was difficult, but now it waits for a month.
    expect(list.map(t => [t.id, t.weak.length, t.seen, share(t)])).toEqual([['flashcards/net', 3, 4, 0.75], ['flashcards/bio', 2, 4, 0.5]])
    expect(weakTopics(questions, DEFAULTS, 'note').map(t => t.name)).toEqual(['Net', 'Bio'])
    expect(weakTopics([], DEFAULTS, 'deck')).toEqual([])
  })
  it('makes a round that begins with the weakest cards', () => {
    const bio = weakTopics(questions, DEFAULTS, 'deck')[1]!
    const fronts = (n: number) => topicRound(bio, n, () => 0.999).map(i => i.q.cards[i.index]!.front)
    expect(fronts(1)).toEqual(['Cell'])
    // Neither the learned one nor the new one.
    expect(fronts(20).sort()).toEqual(['Cell', 'Leaf', 'Stem'])
  })
  it('shows notes where decks say little', () => {
    expect(bestView(questions)).toBe('deck')
    expect(bestView(questionsOf(vault({ 'Bio.md': notes['Bio.md'] }), DEFAULTS))).toBe('note')
  })
})

describe('listening', () => {
  const one = (text: string) => questionsOf(vault({ 'A.md': '#flashcards\n' + text }), DEFAULTS)
  it('says question and answer, and of a gap only what was missing', () => {
    expect(spokenCard({ q: one('What is DNS?::Names to addresses')[0]!, index: 0 })).toEqual({ question: 'What is DNS?', answer: 'Names to addresses' })
    const gap = spokenCard({ q: one('The ==mitochondria== makes energy')[0]!, index: 0 })
    expect(gap.question.replace(/\s+/g, ' ')).toBe('The … makes energy')
    expect(gap.answer).toBe('mitochondria')
  })
  it('changes the languages for the other direction', () => {
    const q = one('dog:::Hund')[0]!
    expect(q.cards).toHaveLength(2)
    expect(languagesOf({ q, index: 0 }, ['en-GB', 'de-CH'])).toEqual(['en-GB', 'de-CH'])
    expect(languagesOf({ q, index: 1 }, ['en-GB', 'de-CH'])).toEqual(['de-CH', 'en-GB'])
  })
  it('begins with what is due and difficult, and leaves out what cannot be heard', () => {
    const list = one(card('Easy', 3, 250, '2026-12-20') + card('Hard', 3, 150, '2026-12-25') + card('Later', 9, 130, '2027-01-05') + 'New::Card\nPicture::![[a.png]]\n')
    const fronts = (which: 'due' | 'learned' | 'all', n = 20) => listenQueue(list, '', '2026-12-26', which, n, () => 0.999).map(i => i.q.cards[i.index]!.front)
    expect(fronts('due')).toEqual(['Hard', 'Easy', 'Later', 'New'])
    expect(fronts('due', 2)).toEqual(['Hard', 'Easy'])
    expect(fronts('learned').sort()).toEqual(['Easy', 'Hard', 'Later'])
    expect(fronts('all')).toEqual(['Easy', 'Hard', 'Later', 'New'])
    expect(listenQueue(list, 'flashcards/other', '2026-12-26', 'all', 20)).toEqual([])
  })
  it('remembers how someone listens', () => {
    expect(listenOptions('v')).toMatchObject({ which: 'due', count: '20', step: 'click', pause: '4' })
    // Options from before there was a choice wait for a click, too.
    localStorage.setItem('topaz-listen:v', '{"which":"all","pause":"4"}')
    expect(listenOptions('v')).toMatchObject({ which: 'all', step: 'click' })
    keepListenOptions('v', { which: 'all', count: '50', step: 'time', pause: '8', languages: { french: ['fr-FR', 'de-CH'] } })
    expect(listenOptions('v')).toMatchObject({ which: 'all', languages: { french: ['fr-FR', 'de-CH'] } })
    localStorage.setItem('topaz-listen:v', '{broken')
    expect(listenOptions('v').which).toBe('due')
  })
})
