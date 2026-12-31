import type { Note, Vault } from '../vault.ts'
import { locate, noteEase, parseNote, writePaused, writeSchedule, type Card, type Question } from './parse.ts'
import { nextFsrs, usesFsrs } from './fsrs.ts'
import { addDays, calculate, daysBetween, initialEase, type Histogram, type Rating, type Schedule } from './schedule.ts'
import type { CardSettings } from './settings.ts'

export interface Item { q: Question; index: number }
export const cardOf = (i: Item): Card => i.q.cards[i.index]!
export const idOf = (i: Item) => `${i.q.path}\n${i.q.nth}\n${i.index}\n${i.q.key}`

export interface Deck { name: string; path: string; due: number; fresh: number; total: number; children: Deck[] }

/** Notes never change in place, so results can be kept per note object. */
let cache = new WeakMap<Note, Question[]>()
let cachedFor: CardSettings | null = null
export function questionsOf(vault: Pick<Vault, 'notes'>, s: CardSettings): Question[] {
  if (cachedFor !== s) { cache = new WeakMap(); cachedFor = s }
  const out: Question[] = []
  for (const n of vault.notes.values()) {
    let q = cache.get(n)
    if (!q) cache.set(n, (q = parseNote(n.path, n.text, s)))
    for (const x of q) out.push(x)
  }
  return out
}

const isDue = (c: Card, day: string) => !c.locked && c.schedule !== null && c.schedule.due <= day
const isNew = (c: Card) => !c.locked && c.schedule === null
export const inDeck = (q: Question, deck: string) => deck === '' || q.decks.some(d => d === deck || d.startsWith(deck + '/'))

/** The deck tree. The root has an empty path and counts every card once. */
export function deckTree(questions: Question[], day: string): Deck {
  const make = (path: string): Deck => ({ name: path.split('/').at(-1)!, path, due: 0, fresh: 0, total: 0, children: [] })
  const root = make('')
  const all = new Map<string, Deck>([['', root]])
  const get = (path: string): Deck => {
    let d = all.get(path)
    if (!d) {
      all.set(path, (d = make(path)))
      get(path.split('/').slice(0, -1).join('/')).children.push(d)
    }
    return d
  }
  for (const q of questions) {
    const paths = new Set([''])
    for (const d of q.decks) d.split('/').forEach((_, i, parts) => paths.add(parts.slice(0, i + 1).join('/')))
    for (const p of paths) {
      const d = get(p)
      for (const c of q.cards) {
        d.total++
        if (isDue(c, day)) d.due++
        else if (isNew(c)) d.fresh++
      }
    }
  }
  for (const d of all.values()) d.children.sort((a, b) => a.name.localeCompare(b.name))
  return root
}

/** New cards of a deck with an exam ahead: still to learn today, and for a whole day. */
export interface ExamShare { deck: string; left: number; perDay: number }
/** `newLimit` is for new cards without an exam ahead. Those of an exam are as many as its plan says, whichever deck is open. */
export interface QueueOptions { newLimit?: number; exams?: ExamShare[]; oldestFirst?: boolean; shuffleNew?: boolean }
/** Cards to review now: due ones in random order, then new ones in the order of the notes. */
export function reviewQueue(questions: Question[], deck: string, day: string, s: CardSettings, random = Math.random, o: QueueOptions = {}): Item[] {
  const due: Item[] = []
  const fresh: Item[] = []
  for (const q of questions) {
    if (!inDeck(q, deck)) continue
    q.cards.forEach((c, index) => { if (isDue(c, day)) due.push({ q, index }); else if (isNew(c)) fresh.push({ q, index }) })
  }
  const shuffle = (list: Item[]) => {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1))
      ;[list[i], list[j]] = [list[j]!, list[i]!]
    }
  }
  shuffle(due)
  const dueDay = (x: Item) => x.q.cards[x.index]!.schedule!.due
  // Cards of the same day stay shuffled.
  if (o.oldestFirst) due.sort((a, b) => dueDay(a).localeCompare(dueDay(b)))
  if (o.shuffleNew) shuffle(fresh)
  let queue = [...due, ...fresh]
  const seen = new Set<Question>()
  if (s.burySiblingCards) queue = queue.filter(x => !seen.has(x.q) && seen.add(x.q))
  const first = new Set(due)
  const exams = o.exams ?? []
  const pick = (share: 'left' | 'perDay') => {
    let left = o.newLimit ?? Infinity
    const open = exams.map(e => e[share])
    return queue.filter(x => {
      if (first.has(x)) return true
      const mine = [...exams.keys()].filter(i => inDeck(x.q, exams[i]!.deck))
      if (!mine.length) return left-- > 0
      // A card for two exams is learned only once.
      if (!mine.some(i => open[i]! > 0)) return false
      for (const i of mine) open[i]!--
      return true
    })
  }
  const today = pick('left')
  return today.length ? today : pick('perDay')
}

