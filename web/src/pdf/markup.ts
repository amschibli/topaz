/** What is drawn on the pages of a PDF: highlights, handwriting and text. All places are in the points of the page itself, as the file has them. */

export type Color = [number, number, number]
export type Rect = [left: number, bottom: number, right: number, top: number]
interface Common { key: string; /** Counted from 1. */ page: number; rect: Rect; color: Color; comment: string }
export interface HighlightItem extends Common { kind: 'highlight'; /** For each line of text its corners: top left, top right, bottom left, bottom right. */ quads: number[] }
/** `marker` is a broad pen that text shines through. */
export interface InkItem extends Common { kind: 'ink'; strokes: number[][]; width: number; marker: boolean }
export interface TextItem extends Common { kind: 'text'; text: string; size: number; /** How far the page is turned. */ rotation: number }
export type Item = HighlightItem | InkItem | TextItem
type Subtype = string
/** Enough to find a mark again in another version of the file. */
export interface Gone { id: string; page: number; subtype: Subtype; rect: Rect; popup: string | null }
/** A mark that is in the file already, also from other programs. `item` is the same as one of ours, if Topaz can change it. */
export interface Existing extends Gone { comment: string; item: Item | null }

/** The changes to the file as it was opened. Never changed itself, so that every step can be taken back. */
export interface State { items: readonly Item[]; gone: readonly Existing[] }
export const NOTHING: State = { items: [], gone: [] }
/** What is not on the server yet. */
export interface Ops { add: Item[]; remove: Gone[] }

export const HIGHLIGHTS: Color[] = [[255, 229, 107], [168, 230, 161], [163, 211, 255], [255, 179, 209], [255, 194, 122]]
export const INKS: Color[] = [[25, 28, 28], [29, 90, 156], [192, 40, 40], [28, 130, 70], [214, 110, 10]]
export const WIDTHS = [1.2, 2.5, 5]
export const MARKER = 14
export const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('')

// ---- Shapes ----

export const round = (n: number) => Math.round(n * 100) / 100
export function around(points: readonly number[], edge = 0): Rect {
  const r: Rect = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i + 1 < points.length; i += 2) {
    const [x, y] = [points[i]!, points[i + 1]!]
    if (x < r[0]) r[0] = x
    if (y < r[1]) r[1] = y
    if (x > r[2]) r[2] = x
    if (y > r[3]) r[3] = y
  }
  return [round(r[0] - edge), round(r[1] - edge), round(r[2] + edge), round(r[3] + edge)]
}
/** Lines of text that lie close reach into each other. Where two colors overlap, the file would show a hole. */
export function apart<T extends { left: number; top: number; width: number; height: number }>(boxes: T[]): T[] {
  const out = boxes.map(b => ({ ...b }))
  for (let i = 0; i < out.length; i++) for (let j = 0; j < out.length; j++) {
    const [a, b] = [out[i]!, out[j]!]
    if (i === j || a.top > b.top || (a.top === b.top && i > j)) continue
    const over = a.top + a.height - b.top
    const beside = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left)
    if (over <= 0 || beside <= 0) continue
    if (over < Math.min(a.height, b.height) * 0.7) { a.height -= over / 2; b.top += over / 2; b.height -= over / 2 }
    // The same line twice.
    else if (a.left + a.width >= b.left + b.width) b.width = 0
    else if (a.left <= b.left) a.width = b.left - a.left
  }
  return out.filter(b => b.width > 0 && b.height > 0)
}

