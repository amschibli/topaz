import { t } from '../i18n.ts'
import { findWikilinks, isDocument, isPdf, isSlides } from '../links.ts'

/** A page of a PDF, a slide, or a part of a Word file, and which text on it: the first piece of text and the letter in it, then the last. Obsidian counts the same way. */
export type Selection = [from: number, fromLetter: number, to: number, toLetter: number]
export interface Place { page: number; selection: Selection | null }

/** Reads "page=3&selection=4,0,5,12", as Obsidian writes it after the # of a link. */
export function readPlace(s: string): Place | null {
  const get = (key: string) => new RegExp(`(?:^|&)${key}=([\\d,]+)`).exec(s)?.[1]
  const page = Number(get('page'))
  if (!Number.isSafeInteger(page) || page < 1) return null
  const n = get('selection')?.split(',').map(Number)
  return { page, selection: n?.length === 4 && (n[0]! < n[2]! || (n[0] === n[2] && n[1]! < n[3]!)) ? (n as Selection) : null }
}
export const placeText = (p: Place) => `page=${p.page}${p.selection ? `&selection=${p.selection.join(',')}` : ''}`
/** Word and PowerPoint files have no pages, but it is counted the same way. */
export const pageName = (path: string, n: number, title = '') => (isPdf(path) ? t`Page ${n}` : isSlides(path) ? t`Slide ${n}` : title || t`Part ${n}`)
/** Without its ending. */
export const documentName = (path: string) => path.split('/').at(-1)!.replace(/\.(pdf|docx|pptx)$/i, '')
/** A link that also Obsidian opens, in a PDF at the right place. `target` is the file as links name it, `title` the heading of the part. */
export function pdfLink(target: string, p: Place, title = '') {
  const name = documentName(target)
  const heading = title.replace(/[[\]|#\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).trim()
  return `[[${target}#${placeText(p)}|${isPdf(target) ? t`${name}, page ${p.page}` : isSlides(target) ? t`${name}, slide ${p.page}` : heading ? `${name}, ${heading}` : t`${name}, part ${p.page}`}]]`
}

/** Text as it comes from the lines of a page, made into one paragraph. */
export const flow = (s: string) => s.replace(/(\p{L})[-\u00AD]\s*\n\s*(\p{Ll})/gu, '$1$2').replace(/\s+/g, ' ').trim()
/** Puts words together that are divided at the end of a line, and keeps the lines. */
export const whole = (s: string) => s.replace(/(\p{L})[-\u00AD][^\S\n]*\n[^\S\n]*(\p{Ll}\S*)(?:[^\S\n]+|\n|$)/gu, '$1$2\n')
export const quote = (text: string, link: string) => `> ${flow(text)}\n>\n> ${link}\n`
/** Adds a quote at the end of a note, with one empty line before it. */
export function appendQuote(note: string, q: string): string {
  const eol = note.includes('\r\n') ? '\r\n' : '\n'
  const body = note.replace(/\s+$/, '')
  return (body ? body + eol + eol : '') + q.replace(/\n/g, eol)
}

/** A link to a passage, found in a note. It shows as a highlight in the PDF. */
export interface Mark { place: Place; note: string; from: number; to: number }
type Found = { target: string; place: Place; from: number; to: number }[]
interface NoteText { path: string; text: string }
const cache = new WeakMap<NoteText, Found>()
export function marksIn(notes: Iterable<NoteText>, path: string, findFile: (target: string, source: string) => string | null): Mark[] {
  const out: Mark[] = []
  for (const n of notes) {
    let found = cache.get(n)
    if (!found) {
      found = /\.(pdf|docx|pptx)#/i.test(n.text) ? findWikilinks(n.text).flatMap(l => { const place = isDocument(l.target) && readPlace(l.heading); return place ? [{ target: l.target, place, from: l.from, to: l.to }] : [] }) : []
      cache.set(n, found)
    }
    for (const f of found) if (findFile(f.target, n.path) === path) out.push({ place: f.place, note: n.path, from: f.from, to: f.to })
  }
  return out.sort((a, b) => a.place.page - b.place.page || (a.place.selection?.[0] ?? -1) - (b.place.selection?.[0] ?? -1))
}

// ---- Pages below each other ----

export const GAP = 12
/** Where each page begins. `shapes` are the heights of pages that are one wide. The last number is the end. */
export function topsOf(shapes: number[], width: number): number[] {
  const tops = [GAP]
  for (const s of shapes) tops.push(tops.at(-1)! + Math.round(width * s) + GAP)
  return tops
}
/** The page at this height, counted from 0. */
export function pageAt(tops: number[], y: number): number {
  let [low, high] = [0, tops.length - 2]
  while (low < high) { const mid = (low + high + 1) >> 1; if (tops[mid]! <= y) low = mid; else high = mid - 1 }
  return low
}

// ---- Search ----

export interface Piece { str: string; hasEOL?: boolean }
/** Finds text in the pieces of a page, also across lines. */
export function findIn(pieces: Piece[], query: string, fold: (s: string) => string): Selection[] {
  const words = fold(query).trim().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  let all = ''
  const starts: number[] = []
  for (const p of pieces) { starts.push(all.length); all += p.str + (p.hasEOL ? '\n' : '') }
  const at = (pos: number, end: boolean): [number, number] => {
    let i = starts.length - 1
    while (i > 0 && (end ? starts[i]! >= pos : starts[i]! > pos)) i--
    // Pieces can be empty, and the line end belongs to none.
    return [i, Math.min(pos - starts[i]!, pieces[i]!.str.length)]
  }
  const pattern = new RegExp(words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), 'g')
  return [...fold(all).matchAll(pattern)].map(m => [...at(m.index, false), ...at(m.index + m[0].length, true)] as Selection)
}

/** The text of a selection. */
export function textOf(pieces: Piece[], [from, a, to, b]: Selection): string {
  let out = ''
  for (let i = from; i <= to && i < pieces.length; i++) {
    const p = pieces[i]!
    out += p.str.slice(i === from ? a : 0, i === to ? b : undefined) + (p.hasEOL && i < to ? '\n' : '')
  }
  return out
}

/** Pages as people write them: "12-18, 20". Null if that is not to be understood, or not in the file. */
export function readPages(input: string, pages: number): number[] | null {
  const out = new Set<number>()
  for (const part of input.split(/[,;]/).map(s => s.trim()).filter(Boolean)) {
    const m = /^(\d+)(?:\s*[-–—]\s*(\d+))?$/.exec(part)
    const [from, to] = [Number(m?.[1]), Number(m?.[2] ?? m?.[1])]
    if (!m || from < 1 || to < from || to > pages) return null
    for (let n = from; n <= to; n++) out.add(n)
  }
  return out.size ? [...out].sort((a, b) => a - b) : null
}

// ---- Where the user was ----

export interface Spot { page: number; /** How far down the page, from 0 to 1. */ down: number; zoom: number }
const KEY = 'samidian-pdf:'
const readAll = (dbName: string): Record<string, Spot> => { try { const v = JSON.parse(localStorage.getItem(KEY + dbName) ?? '{}') as unknown; return v && typeof v === 'object' ? v as Record<string, Spot> : {} } catch { return {} } }
export function readSpot(dbName: string, path: string): Spot {
  const s = readAll(dbName)[path]
  return s && [s.page, s.down, s.zoom].every(Number.isFinite) ? s : { page: 1, down: 0, zoom: 1 }
}
export function keepSpot(dbName: string, path: string, spot: Spot) {
  const { [path]: _, ...rest } = readAll(dbName)
  // The last ones are at the end.
  try { localStorage.setItem(KEY + dbName, JSON.stringify(Object.fromEntries([...Object.entries(rest).slice(-99), [path, spot]]))) } catch { /* no space; it starts at the top next time */ }
}
