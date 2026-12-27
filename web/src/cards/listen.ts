import { speakable } from '../voice.ts'
import { cardOf, inDeck, type Item } from './deck.ts'
import { readOcclusion } from './occlusion.ts'
import { CLOZE, type Question } from './parse.ts'
import { expectedAnswer } from './typed.ts'

export type Which = 'due' | 'learned' | 'all'
export interface ListenOptions {
  which: Which
  count: string
  /** Whether the answer and the next card wait for a click, or come by themselves. */
  step: 'click' | 'time'
  /** Seconds to think before the answer, if it comes by itself. */
  pause: string
  /** The languages of question and answer for each deck, or "" for that of the browser. */
  languages: Record<string, [question: string, answer: string]>
}
const KEY = 'topaz-listen:'
const START: ListenOptions = { which: 'due', count: '20', step: 'click', pause: '4', languages: {} }
export function listenOptions(dbName: string): ListenOptions {
  try { return { ...START, ...JSON.parse(localStorage.getItem(KEY + dbName) ?? '{}') as Partial<ListenOptions> } } catch { return START }
}
export const keepListenOptions = (dbName: string, o: ListenOptions) => { try { localStorage.setItem(KEY + dbName, JSON.stringify(o)) } catch { /* no space; it is asked again */ } }

/** A gap becomes "…", which is heard as a short break. The names of pictures and recordings say nothing. */
const heardOf = (s: string) => s.replace(/!\[\[[^\]\n]*\]\]|!\[[^\]\n]*\]\([^)\n]*\)/g, ' ')
const plain = (s: string) => heardOf(s)
  .replace(new RegExp(`[${CLOZE.ask}${CLOZE.hidden}]\\[(.*?)\\]${CLOZE.end}`, 'g'), (_, hint: string) => (hint === '...' ? ' … ' : ` ${hint} `))
  .replace(new RegExp(`[${Object.values(CLOZE).join('')}]`, 'g'), '').replace(/<[^>]*>/g, ' ')
/** What is said for each side of a card. */
export function spokenCard(i: Item): { question: string; answer: string } {
  const card = cardOf(i)
  // Of a text with gaps, only what was missing. The rest was just heard.
  return { question: plain(card.front), answer: plain(expectedAnswer({ back: heardOf(card.back) })) }
}
const heard = (s: string) => /[\p{L}\p{N}]/u.test(speakable(s))

/** The cards to listen to. Those with nothing but a picture on one side are left out. */
export function listenQueue(questions: Question[], deck: string, day: string, which: Which, count: number, random = Math.random): Item[] {
  let items = questions.filter(q => inDeck(q, deck)).flatMap(q => q.cards.map((_, index): Item => ({ q, index }))).filter(i => {
    const c = cardOf(i)
    if (c.locked || readOcclusion(c.front) || (which === 'learned' && !c.schedule)) return false
    const s = spokenCard(i)
    return heard(s.question) && heard(s.answer)
  })
  if (which === 'due') {
    // First what is due, the most difficult before the others, then what comes next, and new cards at the end.
    const rank = (i: Item) => { const s = cardOf(i).schedule; return s ? (s.due <= day ? s.ease / 1000 : 1 + Date.parse(s.due) / 1e15) : 9 }
    items = items.map(i => ({ i, rank: rank(i) })).sort((a, b) => a.rank - b.rank).map(x => x.i)
  } else if (which === 'learned') {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1))
      ;[items[i], items[j]] = [items[j]!, items[i]!]
    }
  }
  return items.slice(0, count)
}
/** Of a card that is asked both ways, the second one begins with the answer, so the languages change places. */
export const languagesOf = (i: Item, [question, answer]: [string, string]): [string, string] => (/reversed/i.test(i.q.type) && i.index === 1 ? [answer, question] : [question, answer])
