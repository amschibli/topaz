import { onForget } from '../forget.ts'
import { t } from '../i18n.ts'
import { cardOf, inDeck, type Item } from './deck.ts'
import { CLOZE, type Card, type Question } from './parse.ts'
import type { CardSettings } from './settings.ts'

/** A round of cards outside the schedule. Nothing of it is written into the notes. */
export interface Exam { items: Item[]; at: number; wrong: Item[] }

/** Kept on this device, so that neither a look into a note nor a restart ends the exam. Only says which cards, not what they contain. */
interface Saved { saved: number; at: number; wrong: number[]; items: [path: string, nth: number, index: number, key: string][] }
const PREFIX = 'topaz-exam:'
const MAX_AGE = 30 * 86_400_000
/** The round as it is on the screen. A card whose question was corrected meanwhile is only found here. */
const running = new Map<string, { saved: number; exam: Exam }>()
onForget(() => running.clear())

/** A short stand-in for the text of a question. */
export function shortKey(s: string): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57]
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36)
}

export function setExam(dbName: string, exam: Exam | null, now = Date.now()) {
  if (!exam) { running.delete(dbName); localStorage.removeItem(PREFIX + dbName); return }
  running.set(dbName, { saved: now, exam })
  const saved: Saved = { saved: now, at: exam.at, wrong: exam.wrong.map(i => exam.items.indexOf(i)), items: exam.items.map(({ q, index }) => [q.path, q.nth, index, shortKey(q.key)]) }
  try { localStorage.setItem(PREFIX + dbName, JSON.stringify(saved)) } catch { /* no space: then it lasts until the app is closed */ }
}
function read(dbName: string, now: number): Saved | null {
  try {
    const s = JSON.parse(localStorage.getItem(PREFIX + dbName) ?? 'null') as Saved | null
    return s && Array.isArray(s.items) && Array.isArray(s.wrong) && Number.isInteger(s.at) && now - s.saved < MAX_AGE ? s : null
  } catch { return null }
}
/** Whether there is a round with open questions. */
export function examOpen(dbName: string, now = Date.now()): boolean { const s = read(dbName, now); return !!s && s.at < s.items.length }

/** The round to go on with. Cards that no longer exist are left out. */
export function examOf(dbName: string, questions: Question[], now = Date.now()): Exam | null {
  const s = read(dbName, now)
  const here = running.get(dbName)
  if (!s) return here?.exam ?? null
  const paths = new Set(s.items.map(i => i[0]))
  const id = (path: string, nth: number, index: number, key: string) => [path, nth, index, key].join('\n')
  const cards = new Map(questions.filter(q => paths.has(q.path)).flatMap(q => { const key = shortKey(q.key); return q.cards.map((_, index): [string, Item] => [id(q.path, q.nth, index, key), { q, index }]) }))
  const items = s.items.map((x, i) => cards.get(id(...x)) ?? (here?.saved === s.saved ? here.exam.items[i] : undefined))
  const there = (x: Item | undefined): x is Item => x !== undefined
  const exam = { items: items.filter(there), at: items.slice(0, s.at).filter(there).length, wrong: s.wrong.map(i => items[i]).filter(there) }
  return exam.items.length ? exam : null
}

const all = (questions: Question[], fits: (c: Card) => boolean): Item[] => questions.flatMap(q => q.cards.flatMap((c, index) => (!c.locked && fits(c) ? [{ q, index }] : [])))

export function drawExam(questions: Question[], deck: string, count: number, learnedOnly: boolean, random = Math.random): Item[] {
  const list = all(questions.filter(q => inDeck(q, deck)), c => !learnedOnly || c.schedule !== null)
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[list[i], list[j]] = [list[j]!, list[i]!]
  }
  return list.slice(0, count)
}

/** Cards that were often answered with Again or Hard: each such answer takes 20 off the ease. The hardest come first. */
export function difficultCards(questions: Question[], s: Pick<CardSettings, 'baseEase'>): Item[] {
  const ease = (i: Item) => cardOf(i).schedule!.ease
  return all(questions, c => c.schedule !== null && c.schedule.ease <= s.baseEase - 40).sort((a, b) => ease(a) - ease(b))
}

/** The question as one line of plain text. */
export function cardLine(card: Pick<Card, 'front'>): string {
  const s = card.front.replace(new RegExp(`[${Object.values(CLOZE).join('')}]`, 'g'), '')
    .replace(/!?\[\[(?:[^\]|]*\|)?([^\]|]*)\]\]/g, '$1').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<[^>]+>/g, ' ')
    .replace(/^\s*(?:#{1,6}|>|[-*+])\s+/gm, '').replace(/(\*\*|__|==|~~|`)/g, '').replace(/\s+/g, ' ').trim()
  return s.length > 140 ? s.slice(0, 139).trimEnd() + '…' : s || t`Card without text`
}
