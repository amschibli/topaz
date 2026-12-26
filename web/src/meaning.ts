/**
 * Search by meaning. A model on the user's own server turns pieces of the notes into rows of numbers, which are close to each
 * other if the pieces mean something similar. The rows stay on this device. What is searched for becomes such a row as well.
 */
import { redact } from './secrets.ts'
import { nameOf } from './links.ts'
import { smallDb, type SmallDb } from './smallDb.ts'

interface Text { path: string; text: string }
export interface Near { path: string; score: number; /** Where the piece begins. */ from: number; /** Its first words. */ text: string }
export interface Rows { dims: number; rows: Int8Array }
export type Embed = (kind: 'note' | 'query', texts: string[], signal: AbortSignal) => Promise<Rows>
export interface MeaningState { done: number; total: number; problem: string | null }
export interface MeaningOptions { ai: string; model: string; hideSecrets: boolean }
/** What is known of a note. The key changes with its text, so a changed note is simply another one. */
interface Kept { key: string; from: number[]; dims: number; rows: Int8Array }

// ---- Pieces ----

/** Small models only take about 500 words at once, and a piece should be about one thing. */
const PIECE = 1000
/** A heading only begins a new piece if the one before has some text. */
const ENOUGH = 200
const MOST = 400
export interface Piece { from: number; to: number; /** The headings it is under. */ under: string }

export function piecesOf(text: string): Piece[] {
  const out: Piece[] = []
  const heads: string[] = []
  const start = /^---\r?\n[\s\S]*?\n---[ \t]*(?:\r?\n|$)/.exec(text)?.[0].length ?? 0
  const under = () => heads.filter(Boolean).join(' › ')
  let piece: Piece = { from: start, to: start, under: '' }
  const close = (at: number) => { if (text.slice(piece.from, piece.to).trim()) out.push(piece); piece = { from: at, to: at, under: under() } }
  let fence = ''
  for (let at = start; at < text.length && out.length < MOST;) {
    const end = text.indexOf('\n', at)
    const next = end < 0 ? text.length : end + 1
    const line = text.slice(at, next)
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
    if (mark && !fence) fence = mark
    else if (mark && mark[0] === fence[0] && mark.length >= fence.length) fence = ''
    const head = fence || mark ? null : /^(#{1,6})\s+(.*)/.exec(line)
    if (head) {
      heads.length = head[1]!.length - 1
      heads[head[1]!.length - 1] = head[2]!.trim()
      if (piece.to - piece.from >= ENOUGH) close(at)
      else if (!text.slice(piece.from, piece.to).trim()) piece = { from: at, to: at, under: under() }
    }
    if (piece.to - piece.from + line.length > PIECE && piece.to > piece.from) close(at)
    // A paragraph without line ends.
    for (let from = at; from < next; from += PIECE) { if (piece.to > piece.from && from > at) close(from); piece.to = Math.min(next, from + PIECE) }
    at = next
  }
  if (out.length < MOST) close(text.length)
  return out
}
/** Name and headings help to understand a piece that only says "restart it afterwards". */
export function pieceText(n: Text, p: Piece, hideSecrets: boolean): string {
  const body = (hideSecrets ? redact(n.text, p.from, p.to) : n.text.slice(p.from, p.to)).replace(/<!--SR:.*?-->/g, '').replace(/data:[\w/+.-]+;base64,[\w+/=]+/g, '').trim()
  return [nameOf(n.path) + (p.under && ' › ' + p.under), body].filter(Boolean).join('\n')
}
/** Quick, and without the functions that browsers only have on https. */
export function keyOf(s: string): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57]
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677) }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return `${(b >>> 0).toString(36)}${(a >>> 0).toString(36)}-${s.length}`
}

// ---- What is close ----