/** Leaves out points that change nothing. `points` is x, y, x, y and so on. */
export function simple(points: readonly number[], off = 0.25): number[] {
  const n = points.length / 2
  if (n < 3) return points.map(round)
  const keep = new Uint8Array(n)
  keep[0] = keep[n - 1] = 1
  const todo: [number, number][] = [[0, n - 1]]
  while (todo.length) {
    const [a, b] = todo.pop()!
    const [ax, ay, bx, by] = [points[2 * a]!, points[2 * a + 1]!, points[2 * b]!, points[2 * b + 1]!]
    const length = Math.hypot(bx - ax, by - ay)
    let far = off
    let at = -1
    for (let i = a + 1; i < b; i++) {
      const [x, y] = [points[2 * i]!, points[2 * i + 1]!]
      const d = length ? Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / length : Math.hypot(x - ax, y - ay)
      if (d > far) { far = d; at = i }
    }
    if (at >= 0) { keep[at] = 1; todo.push([a, at], [at, b]) }
  }
  const out: number[] = []
  for (let i = 0; i < n; i++) if (keep[i]) out.push(round(points[2 * i]!), round(points[2 * i + 1]!))
  return out
}
/** A smooth curve through the points, the way pdf.js wants it: four empty numbers, the start, then six numbers for each piece. */
export function curve(p: readonly number[]): number[] {
  const out = [NaN, NaN, NaN, NaN, p[0]!, p[1]!]
  const n = p.length / 2
  const at = (i: number, c: 0 | 1) => p[2 * Math.max(0, Math.min(n - 1, i)) + c]!
  for (let i = 0; i < n - 1; i++) for (const [a, by] of [[i, 1], [i + 1, -1]] as const) {
    out.push(round(at(a, 0) + (by * (at(a + 1, 0) - at(a - 1, 0))) / 6), round(at(a, 1) + (by * (at(a + 1, 1) - at(a - 1, 1))) / 6))
    if (by < 0) out.push(at(i + 1, 0), at(i + 1, 1))
  }
  return out
}
/** The same curve for the browser. */
export function pathOf(c: readonly number[]): string {
  let d = `M${c[4]} ${c[5]}`
  for (let i = 6; i < c.length; i += 6) d += `C${c.slice(i, i + 6).join(' ')}`
  // A dot is a line of no length with round ends.
  return c.length === 6 ? d + `L${c[4]} ${c[5]}` : d
}
/** The edge of a broad stroke, because the file needs an area for a marker. */
export function edgeOf(p: readonly number[], width: number): number[] {
  const half = width / 2
  const n = p.length / 2
  const [left, right]: [number[][], number[][]] = [[], []]
  for (let i = 0; i < n; i++) {
    const [a, b] = [Math.max(0, i - 1), Math.min(n - 1, i + 1)]
    let [dx, dy] = [p[2 * b]! - p[2 * a]!, p[2 * b + 1]! - p[2 * a + 1]!]
    const length = Math.hypot(dx, dy) || 1
    dx /= length
    dy /= length
    if (n === 1) dx = 1
    // Reaches a little over both ends, like a real one.
    const over = i === 0 ? -half / 2 : i === n - 1 ? half / 2 : 0
    const [x, y] = [p[2 * i]! + dx * over, p[2 * i + 1]! + dy * over]
    left.push([x - dy * half, y + dx * half])
    right.push([x + dy * half, y - dx * half])
  }
  if (n === 1) { const [x, y] = [p[0]!, p[1]!]; return [x - half, y - half, x + half, y - half, x + half, y + half, x - half, y + half].map(round) }
  return [...left, ...right.reverse()].flat().map(round)
}
const straight = (p: readonly number[]) => [NaN, NaN, NaN, NaN, p[0]!, p[1]!, ...Array.from({ length: p.length / 2 - 1 }, (_, i) => [NaN, NaN, NaN, NaN, p[2 * i + 2]!, p[2 * i + 3]!]).flat()]
export const inkRect = (strokes: readonly number[][], width: number) => around(strokes.flat(), width)
export const corners = (r: Rect) => [r[0], r[3], r[2], r[3], r[0], r[1], r[2], r[1]]

function toLine(x: number, y: number, s: readonly number[]): number {
  let near = Math.hypot(x - s[0]!, y - s[1]!)
  for (let i = 0; i + 3 < s.length; i += 2) {
    const [ax, ay, bx, by] = [s[i]!, s[i + 1]!, s[i + 2]!, s[i + 3]!]
    const long = (bx - ax) ** 2 + (by - ay) ** 2
    const t = long ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / long)) : 0
    near = Math.min(near, Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)))
  }
  return near
}
const inRect = (x: number, y: number, r: Rect, edge: number) => x >= r[0] - edge && x <= r[2] + edge && y >= r[1] - edge && y <= r[3] + edge
/** The stroke at this place, or -1. */
export const strokeAt = (i: InkItem, x: number, y: number, edge: number) => i.strokes.findLastIndex(s => toLine(x, y, s) <= i.width / 2 + edge)
export function touches(i: Item, x: number, y: number, edge: number): boolean {
  if (!inRect(x, y, i.rect, edge)) return false
  if (i.kind === 'ink') return strokeAt(i, x, y, edge) >= 0
  if (i.kind === 'text') return true
  for (let q = 0; q < i.quads.length; q += 8) if (inRect(x, y, around(i.quads.slice(q, q + 8)), edge / 2)) return true
  return false
}
export const isAt = (e: Existing, x: number, y: number, edge: number) => (e.item ? touches(e.item, x, y, edge) : inRect(x, y, e.rect, edge / 2))

