/**
 * Cards that hide parts of a picture. In the note they are a picture with a list of blanks below it:
 *
 *     ![[heart.png]]
 *     - ==Aorta== %%box 12 30 20 8%%
 *     - ==Left ventricle== %%box 40 55 15 10%%
 *
 * For the Spaced Repetition plugin this is a text with one blank per line, so both count the same cards and share the schedules.
 * Obsidian does not show what is between "%%". The numbers are the left and upper edge, the width and the height, in percent of the picture.
 */
import { mediaKind } from '../links.ts'
import { CLOZE, withoutId, type Question } from './parse.ts'

export interface Place { x: number; y: number; w: number; h: number }
export interface Occlusion {
  /** Lines above the picture. */
  before: string
  target: string
  boxes: (Place & { text: string; state: 'ask' | 'answer' | 'other' })[]
}
export interface Box extends Place {
  label: string
  /** As it stands in the note, and which card it was. New boxes have neither. */
  source?: string
  was?: number
}

const PICTURE = /^!\[\[([^[\]\n|]+)(?:\|[^[\]\n]*)?\]\]$|^!\[[^\]\n]*\]\(<?([^()<>\n]+?)>?\)$/
const LINE = /^\s*[-*+] (.*?)\s*%%\s*box ((?:\d{1,3}(?:\.\d+)?\s+){3}\d{1,3}(?:\.\d+)?)\s*%%\s*$/

/** Null if the text is anything else, such as an ordinary text with blanks. */
export function readOcclusion(text: string): Occlusion | null {
  if (!text.includes('%%')) return null
  const lines = text.trim().split('\n')
  const at = lines.findIndex(l => PICTURE.test(l.trim()))
  const m = at < 0 ? null : PICTURE.exec(lines[at]!.trim())!
  if (!m || at === lines.length - 1) return null
  let target = m[1]?.trim() ?? m[2]!
  if (!m[1]) try { target = decodeURIComponent(target) } catch { /* a plain % sign */ }
  if (mediaKind(target) !== 'image') return null
  const boxes: Occlusion['boxes'] = []
  for (const line of lines.slice(at + 1)) {
    const b = LINE.exec(line)
    const [x, y, w, h] = b?.[2]!.trim().split(/\s+/).map(Number) ?? []
    if (!b || !(w! > 0 && h! > 0 && x! + w! <= 101 && y! + h! <= 101)) return null
    boxes.push({ x: x!, y: y!, w: w!, h: h!, text: b[1]!, state: b[1]!.includes(CLOZE.ask) ? 'ask' : b[1]!.includes(CLOZE.answer) ? 'answer' : 'other' })
  }
  return { before: lines.slice(0, at).join('\n'), target, boxes }
}

const unmarked = (s: string) => s.replace(new RegExp(`[${Object.values(CLOZE).join('')}]`, 'g'), '')

/** The boxes of a question, to change them. Null if it is no picture card, or was put together by hand in a way that the dialog would break. */
export function boxesOf(q: Question): { target: string; boxes: Box[] } | null {
  const raw = readOcclusion(withoutId(q.key).replace(/^\s*#[^\s#]+\s*/, ''))
  if (q.type !== 'cloze' || !raw || raw.boxes.length !== q.cards.length) return null
  const boxes: (Box | undefined)[] = raw.boxes.map(() => undefined)
  for (const [i, c] of q.cards.entries()) {
    const asked = readOcclusion(c.back)?.boxes.flatMap((b, n) => (b.state === 'answer' ? [{ b, n }] : [])) ?? []
    if (asked.length !== 1) return null
    const { b, n } = asked[0]!
    boxes[n] = { x: b.x, y: b.y, w: b.w, h: b.h, label: unmarked(b.text), source: raw.boxes[n]!.text, was: i }
  }
  return boxes.every(b => b !== undefined) ? { target: raw.target, boxes } : null
}
