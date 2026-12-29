/** Finds what was meant, in spite of missing letters, typing mistakes and other spellings. */

/** Lower case without accents. Keeps the length, so positions stay valid. */
export function fold(s: string): string {
  const lower = s.toLowerCase()
  const base = lower.length === s.length ? lower : s
  return /^[\x00-\x7f]*$/.test(base) ? base : base.replace(/[^\x00-\x7f]/g, c => {
    const f = c.normalize('NFD')[0]!
    return f.length === c.length ? f : c
  })
}

const composed = (s: string) => (/[\u0300-\u036f]/.test(s) ? s.normalize('NFC') : s)
/** For comparing. Macs, and texts copied from a PDF, may have "ü" as two characters, so positions in the text need `placeIn`. */
export const flat = (s: string) => fold(composed(s))
/** Where a position of the flat text is in the text itself. */
export function placeIn(text: string, at: number): number {
  const whole = composed(text)
  if (whole.length === text.length) return at
  let [flatAt, i] = [0, 0]
  for (const m of text.matchAll(/[^\u0300-\u036f][\u0300-\u036f]*|[\u0300-\u036f]+/g)) {
    if (flatAt >= at) break
    flatAt += composed(m[0]).length
    i = m.index + m[0].length
  }
  return i
}

// ---- Words ----

