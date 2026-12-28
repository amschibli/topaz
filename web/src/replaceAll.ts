import { isInside } from './files.ts'
import { findWikilinks } from './links.ts'

/** What to look for in all notes, and what to put there. */
export interface Look { find: string; replace: string; matchCase: boolean; words: boolean; /** "Topaz" and "TOPAZ" stay written like that. */ keepCase: boolean; /** Empty for all. */ folder: string }
/** `link`: it is part of an address, which would then lead somewhere else. */
export interface Place { from: number; to: number; link: boolean }
export interface Found { path: string; text: string; places: Place[] }

/** More than that is a mistake, or needs too much memory. */
export const MOST = 20_000

const inWord = '[\\p{L}\\p{N}_]'
/** Only plain text, so no pattern can take forever. */
export function patternOf(look: Look): RegExp | null {
  if (!look.find) return null
  const plain = look.find.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')
  return new RegExp(look.words ? `(?<!${inWord})${plain}(?!${inWord})` : plain, look.matchCase ? 'gu' : 'giu')
}

const hits = (ranges: [number, number][], from: number, to: number) => ranges.some(([a, b]) => from < b && to > a)

export function placesIn(text: string, pattern: RegExp, most = MOST): Place[] {
  const out: Place[] = []
  let ranges: { plans: [number, number][]; links: [number, number][] } | null = null
  for (const m of text.matchAll(pattern)) {
    if (out.length >= most) break
    // Most notes have no match, so only the others are looked at more closely.
    ranges ??= {
      plans: [...text.matchAll(/<!--SR:[\s\S]*?-->/g)].map(x => [x.index, x.index + x[0].length]),
      links: [
        ...findWikilinks(text).map((l): [number, number] => [l.targetFrom, l.heading ? Math.max(l.targetTo, text.indexOf('#', l.targetFrom) + 1 + l.heading.length) : l.targetTo]),
        ...[...text.matchAll(/\]\([^()\s]*(?:\([^()\s]*\)[^()\s]*)*|\bhttps?:\/\/[^\s<>)\]]+/g)].map((x): [number, number] => [x.index, x.index + x[0].length]),
      ],
    }
    const to = m.index + m[0].length
    // The times of flashcards.
    if (!hits(ranges.plans, m.index, to)) out.push({ from: m.index, to, link: hits(ranges.links, m.index, to) })
  }
  return out
}

/** Everything that fits, by path, and whether it was too much. */
export function findAll(notes: Iterable<{ path: string; text: string }>, look: Look): { found: Found[]; count: number; tooMany: boolean } {
  const pattern = patternOf(look)
  const found: Found[] = []
  let count = 0
  if (pattern) {
    for (const { path, text } of notes) {
      if (look.folder && !isInside(path, look.folder)) continue
      const places = placesIn(text, pattern, MOST + 1 - count)
      if (places.length) found.push({ path, text, places })
      count += places.length
      if (count > MOST) return { found, count, tooMany: true }
    }
  }
  return { found: found.sort((a, b) => a.path.localeCompare(b.path)), count, tooMany: false }
}

/** What is written instead of `old`. */
export function insteadOf(old: string, { replace, keepCase, matchCase }: Look): string {
  if (!keepCase || matchCase || !replace) return replace
  const letters = old.replace(/[^\p{L}]/gu, '')
  if (letters.length > 1 && letters === letters.toUpperCase() && letters !== letters.toLowerCase()) return replace.toUpperCase()
  const [first] = old
  return first !== first!.toLowerCase() ? replace[0]!.toUpperCase() + replace.slice(1) : replace
}

export function replaced(text: string, places: Place[], look: Look): string {
  let out = ''
  let at = 0
  for (const p of places) { out += text.slice(at, p.from) + insteadOf(text.slice(p.from, p.to), look); at = p.to }
  return out + text.slice(at)
}

/** The line around a place, not too long. */
export function around(text: string, { from, to }: Place): { before: string; after: string } {
  const start = text.lastIndexOf('\n', from - 1) + 1
  const end = text.indexOf('\n', to)
  const before = text.slice(from === 0 ? 0 : start, from)
  const after = text.slice(to, end < 0 ? text.length : end).trimEnd()
  return { before: before.length > 50 ? '…' + before.slice(-50) : before.trimStart(), after: after.length > 80 ? after.slice(0, 80) + '…' : after }
}