const lengthOf = (rows: Int8Array, at: number, dims: number) => { let s = 0; for (let i = 0; i < dims; i++) s += rows[at + i]! ** 2; return Math.sqrt(s) || 1 }
/** The best piece of a note. */
function best(query: ArrayLike<number>, long: number, k: Kept): { score: number; piece: number } {
  let [score, piece] = [-1, 0]
  for (let p = 0; p < k.from.length; p++) {
    let sum = 0
    const at = p * k.dims
    for (let i = 0; i < k.dims; i++) sum += query[i]! * k.rows[at + i]!
    sum /= long * lengthOf(k.rows, at, k.dims)
    if (sum > score) [score, piece] = [sum, p]
  }
  return { score, piece }
}
/** How high a good score is differs from model to model. So a note counts if it is well above what the notes have on average. */
export function outstanding<T extends { score: number }>(list: T[], most: number): T[] {
  if (!list.length) return []
  const sorted = [...list].sort((a, b) => b.score - a.score)
  const average = list.reduce((s, x) => s + x.score, 0) / list.length
  const limit = sorted[0]!.score - (sorted[0]!.score - average) * 0.4
  return sorted.filter(x => x.score >= limit).slice(0, most)
}

/** With the first words of the piece. */
function near({ n, k, score, piece }: { n: Text; k: Kept; score: number; piece: number }): Near {
  const from = k.from[piece]!
  const name = nameOf(n.path).toLowerCase()
  const shown = n.text.slice(from, from + 600).replace(/<!--SR:.*?-->/g, '').replace(/^---\r?\n[\s\S]*?\n---/, '').split('\n').map(l => l.replace(/^[\s>#*+-]+(?:\[.\] )?/, '').trim()).filter((l, i) => l && !/^(`{3}|~{3}|\|?[\s:|-]+$)/.test(l) && (i > 0 || l.toLowerCase() !== name)).join(' · ')
    .replace(/!\[\[[^\]]*\]\]/g, '').replace(/\[\[(?:[^\]|]*\|)?([^\]|]*)\]\]/g, '$1').replace(/\*\*|==/g, '')
  return { path: n.path, score, from, text: shown.length > 160 ? shown.slice(0, 159).trimEnd() + '…' : shown }
}

// ---- The index ----

const BATCH = 16
/** Someone who is still writing does not need the numbers of every letter. */
const CALM = 8_000
const dbOf = (dbName: string): SmallDb<Kept> => smallDb(dbName + '-meaning', 'notes', 'key')
export const forgetMeaning = (dbName: string) => dbOf(dbName).drop()

export class Meaning {
  state: MeaningState = { done: 0, total: 0, problem: null }
  #db: SmallDb<Kept>
  #notes: () => Iterable<Text>
  #embed: Embed
  #o: MeaningOptions
  #kept: Map<string, Kept> | null = null
  #keys = new WeakMap<Text, string>()
  #asked = new Map<string, Rows>()
  #listeners = new Set<() => void>()
  #stop = new AbortController()
  #timer: ReturnType<typeof setTimeout> | undefined
  #running: Promise<void> | null = null
  #again = false
  #failures = 0

  constructor(dbName: string, notes: () => Iterable<Text>, embed: Embed, o: MeaningOptions) {
    this.#db = dbOf(dbName)
    this.#notes = notes
    this.#embed = embed
    this.#o = o
  }
  subscribe = (fn: () => void) => { this.#listeners.add(fn); return () => { this.#listeners.delete(fn) } }
  #set(s: Partial<MeaningState>) {
    const next = { ...this.state, ...s }
    if (next.done === this.state.done && next.total === this.state.total && next.problem === this.state.problem) return
    this.state = next
    for (const fn of this.#listeners) fn()
  }
  #key(n: Text): string {
    let key = this.#keys.get(n)
    if (!key) this.#keys.set(n, (key = keyOf([1, this.#o.ai, this.#o.model, this.#o.hideSecrets, n.path, n.text].join('\n'))))
    return key
  }