// ---- To the file and back ----

/** As in pdf.js, which has no names for them outside of its own editor. */
const TYPE = { text: 3, highlight: 9, ink: 15 } as const
const SUBTYPE = { text: 'FreeText', highlight: 'Highlight', ink: 'Ink' } as const
/** What pdf.js writes into the file. */
export function forFile(i: Item): Record<string, unknown> {
  const popup = i.comment ? { popup: { contents: i.comment, rect: [i.rect[2], i.rect[3] - 80, i.rect[2] + 180, i.rect[3]] } } : {}
  const all = { pageIndex: i.page - 1, rect: [...i.rect], color: [...i.color], opacity: 1, rotation: 0, structTreeParentId: null, ...popup }
  if (i.kind === 'text') return { ...all, annotationType: TYPE.text, value: i.text, fontSize: i.size, rotation: i.rotation }
  if (i.kind === 'highlight') {
    const outlines: number[][] = []
    for (let q = 0; q < i.quads.length; q += 8) { const [a, b, c, d, e, f, g, h] = i.quads.slice(q, q + 8) as [number, number, number, number, number, number, number, number]; outlines.push([a, b, c, d, g, h, e, f]) }
    return { ...all, annotationType: TYPE.highlight, quadPoints: [...i.quads], outlines }
  }
  if (i.marker && i.strokes.length === 1) return { ...all, annotationType: TYPE.highlight, thickness: i.width, outlines: { outline: straight(edgeOf(i.strokes[0]!, i.width)), points: [[...i.strokes[0]!]] } }
  return { ...all, annotationType: TYPE.ink, thickness: i.width, ...(i.marker && { opacity: 0.4 }), paths: { lines: i.strokes.map(curve), points: i.strokes.map(s => [...s]) } }
}
export const forRemoval = (g: Gone): Record<string, unknown> => ({ pageIndex: g.page - 1, id: g.id, deleted: true, ...(g.popup && { popupRef: g.popup }) })

/** An annotation as pdf.js reads it. */
export interface Raw {
  id: string; subtype?: string; rect: number[]; color?: ArrayLike<number> | null; contentsObj?: { str?: string } | null; popupRef?: string | null
  quadPoints?: ArrayLike<number> | null; inkLists?: ArrayLike<number>[]; opacity?: number; borderStyle?: { width?: number }; it?: string
  textContent?: string[]; defaultAppearanceData?: { fontSize?: number; fontColor?: ArrayLike<number> | null }; rotation?: number; hidden?: boolean; inReplyTo?: string
}
const MARKS = new Set(['Highlight', 'Underline', 'StrikeOut', 'Squiggly', 'Ink', 'FreeText', 'Text', 'Stamp', 'Square', 'Circle', 'Line', 'Polygon', 'PolyLine', 'Caret'])
/** Colors come back from the file a little rounded. */
const colorOf = (c: ArrayLike<number> | null | undefined, otherwise: Color): Color => (c?.length === 3 ? [...HIGHLIGHTS, ...INKS].find(k => k.every((n, i) => Math.abs(n - c[i]!) <= 2)) ?? [c[0]!, c[1]!, c[2]!] : otherwise)
/** The marks among the annotations of a page. Links and fields of forms are something else. */
export function existingOf(list: readonly Raw[], page: number, rotation = 0): Existing[] {
  return list.flatMap(a => {
    // Without a number of its own it cannot be named, and so not removed.
    if (!a.subtype || !MARKS.has(a.subtype) || !/^\d+R\d*$/.test(a.id) || a.hidden) return []
    const rect = a.rect.map(round) as Rect
    const comment = a.subtype === 'FreeText' ? '' : (a.contentsObj?.str ?? '').replace(/\r\n?/g, '\n').trim()
    const common = { key: 'old ' + a.id, page, rect, comment }
    let item: Item | null = null
    if (a.subtype === 'Highlight' && a.quadPoints?.length) item = { ...common, kind: 'highlight', color: colorOf(a.color, HIGHLIGHTS[0]!), quads: Array.from(a.quadPoints, round) }
    else if (a.subtype === 'Ink' && a.inkLists?.some(s => s.length > 1)) item = { ...common, kind: 'ink', color: colorOf(a.color, INKS[0]!), width: a.it === 'InkHighlight' ? MARKER : a.borderStyle?.width || 1, marker: a.it === 'InkHighlight' || (a.opacity ?? 1) < 0.7, strokes: a.inkLists.filter(s => s.length > 1).map(s => Array.from(s, round)) }
    else if (a.subtype === 'FreeText' && a.contentsObj?.str) item = { ...common, kind: 'text', color: colorOf(a.defaultAppearanceData?.fontColor, INKS[0]!), text: a.contentsObj.str.replace(/\r\n?/g, '\n'), size: Math.round(a.defaultAppearanceData?.fontSize || 11), rotation: a.rotation ?? rotation }
    return [{ id: a.id, page, subtype: a.subtype, rect, popup: a.popupRef ?? null, comment, item }]
  })
}

