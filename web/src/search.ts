import { byName, flat, fold, insteadOf, placeIn, Words, wordsIn, type Mark } from './fuzzy.ts'
import { onForget } from './forget.ts'
import { nameOf } from './links.ts'
import { aliasesOf, metaOf } from './meta.ts'

export { flat, fold }

export interface Hit {
  path: string
  /** Line around the first match in the text, with the match positions in it. Missing if only the name matched. */
  snippet?: { text: string; marks: Mark[] }
  /** First match in the note text. */
  at?: { from: number; to: number }
  /** The name or alias that is like what was typed, and the letters of it. */
  name?: { text: string; marks: Mark[] }
}
export interface Results {
  hits: Hit[]
  /** How many there are, also beyond the limit. */
  total: number
  /** Words that are in no note, and the similar ones that were searched for instead. */
  instead: [word: string, similar: string[]][]
  /** Nothing fits exactly, so the hits are only similar. */
  loose?: boolean
  /** What is like the search, if it found little. */
  similar?: Hit[]
}
export interface SearchOptions {
  limit?: number
  /** When the notes were last changed. */
  times?: ReadonlyMap<string, number>
  now?: Date
  /** Changes with the notes, so that the list of all words can be kept. */
  version?: string
  /** What is searched, if it is not the notes. Its words are kept separately. */
  kind?: string
  /** Also finds names by some of their letters, and shows what is similar if there are only a few hits. */
  fuzzy?: boolean
}
interface Text { path: string; text: string }

const cache = new Map<string, { text: string; folded: string }>()
export function foldedText(path: string, text: string) {
  const c = cache.get(path)
  if (c?.text === text) return c.folded
  const folded = flat(text)
  cache.set(path, { text, folded })
  return folded
}

// ---- What is asked for ----