  /** Looks after a while whether there is something new. */
  touch(after = CALM) {
    if (this.#stop.signal.aborted) return
    clearTimeout(this.#timer)
    this.#timer = setTimeout(() => void this.update(), after)
  }
  close() { this.#stop.abort(); clearTimeout(this.#timer); this.#listeners.clear() }

  /** Brings the index up to date. After a failure it tries again by itself, less and less often. */
  update(): Promise<void> {
    if (this.#running) { this.#again = true; return this.#running }
    clearTimeout(this.#timer)
    return this.#running = this.#update().then(() => { this.#failures = 0; this.#set({ problem: null }) }, e => {
      if (this.#stop.signal.aborted) return
      this.#set({ problem: e instanceof Error ? e.message : String(e) })
      this.touch(Math.min(30, 2 ** this.#failures++) * 60_000)
    }).finally(() => { this.#running = null; if (this.#again) { this.#again = false; if (!this.state.problem) this.touch() } })
  }
  async #update() {
    const { signal } = this.#stop
    this.#kept ??= new Map((await this.#db.all().catch(() => [])).map(k => [k.key, k]))
    const kept = this.#kept
    let used = new Set<string>()
    for (;;) {
      const notes = [...this.#notes()]
      used = new Set(notes.map(n => this.#key(n)))
      const missing = notes.filter(n => !kept.has(this.#key(n)))
      this.#set({ total: notes.length, done: notes.length - missing.length })
      if (!missing.length || signal.aborted) break
      // Several small notes at once, or one large one.
      const group: { n: Text; pieces: Piece[] }[] = []
      let size = 0
      for (const n of missing) {
        const pieces = piecesOf(n.text)
        // A note without text is found by its name.
        if (!pieces.length) pieces.push({ from: 0, to: 0, under: '' })
        if (group.length && size + pieces.length > BATCH) break
        group.push({ n, pieces })
        size += pieces.length
      }
      const texts = group.flatMap(g => g.pieces.map(p => pieceText(g.n, p, this.#o.hideSecrets)))
      const parts: Rows[] = []
      for (let i = 0; i < texts.length; i += BATCH) parts.push(await this.#embed('note', texts.slice(i, i + BATCH), signal))
      if (signal.aborted) return
      const dims = parts[0]!.dims
      const rows = new Int8Array(texts.length * dims)
      let at = 0
      for (const p of parts) { rows.set(p.rows, at); at += p.rows.length }
      let piece = 0
      const fresh = group.map(({ n, pieces }): Kept => ({ key: this.#key(n), from: pieces.map(p => p.from), dims, rows: rows.slice(piece * dims, (piece += pieces.length) * dims) }))
      for (const k of fresh) kept.set(k.key, k)
      // Without space on the device, it works until the page is closed.
      await this.#db.use('readwrite', s => { for (const k of fresh) s.put(k) }).catch(() => {})
    }
    if (signal.aborted) return
    const old = [...kept.keys()].filter(k => !used.has(k))
    for (const k of old) kept.delete(k)
    if (old.length) await this.#db.use('readwrite', s => { for (const k of old) s.delete(k) }).catch(() => {})
  }

  /** The notes that are about the same as this one, the closest first. Null as long as this note was not looked at. */
  like(note: Text, notes: Iterable<Text>, most = 5): Near[] | null {
    const own = this.#kept?.get(this.#key(note))
    if (!own) return null
    // What the note is about as a whole, so that one sentence that is the same everywhere does not decide.
    const middle = new Float64Array(own.dims)
    for (let p = 0; p < own.from.length; p++) { const at = p * own.dims; const long = lengthOf(own.rows, at, own.dims); for (let i = 0; i < own.dims; i++) middle[i]! += own.rows[at + i]! / long }
    const long = Math.sqrt(middle.reduce((s, x) => s + x * x, 0)) || 1
    const list = [...notes].flatMap(n => { const k = n.path === note.path ? undefined : this.#kept!.get(this.#key(n)); return k && k.dims === own.dims && n.text.trim() ? [{ n, k, ...best(middle, long, k) }] : [] })
    // Among few notes, the closest one may still be about something else.
    return list.length < 4 ? [] : outstanding(list, most).map(near)
  }

  /** The notes that are closest to what is searched for. */
  async near(query: string, notes: Iterable<Text>, most = 6, signal: AbortSignal = this.#stop.signal): Promise<Near[]> {
    const words = query.trim().slice(0, 1000)
    if (words.length < 3 || !this.#kept?.size) return []
    let asked = this.#asked.get(words)
    if (!asked) {
      asked = await this.#embed('query', [words], signal)
      this.#asked.set(words, asked)
      if (this.#asked.size > 50) this.#asked.delete(this.#asked.keys().next().value!)
    }
    const { rows: row, dims } = asked
    const long = lengthOf(row, 0, dims)
    const list = [...notes].flatMap(n => { const k = this.#kept!.get(this.#key(n)); return k && k.dims === dims ? [{ n, k, ...best(row, long, k) }] : [] })
    return outstanding(list, most).map(near)
  }
}