function histogram(questions: Question[], day: string): Histogram {
  const h: Histogram = new Map()
  for (const q of questions) for (const c of q.cards) {
    if (!c.schedule) continue
    const n = daysBetween(day, c.schedule.due)
    h.set(n, (h.get(n) ?? 0) + 1)
  }
  return h
}

export interface Turn { q: Question; card: Card; next: Record<Rating, Schedule> }

/**
 * The card as it is in the note now, and what each answer would lead to.
 * Null if there is nothing left to review, e.g. because it was just answered on another device.
 */
export function turnFor(vault: Pick<Vault, 'notes'>, item: Item, s: CardSettings, day: string, now = new Date()): Turn | null {
  const text = vault.notes.get(item.q.path)?.text
  const q = text === undefined ? null : locate(text, item.q, s)
  const card = q?.cards[item.index]
  if (!q || !card || card.locked || (card.schedule && card.schedule.due > day)) return null
  if (usesFsrs(s)) {
    const make = (r: Rating) => nextFsrs(r, card.schedule, s, now)
    return { q, card, next: { again: make('again'), hard: make('hard'), good: make('good'), easy: make('easy') } }
  }
  const all = questionsOf(vault, s)
  const h = histogram(all, day)
  const interval = card.schedule?.interval ?? 1
  const ease = card.schedule?.ease ?? initialEase(
    all.filter(x => x.path === q.path).flatMap(x => x.cards.flatMap(c => c.schedule?.ease ?? [])), noteEase(text!), s)
  const make = (r: Rating): Schedule => {
    const n = calculate(r, interval, ease, s, h)
    return { due: addDays(day, n.interval), ...n }
  }
  return { q, card, next: { again: make('again'), hard: make('hard'), good: make('good'), easy: make('easy') } }
}

export interface Undo { q: Question; before: string }

/** Saves an answer to the note. Returns what is needed to take it back, or null if the card is gone. */
export function answer(vault: Vault, item: Item, next: Schedule, s: CardSettings): Undo | null {
  let undo: Undo | null = null
  vault.update(item.q.path, text => {
    const q = locate(text, item.q, s)
    if (!q || !q.cards[item.index] || q.cards[item.index]!.locked) return text
    undo = { q, before: text.slice(q.from, q.to) }
    return writeSchedule(text, q, item.index, next, s)
  })
  return undo
}
/** Pauses a card or continues it. Null if it is gone, or has a schedule that Topaz does not know. */
export function pauseCard(vault: Vault, item: Item, paused: boolean, s: CardSettings): Undo | null {
  let undo: Undo | null = null
  vault.update(item.q.path, text => {
    const q = locate(text, item.q, s)
    const card = q?.cards[item.index]
    if (!q || !card || card.locked === 'unknown' || (card.locked === 'suspended') === paused) return text
    undo = { q, before: text.slice(q.from, q.to) }
    return writePaused(text, q, item.index, paused, s)
  })
  return undo
}
export function takeBack(vault: Vault, u: Undo, s: CardSettings): boolean {
  let ok = false
  vault.update(u.q.path, text => {
    const q = locate(text, u.q, s)
    if (!q) return text
    ok = true
    return text.slice(0, q.from) + u.before + text.slice(q.to)
  })
  return ok
}