export type FilterKey = 'folder' | 'path' | 'tag' | 'changed' | 'after' | 'before'
const isDate = (k: FilterKey) => k === 'changed' || k === 'after' || k === 'before'
interface Filter { key: FilterKey; value: string; not: boolean }
interface Query {
  /** Folded, without the filters. */
  terms: { text: string; quoted: boolean }[]
  without: string[]
  filters: Filter[]
  /** What was typed, without the filters. */
  plain: string
}
/** `rm -rf` must find notes with "-rf", so only filters and "quoted words" can be left out with a minus. */
const PARTS = /(-?)(tag|folder|path|changed|after|before):(?:"([^"]*)"?|([^\s"]*))(?=\s|$)|-"([^"]+)"?|"([^"]+)"?|(\S+)/gi

/** Phones and the hint in the app use the quotation marks of the language. */
const straight = (query: string) => query.replace(/[“”„«»]/g, '"')

export function readQuery(query: string, now = new Date()): Query {
  const q: Query = { terms: [], without: [], filters: [], plain: '' }
  const plain = straight(query).replace(PARTS, (all: string, minus: string | undefined, key: string | undefined, quoted: string | undefined, bare: string | undefined, without: string | undefined, phrase: string | undefined, word: string | undefined) => {
    if (key) {
      const [k, value] = [key.toLowerCase() as FilterKey, (quoted ?? bare!).trim()]
      const date = isDate(k)
      // Something like "after:nginx" or "path:/etc" is just text, but a date may still be half typed.
      if (k === 'path' && value.startsWith('/')) { q.terms.push({ text: flat(all), quoted: true }); return all }
      if (date && !/^[\d-]*$/.test(value) && !period(value, now)) { q.terms.push({ text: flat(all), quoted: true }); return all }
      if (value && (!date || period(value, now))) q.filters.push({ key: k, value, not: minus === '-' })
      return ''
    }
    if (without) { q.without.push(flat(without)); return '' }
    const text = flat(phrase ?? word!)
    if (text !== '"' && text !== '-"') q.terms.push({ text, quoted: phrase !== undefined })
    return phrase ?? word!
  })
  q.plain = plain.replace(/\s+/g, ' ').trim()
  return q
}

/** The value of a filter in the text of the search, or "". */
export const filterOf = (query: string, key: FilterKey) => readQuery(query).filters.find(f => f.key === key && !f.not)?.value ?? ''
/** Sets a filter in the text of the search, or removes it. */
export function withFilter(query: string, key: FilterKey, value: string): string {
  const rest = straight(query).replace(PARTS, (all: string, minus: string | undefined, k: string | undefined) => (k?.toLowerCase() === key && !minus ? '' : all)).replace(/ {2,}/g, ' ').trim()
  return [rest, value && `${key}:${/\s/.test(value) ? `"${value}"` : value}`].filter(Boolean).join(' ')
}

/** "2026", "2026-12", "2026-12-25" and "today", or the time since "7d", "2w", "3m" and "1y" ago. The end is not included. */
function period(s: string, now: Date): [number, number] | null {
  const day = (y: number, m: number, d: number) => new Date(y, m, d).getTime()
  const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()]
  if (/^today$/i.test(s)) return [day(y, m, d), day(y, m, d + 1)]
  const ago = /^(\d{1,4})([dwmy])$/i.exec(s)
  if (ago) {
    const n = Number(ago[1])
    const from = { d: day(y, m, d - n), w: day(y, m, d - 7 * n), m: day(y, m - n, d), y: day(y - n, m, d) }[ago[2]!.toLowerCase() as 'd' | 'w' | 'm' | 'y']
    return [from, Infinity]
  }
  const date = /^(\d{4})(?:-(\d\d)(?:-(\d\d))?)?$/.exec(s)
  if (!date) return null
  const [year, month, dayOf] = [Number(date[1]), date[2] && Number(date[2]), date[3] && Number(date[3])]
  if (month !== undefined && month !== '' && (month < 1 || month > 12)) return null
  if (!month) return [day(year, 0, 1), day(year + 1, 0, 1)]
  if (!dayOf) return [day(year, month - 1, 1), day(year, month, 1)]
  return dayOf <= 31 ? [day(year, month - 1, dayOf), day(year, month - 1, dayOf + 1)] : null
}

/** When a note was changed. A day in its name counts too, so daily notes are found by their day. */
function datesOf(path: string, times: ReadonlyMap<string, number> | undefined): number[] {
  const inName = /(?<!\d)(\d{4})-(\d\d)-(\d\d)(?!\d)/.exec(nameOf(path))
  const changed = times?.get(path)
  return [...(inName ? [new Date(Number(inName[1]), Number(inName[2]) - 1, Number(inName[3]), 12).getTime()] : []), ...(changed === undefined ? [] : [changed])]
}

/** Whether a note passes all filters. One and the same date must fit all that are about time. */
function fits(n: Text, filters: Filter[], o: SearchOptions, now: Date): boolean {
  const times = filters.filter(f => isDate(f.key) && !f.not)
  const during = (t: number) => (f: Filter) => { const [from, to] = period(f.value, now)!; return f.key === 'before' ? t < from : t >= from && (f.key === 'after' || t < to) }
  if (times.length && !datesOf(n.path, o.times).some(t => times.every(during(t)))) return false
  return filters.every(f => {
    if (f.key === 'tag') {
      const tag = f.value.replace(/^#/, '').toLowerCase()
      return metaOf(n).tags.some(t => t.toLowerCase() === tag || t.toLowerCase().startsWith(tag + '/')) !== f.not
    }
    if (f.key === 'folder') return flat(n.path).startsWith(flat(f.value.replace(/^\/+|\/+$/g, '')) + '/') !== f.not
    // As in Obsidian, so that lists of notes work there, too.
    if (f.key === 'path') return flat(n.path).includes(flat(f.value)) !== f.not
    return !f.not || !datesOf(n.path, o.times).some(t => during(t)(f))
  })
}

// ---- Similar words ----

const ownWords = new WeakMap<object, Set<string>>()
/** Of the notes, and of the pictures and documents. */
const vocabularies = new Map<string, { version: string; words: Words }>()
onForget(() => { cache.clear(); vocabularies.clear() })
function allWords(notes: Text[], { version, kind = '' }: SearchOptions): Words {
  const kept = version === undefined ? undefined : vocabularies.get(kind)
  if (kept && kept.version === version) return kept.words
  const words = kept?.words ?? new Words()
  for (const n of notes) {
    let own = ownWords.get(n)
    if (!own) ownWords.set(n, (own = wordsIn(flat(nameOf(n.path)) + '\n' + foldedText(n.path, n.text))))
    words.set(n.path, own)
  }
  words.only(new Set(notes.map(n => n.path)))
  if (version !== undefined) vocabularies.set(kind, { version, words })
  return words
}

// ---- Searching ----

const has = (text: string, any: string[]) => any.some(t => text.includes(t))
function inHeading(text: string, groups: string[][]): boolean {
  const next = (from: number) => { const i = text.indexOf('\n#', from); return i < 0 ? -1 : i + 1 }
  for (let at = text.startsWith('#') ? 0 : next(0); at >= 0; at = next(at)) {
    const end = text.indexOf('\n', at)
    const line = text.slice(at, end < 0 ? undefined : end)
    if (/^#{1,6}\s/.test(line) && groups.every(g => has(line, g))) return true
  }
  return false
}

const narrow = <T extends Text>(all: T[], { filters, without }: Query, o: SearchOptions, now: Date): T[] => (filters.length || without.length
  ? all.filter(n => fits(n, filters, o, now) && !(without.length && (has(flat(n.path), without) || has(foldedText(n.path, n.text), without)))) : all)
/** The notes that the filters of a search leave, whatever its words are. */
export const passing = <T extends Text>(all: Iterable<T>, query: string, o: SearchOptions = {}): T[] => { const now = o.now ?? new Date(); return narrow([...all], readQuery(query, now), o, now) }

/** With fewer hits than this, similar notes are shown as well. */
const FEW = 5
const MOST_SIMILAR = 8

/**
 * All words must occur, in the name or the text. "Quoted words" belong together, -"words" must not occur, and
 * tag:, folder:, path:, changed:, after: and before: narrow it down. If a word is nowhere, similar ones are tried.
 */
export function find(all: Iterable<Text>, query: string, o: SearchOptions = {}): Results {
  const now = o.now ?? new Date()
  const q = readQuery(query, now)
  const { terms, without, filters, plain } = q
  if (!terms.length && !filters.length && !without.length) return { hits: [], total: 0, instead: [] }
  const every = [...all]
  const notes = narrow(every, q, o, now)
  const exact = match(notes, terms.map(t => [t.text]), flat(plain), filters.some(f => isDate(f.key)), o)
  if (!terms.length || exact.total >= (o.fuzzy ? FEW : 1)) return { ...exact, instead: [] }

  const occurs = (text: string) => every.some(n => flat(n.path).includes(text) || foldedText(n.path, n.text).includes(text))
  const words = allWords(every, o)
  const nowhere = new Set(exact.total ? [] : terms.filter(t => !occurs(t.text)).map(t => t.text))
  const others = new Map(terms.flatMap(t => { const s = !t.quoted && (o.fuzzy || nowhere.has(t.text)) ? insteadOf(t.text, words, occurs) : []; return s.length ? [[t.text, s] as const] : [] }))
  const groups = terms.map(t => [...nowhere.has(t.text) && others.has(t.text) ? [] : [t.text], ...others.get(t.text) ?? []])
  const second = others.size ? match(notes, groups, groups.map(g => g[0]).join(' '), false, exact.total ? { ...o, limit: MOST_SIMILAR + FEW } : o) : { hits: [], total: 0 }
  const instead = second.total ? [...others].filter(([word]) => nowhere.has(word)) : []
  if (!o.fuzzy) return second.total ? { ...second, instead } : { ...exact, instead }

  // "srvbck" is in no text, but it can be the note "Server backup".
  const there = new Set([...exact.hits, ...second.hits].map(h => h.path))
  const named = new Map<string, Hit>()
  if (second.total < FEW && !terms.some(t => t.quoted)) {
    const names = notes.filter(n => !there.has(n.path)).flatMap(n => [nameOf(n.path), ...aliasesOf(n)].map(name => ({ path: n.path, name })))
    for (const { item, marks } of byName(names, terms.map(t => t.text).join(' '), x => x.name)) {
      if (named.size === MOST_SIMILAR) break
      if (!named.has(item.path)) named.set(item.path, { path: item.path, name: { text: item.name, marks } })
    }
  }
  if (exact.total) return { ...exact, instead: [], similar: [...second.hits.filter(h => !exact.hits.some(x => x.path === h.path)), ...named.values()].slice(0, MOST_SIMILAR) }
  return { hits: [...second.hits, ...named.values()], total: second.total + named.size, instead, loose: second.total + named.size > 0 }
}
export const search = (notes: Iterable<Text>, query: string, limit?: number): Hit[] => find(notes, query, { limit }).hits

function match(notes: Text[], groups: string[][], whole: string, byTime: boolean, { limit = 60, times }: SearchOptions): Omit<Results, 'instead'> {
  const hits: { n: Text; score: number }[] = []
  for (const n of notes) {
    if (!groups.length) { hits.push({ n, score: 0 }); continue }
    const path = flat(n.path)
    const inName = groups.every(g => has(path, g))
    const text = foldedText(n.path, n.text)
    if (!inName && !groups.every(g => has(path, g) || has(text, g))) continue
    const name = flat(nameOf(n.path))
    const score = name === whole || aliasesOf(n).some(a => flat(a) === whole) ? 0 : name.startsWith(whole) ? 1 : groups.every(g => has(name, g)) ? 2 : inName ? 3 : inHeading(text, groups) ? 4 : 5
    hits.push({ n, score })
  }
  const newest = times && (groups.length > 0 || byTime) ? (a: Text, b: Text) => (times.get(b.path) ?? 0) - (times.get(a.path) ?? 0) : () => 0
  hits.sort((a, b) => a.score - b.score || newest(a.n, b.n) || a.n.path.localeCompare(b.n.path))
  return { total: hits.length, hits: hits.slice(0, limit).map(h => hitOf(h.n, groups.flat())) }
}

function hitOf(n: Text, terms: string[]): Hit {
  const hit: Hit = { path: n.path }
  const text = foldedText(n.path, n.text)
  const term = terms.find(t => text.includes(t))
  if (!term) return hit
  const from = text.indexOf(term)
  hit.at = { from: placeIn(n.text, from), to: placeIn(n.text, from + term.length) }
  const lineFrom = Math.max(text.lastIndexOf('\n', from) + 1, from - 40)
  const lineEnd = text.indexOf('\n', from)
  const lineTo = Math.min(lineEnd < 0 ? text.length : lineEnd, lineFrom + 160)
  const part = text.slice(lineFrom, lineTo)
  const marks: Mark[] = []
  for (const t of terms) for (let i = part.indexOf(t); i >= 0; i = part.indexOf(t, i + t.length)) marks.push([i, i + t.length])
  marks.sort((a, b) => a[0] - b[0])
  // Marks are counted in the line that is shown.
  const shown = n.text.slice(placeIn(n.text, lineFrom), placeIn(n.text, lineTo))
  hit.snippet = { text: shown, marks: marks.filter((m, i) => i === 0 || m[0] >= marks[i - 1]![1]).map(([a, b]) => [placeIn(shown, a), placeIn(shown, b)]) }
  return hit
}