/** How many letters are wrong, missing, too many or swapped. If the word goes on after what was typed, that counts as a half. */
export function mistakes(typed: string, word: string, max: number): number {
  const w = word.slice(0, typed.length + max)
  let before: number[] = []
  let last = Array.from({ length: w.length + 1 }, (_, j) => j)
  for (let i = 1; i <= typed.length; i++) {
    const row = [i]
    let best = i
    for (let j = 1; j <= w.length; j++) {
      let n = Math.min(last[j]! + 1, row[j - 1]! + 1, last[j - 1]! + (typed[i - 1] === w[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && typed[i - 1] === w[j - 2] && typed[i - 2] === w[j - 1]) n = Math.min(n, before[j - 2]! + 1)
      row.push(n)
      if (n < best) best = n
    }
    if (best > max) return Infinity
    before = last
    last = row
  }
  const whole = w.length === word.length ? last[w.length]! : Infinity
  const n = Math.min(whole, Math.min(...last) + 0.5)
  return n <= max + 0.5 ? n : Infinity
}

const SOUNDS: Record<string, string> = { ph: 'f', th: 't', rh: 'r', ck: 'k', tz: 'z', dt: 't', qu: 'kw', ae: 'a', oe: 'o', ue: 'u', ie: 'i', y: 'i', c: 'k', ß: 's' }
/** Roughly how a word sounds in German and English, so that "fotosintese" is the same as "photosynthese", and "strasse" as "straße". */
export const sound = (word: string) => word.replace(/ph|th|rh|ck|tz|dt|qu|[aou]e|ie|[ycß]/g, s => SOUNDS[s]!).replace(/([aeiou])h(?![aeiou])/g, '$1').replace(/d$/, 't').replace(/(.)\1+/g, '$1')

/** Which letters are in it, one bit for each. A quick way to leave out most words. */
function lettersOf(word: string): number {
  let bits = 0
  for (let i = 0; i < word.length; i++) bits |= 1 << (word.charCodeAt(i) & 31)
  return bits
}
function bitsIn(n: number): number {
  let count = 0
  for (; n; n &= n - 1) count++
  return count
}
interface Asked { text: string; sound: string; letters: number; soundLetters: number; digits: string; max: number }
interface Known { word: string; sound: string; letters: number; soundLetters: number; digits: string }
const known = (word: string): Known => { const s = sound(word); return { word, sound: s, letters: lettersOf(word), soundLetters: s === word ? lettersOf(word) : lettersOf(s), digits: word.replace(/\D+/g, '') } }
/** Too short words, addresses and numbers are like too many others. */
function asked(text: string): Asked | null {
  if (!/^[\p{L}\p{N}]+$/u.test(text)) return null
  const letters = text.replace(/\p{N}+/gu, '').length
  if (letters < 4) return null
  const { word: _, ...k } = known(text)
  return { text, ...k, max: letters < 8 ? 1 : 2 }
}
/** How far a word is from what was typed. 0.5 is only longer. */
function distance(a: Asked, w: Known): number {
  // "debian12" is something else than "debian13".
  if (a.digits && !w.digits.startsWith(a.digits)) return Infinity
  // Hardly anybody gets the first letter of a short word wrong, but "Haus" is like "aus" otherwise.
  if (a.text.length < 6 && a.sound[0] !== w.sound[0] && !(a.text[0] === w.word[1] && a.text[1] === w.word[0])) return Infinity
  const direct = w.word.length >= a.text.length - a.max && bitsIn(a.letters & ~w.letters) <= a.max ? mistakes(a.text, w.word, a.max) : Infinity
  if (direct < 1) return direct
  const more = a.sound.length < 6 ? 0 : a.max - 1
  const heard = a.sound.length > 3 && bitsIn(a.soundLetters & ~w.soundLetters) <= more ? mistakes(a.sound, w.sound, more) + 0.25 : Infinity
  const n = Math.min(direct, heard)
  // Four letters, one of them wrong and the word goes on: that is like almost anything.
  return n > 1 && a.text.length < 5 ? Infinity : n
}

/** All words of some texts, and in how many of them they are. */
export class Words {
  #all = new Map<string, { count: number; known: Known | null }>()
  #of = new Map<unknown, ReadonlySet<string>>()
  /** The words of one text. If it is known already, only what has changed is done, because this happens while somebody types. */
  set(text: unknown, words: ReadonlySet<string>) {
    const old = this.#of.get(text)
    if (old === words) return
    this.#of.set(text, words)
    for (const w of words) if (!old?.has(w)) { const x = this.#all.get(w); if (x) x.count++; else this.#all.set(w, { count: 1, known: null }) }
    if (old) for (const w of old) if (!words.has(w)) this.#less(w)
  }
  /** Forgets all other texts. */
  only(texts: ReadonlySet<unknown>) {
    if (this.#of.size > texts.size) for (const [text, words] of this.#of) if (!texts.has(text)) { this.#of.delete(text); for (const w of words) this.#less(w) }
  }
  #less(word: string) { const x = this.#all.get(word)!; if (!--x.count) this.#all.delete(word) }
  has(word: string) { return this.#all.has(word) }
  /** The words that are most like this one, the most frequent first. Those that contain it are found anyway. */
  like(term: string): string[] {
    const a = asked(term)
    if (!a) return []
    let best = Infinity
    let found: string[] = []
    for (const [word, x] of this.#all) {
      const n = distance(a, x.known ??= known(word))
      if (n > best || n === Infinity || word.includes(term)) continue
      if (n < best) { best = n; found = [] }
      found.push(word)
    }
    return found.sort((x, y) => this.#all.get(y)!.count - this.#all.get(x)!.count).slice(0, 5)
  }
}
/** The words of a few texts. */
export function wordsOf(folded: string[]): Words {
  const words = new Words()
  folded.forEach((text, i) => words.set(i, wordsIn(text)))
  return words
}
/** The words of a text that was folded before. */
export const wordsIn = (folded: string): Set<string> => new Set(folded.match(/[\p{L}\p{N}]{3,40}/gu))

/**
 * What else could have been meant with a word: "wire-guard" for "wireguard", "docker compose" for "docker-compse", or a
 * word that is only a little different. `occurs` tells whether something is in the texts.
 */
export function insteadOf(term: string, words: Words, occurs: (text: string) => boolean): string[] {
  const together = (parts: string[]) => [' ', '-', '_', ''].map(s => parts.join(s))
  const parts = term.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  if (parts.length > 1) {
    if (parts.length > 6 || !parts.some(p => /\p{L}{3}/u.test(p))) return []
    const right = new Map(parts.map(p => [p, words.has(p) || p.length < 3 ? p : words.like(p)[0] ?? p]))
    // First with the same characters in between, as in "/etc/ngnix/nginx.conf".
    const forms = [term.replace(/[\p{L}\p{N}]+/gu, p => right.get(p)!), ...parts.length < 4 && parts.every(p => p.length > 2) ? together(parts.map(p => right.get(p)!)) : []]
    return [...new Set(forms)].filter(f => f !== term && occurs(f))
  }
  // Signs at the edge, as in "docker-" on the way to "docker-compose".
  if (parts[0] && parts[0] !== term) return parts[0].length < 3 ? [] : words.has(parts[0]) ? [parts[0]] : words.like(parts[0])
  const split: string[] = []
  if (/^\p{L}{6,30}$/u.test(term)) for (let i = 3; i <= term.length - 3; i++) {
    const [a, b] = [term.slice(0, i), term.slice(i)]
    if (words.has(a) && words.has(b)) split.push(...together([a, b]).slice(0, 3).filter(occurs))
  }
  return split.length ? split : words.like(term)
}

// ---- Names ----

export type Mark = [from: number, to: number]
export interface Found<T> {
  item: T
  /** What was recognised in the name. */
  marks: Mark[]
  /** All of it is in the name as it was typed. */
  exact: boolean
  score: number
}
/** One letter that is somewhere else in the name, or one typing mistake. */
const STEP = 10_000
const isLetter = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}]/u.test(c)
const startsAt = (name: string, i: number) => !isLetter(name[i - 1])

/**
 * Its letters in this order, with others in between: "srvbck" for "server backup". Each one follows in the same word or
 * begins another one, and there are not too many gaps.
 */
function inOrder(word: string, name: string): { cost: number; marks: Mark[] } | null {
  let at = -1
  for (const c of word) if ((at = name.indexOf(c, at + 1)) < 0) return null
  const n = Math.min(name.length, 200)
  // What it costs at best if a letter of the word is taken from this place of the name, and where the letter before it was.
  let last: number[] = []
  const from: number[][] = []
  for (let i = 0; i < word.length; i++) {
    const row = new Array<number>(n).fill(Infinity)
    const back = new Array<number>(n).fill(-1)
    // The best place for the letter before, in the whole name and in this word. A gap costs a little more the longer it is.
    let [any, anyAt, near, nearAt] = [Infinity, -1, Infinity, -1]
    for (let j = 0; j < n; j++) {
      const before = last[j - 2] ?? Infinity
      if (before < any + 1) { any = before; anyAt = j - 2 } else any += 1
      if (!isLetter(name[j - 1])) near = Infinity
      else if (before < near + 1 && isLetter(name[j - 2])) { near = before; nearAt = j - 2 } else near += 1
      if (name[j] !== word[i]) continue
      const start = startsAt(name, j)
      if (i === 0) { if (start) row[j] = j / 100; continue }
      if (last[j - 1]! < Infinity) { row[j] = last[j - 1]!; back[j] = j - 1 }
      const jump = start ? any + 10 : near + STEP
      if (jump < row[j]!) { row[j] = jump; back[j] = start ? anyAt : nearAt }
    }
    last = row
    from.push(back)
  }
  const cost = Math.min(...last)
  if (Math.floor(cost / STEP) > (word.length < 3 ? 0 : Math.floor(word.length / 2)) || cost === Infinity) return null
  const marks: Mark[] = []
  for (let i = word.length - 1, j = last.indexOf(cost); i >= 0; j = from[i]![j]!, i--) {
    if (marks[0]?.[0] === j + 1) marks[0][0] = j
    else marks.unshift([j, j + 1])
  }
  return { cost: cost + 10, marks }
}

function misspelt(word: Asked | null, name: string): { cost: number; marks: Mark[] } | null {
  let best: { cost: number; marks: Mark[] } | null = null
  if (word) for (const m of name.matchAll(/[\p{L}\p{N}]+/gu)) {
    const cost = distance(word, known(m[0])) * STEP
    if (cost < (best?.cost ?? Infinity)) best = { cost, marks: [[m.index, m.index + m[0].length]] }
  }
  return best
}

function oneName(words: { text: string; asked: Asked | null }[], name: string): Omit<Found<unknown>, 'item'> | null {
  const marks: Mark[] = []
  let [starts, cost] = [0, 0]
  for (const w of words) {
    let at = name.indexOf(w.text)
    if (at >= 0) {
      for (let i = at; i >= 0; i = name.indexOf(w.text, i + 1)) if (startsAt(name, i)) { at = i; starts++; break }
      marks.push([at, at + w.text.length])
      continue
    }
    const [a, b] = [inOrder(w.text, name), misspelt(w.asked, name)]
    const best = a && b ? (a.cost <= b.cost ? a : b) : a ?? b
    if (!best) return null
    cost += best.cost
    marks.push(...best.marks)
  }
  const joined: Mark[] = []
  for (const [a, b] of marks.sort((x, y) => x[0] - y[0])) {
    const before = joined.at(-1)
    if (before && a <= before[1]) before[1] = Math.max(before[1], b); else joined.push([a, b])
  }
  return { marks: joined, exact: cost === 0, score: starts * 10 + (name.startsWith(words[0]!.text) ? 5 : 0) - name.length / 100 - cost }
}

/** Finds things by name. All words must be in it: as they are, or else with letters left out ("srvbck") or typing mistakes. Exact ones come first. */
export function byName<T>(list: Iterable<T>, query: string, nameOf: (item: T) => string): Found<T>[] {
  const words = flat(query).split(/\s+/).filter(Boolean).map(text => ({ text, asked: asked(text) }))
  if (!words.length) return [...list].map(item => ({ item, marks: [], exact: true, score: 0 }))
  const found: Found<T>[] = []
  for (const item of list) {
    const name = nameOf(item)
    const f = oneName(words, flat(name))
    if (f) found.push({ item, ...f, marks: f.marks.map(([a, b]) => [placeIn(name, a), placeIn(name, b)]) })
  }
  return found.sort((a, b) => Number(b.exact) - Number(a.exact) || b.score - a.score)
}