// ---- Steps, and what is left of them in another version of the file ----

/** Another look, text or comment for a mark, whether it is new or was in the file already. */
export function changed(s: State, of: Item | Existing, change: Partial<Item>): { state: State; item: Item } {
  if ('kind' in of) { const item = { ...of, ...change } as Item; return { state: { ...s, items: s.items.map(i => (i === of ? item : i)) }, item } }
  const item = { ...of.item!, key: newKey(), ...change } as Item
  return { state: { items: [...s.items, item], gone: [...s.gone, of] }, item }
}
export const removed = (s: State, of: Item | Existing): State => ('kind' in of ? { ...s, items: s.items.filter(i => i !== of) } : { ...s, gone: [...s.gone, of] })
/** Rubs out one stroke of handwriting. */
export function withoutStroke(s: State, of: Item | Existing, n: number): State {
  const ink = ('kind' in of ? of : of.item) as InkItem
  if (ink.strokes.length < 2) return removed(s, of)
  const strokes = ink.strokes.filter((_, i) => i !== n)
  return changed(s, of, { strokes, rect: inkRect(strokes, ink.width) } as Partial<InkItem>).state
}
const asGone = (i: Item): Gone => ({ id: '', page: i.page, subtype: SUBTYPE[i.kind], rect: i.rect, popup: null })
export function opsOf(saved: State, now: State): Ops {
  return {
    add: [...now.items.filter(i => !saved.items.includes(i)), ...saved.gone.flatMap(g => (now.gone.includes(g) || !g.item ? [] : [{ ...g.item, key: newKey() }]))],
    remove: [...now.gone.filter(g => !saved.gone.includes(g)).map(({ id, page, subtype, rect, popup }) => ({ id, page, subtype, rect, popup })), ...saved.items.filter(i => !now.items.includes(i)).map(asGone)],
  }
}
const same = (a: Gone, b: Gone) => a.subtype === b.subtype && a.page === b.page && a.rect.every((n, i) => Math.abs(n - b.rect[i]!) < 1.5)
const alike = (a: Item, b: Item) => a.kind === b.kind && a.comment === b.comment && a.color.every((n, i) => Math.abs(n - b.color[i]!) < 4) && (a.kind !== 'text' || a.text === (b as TextItem).text)
/**
 * The same steps for another version of the file. What somebody else has removed as well is simply gone. What is there already
 * did arrive, only the answer got lost on the way.
 */
export function applied(ops: Ops, there: readonly Existing[], pages: number): State {
  const gone: Existing[] = []
  for (const r of ops.remove) {
    const found = there.filter(e => same(e, r) && !gone.includes(e))
    const one = found.find(e => e.id === r.id) ?? found[0]
    if (one) gone.push(one)
  }
  const missing = ops.add.filter(i => !there.some(e => e.item && !gone.includes(e) && same(e, asGone(i)) && alike(e.item, i)))
  return { items: missing.map(i => (i.page > pages ? { ...i, page: pages } : i)), gone }
}
