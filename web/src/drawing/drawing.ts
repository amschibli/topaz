import { around, curve, pathOf, round } from '../pdf/markup.ts'

/** Handwriting in a note. It is an ordinary SVG picture, so every program can show it. */
export interface Stroke {
  /** x and y of each point, one after the other. */
  points: number[]
  color: string
  width: number
  marker: boolean
  /** From the pressure of a pen: how many times as wide it is at each point. */
  force?: number[]
  /** With corners, for shapes. */
  straight?: true
}
export const PAPERS = ['blank', 'lines', 'squares'] as const
export type Paper = typeof PAPERS[number]
/** For writing on the page of a note: where the line of text begins that it belongs to, and how large the text was. */
export interface OnPage {
  size: number
  top: number
  /** It is about the text of that line. Otherwise it has a place of its own, and what follows in the note makes room. */
  over: boolean
}
export interface Drawing { width: number; paper: Paper; strokes: readonly Stroke[]; page?: OnPage }
/** Between two lines or squares of the paper. */
export const GAP = { lines: 32, squares: 25 }

/** Left, top, right and bottom, with the width of the line. */
export function edges(s: Stroke): [number, number, number, number] {
  const [a, b, c, d] = around(s.points)
  const half = (s.width * Math.max(1, ...(s.force ?? []))) / 2
  return [a - half, b - half, c + half, d + half]
}
const lowest = (strokes: readonly Stroke[]) => strokes.reduce((y, s) => Math.max(y, edges(s)[3]), 0)
/** The paper ends a little below the last line. */
export const heightOf = (d: Drawing) => (d.page ? Math.max(24, Math.ceil(lowest(d.strokes) + 8)) : Math.max(160, Math.ceil(lowest(d.strokes) + 24)))
const cornered = (p: readonly number[]) => { let d = `M${p[0]} ${p[1]}`; for (let i = 2; i < p.length; i += 2) d += `L${p[i]} ${p[i + 1]}`; return d }
/** An SVG line has the same width everywhere. So one with pressure is made of several, which are joined by their round ends. */
export function partsOf(s: Stroke): { width: number; d: string }[] {
  if (s.straight) return [{ width: s.width, d: cornered(s.points) }]
  const c = curve(s.points)
  if (!s.force) return [{ width: s.width, d: pathOf(c) }]
  const wide = (f: number) => Math.round(s.width * f * 5) / 5 || 0.2
  if (c.length === 6) return [{ width: wide(s.force[0]!), d: pathOf(c) }]
  const out: { width: number; d: string }[] = []
  for (let i = 6; i < c.length; i += 6) {
    const width = wide((s.force[i / 6 - 1]! + s.force[i / 6]!) / 2)
    if (out.at(-1)?.width !== width) out.push({ width, d: `M${c[i - 2]} ${c[i - 1]}` })
    out.at(-1)!.d += `C${c.slice(i, i + 6).join(' ')}`
  }
  return out
}
/** How wide a pen draws that is pressed this hard, from 0 to 1. Normal writing is about a half. */
export const forceOf = (pressure: number) => 0.4 + 1.2 * Math.max(0, Math.min(1, pressure || 0.5))
/** Leaves out points where neither the line nor its width would look different. Without a difference in width it is a line like any other. */
export function simplePen(points: readonly number[], force: readonly number[], width: number, off = 0.35): Pick<Stroke, 'points' | 'force'> {
  const n = force.length
  const keep = new Set([0, n - 1])
  for (const todo: [number, number][] = [[0, n - 1]]; todo.length;) {
    const [a, b] = todo.pop()!
    const [ax, ay, w, h] = [points[2 * a]!, points[2 * a + 1]!, points[2 * b]! - points[2 * a]!, points[2 * b + 1]! - points[2 * a + 1]!]
    const length = Math.hypot(w, h)
    let [far, at] = [off, -1]
    for (let i = a + 1; i < b; i++) {
      const [x, y] = [points[2 * i]! - ax, points[2 * i + 1]! - ay]
      const line = length ? Math.abs(w * y - x * h) / length : Math.hypot(x, y)
      const d = Math.max(line, Math.abs(force[i]! - force[a]! - ((force[b]! - force[a]!) * (i - a)) / (b - a)) * width)
      if (d > far) { far = d; at = i }
    }
    if (at >= 0) { keep.add(at); todo.push([a, at], [at, b]) }
  }
  const kept = [...keep].sort((a, b) => a - b)
  const now = { points: kept.flatMap(i => [round(points[2 * i]!), round(points[2 * i + 1]!)]) }
  return force.every(f => Math.abs(f - 1) < 0.05) ? now : { ...now, force: kept.map(i => Math.round(force[i]! * 100) / 100) }
}
const lineOf = (s: Stroke) => {
  const parts = partsOf(s)
  if (s.force) return `<g data-width="${s.width}" data-force="${s.force.join(' ')}" stroke="${s.color}">${parts.map(p => `<path stroke-width="${p.width}" d="${p.d}"/>`).join('')}</g>`
  return `<path${s.marker ? ' data-marker="1"' : ''}${s.straight ? ' data-straight="1"' : ''} stroke="${s.color}" stroke-width="${s.width}" d="${parts[0]!.d}"/>`
}
/** What a marker has drawn is below the ink, so that the text stays easy to read. */
export const inOrder = (strokes: readonly Stroke[]) => [...strokes.filter(s => s.marker), ...strokes.filter(s => !s.marker)]
export const paperPath = (p: Exclude<Paper, 'blank'>) => (p === 'lines' ? `M0 ${GAP.lines - .5}H${GAP.lines}` : `M${GAP.squares - .5} 0V${GAP.squares - .5}H0`)
export const PAPER_INK = '#cfdae6'

export function svgOf(d: Drawing): string {
  const h = heightOf(d)
  const gap = d.paper === 'blank' ? 0 : GAP[d.paper]
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" data-topaz-drawing="1" data-paper="${d.paper}"${d.page ? ` data-page="${d.page.size} ${d.page.top} ${d.page.over ? 1 : 0}"` : ''} width="${d.width}" height="${h}" viewBox="0 0 ${d.width} ${h}">`,
    '<rect width="100%" height="100%" fill="#fff"/>',
    ...(d.paper === 'blank' ? [] : [`<pattern id="paper" width="${gap}" height="${gap}" patternUnits="userSpaceOnUse"><path d="${paperPath(d.paper)}" fill="none" stroke="${PAPER_INK}"/></pattern><rect width="100%" height="100%" fill="url(#paper)"/>`]),
    '<g fill="none" stroke-linecap="round" stroke-linejoin="round">',
    ...inOrder(d.strokes).map(lineOf),
    '</g>', '</svg>', '',
  ].join('\n')
}

/**
 * Where to cut a long page, so that each part can be read by an AI: from top to bottom, in places with as little ink as possible.
 * Parts without ink are left out.
 */
export function sheetsOf(d: Drawing, tall = Math.round(d.width * 1.2)): [top: number, bottom: number][] {
  const all = d.strokes.map(edges)
  const end = heightOf(d)
  const out: [number, number][] = []
  for (let top = 0; top < end;) {
    let cut = end
    if (end - top > tall) {
      let least = Infinity
      for (let y = top + tall; y >= top + tall / 2; y -= 4) {
        const n = all.filter(e => e[1] < y && e[3] > y).length
        if (n < least) { least = n; cut = y }
        if (!n) break
      }
    }
    if (all.some(e => e[1] < cut && e[3] > top)) out.push([top, cut])
    top = cut
  }
  return out
}

/** Null for any other picture, and if another program has changed something that would be lost here. */
export function readDrawing(svg: string): Drawing | null {
  const head = /^<svg xmlns="[^"]+" data-topaz-drawing="1" data-paper="(\w+)"(?: data-page="([\d.]+) (\d+) ([01])")? width="(\d+)"/.exec(svg)
  if (!head || !(PAPERS as readonly string[]).includes(head[1]!)) return null
  // The last two numbers of each part are a point that was drawn. The others only make the curve.
  const drawn = (d: string) => d.split('L')[0]!.split('C').map(part => part.split(' ').map(Number).slice(-2))
  const strokes = [...svg.matchAll(/^<(?:path( data-marker="1")?( data-straight="1")? stroke="(#[0-9a-f]{6})" stroke-width="([\d.]+)" d="M([^"]+)"\/|g data-width="([\d.]+)" data-force="([\d. ]+)" stroke="(#[0-9a-f]{6})">(.+)<\/g)>$/gm)].map(([, marker, straight, color, width, d, wide, force, ink, parts]): Stroke => {
    // Each part begins where the last one ended.
    if (force) return { points: [...parts!.matchAll(/d="M([^"]+)"/g)].flatMap((m, i) => drawn(m[1]!).slice(i ? 1 : 0)).flat(), force: force.split(' ').map(Number), color: ink!, width: Number(wide), marker: false }
    const s = { color: color!, width: Number(width), marker: !!marker }
    return straight ? { ...s, points: d!.split('L').flatMap(p => p.split(' ').map(Number)), straight: true } : { ...s, points: drawn(d!).flat() }
  })
  const drawing: Drawing = { width: Number(head[5]), paper: head[1] as Paper, strokes, ...(head[2] && { page: { size: Number(head[2]), top: Number(head[3]), over: head[4] === '1' } }) }
  if (!strokes.every(s => s.points.length >= 2 && s.points.every(Number.isFinite) && (!s.force || (s.force.length * 2 === s.points.length && s.force.every(Number.isFinite))))) return null
  return svgOf(drawing) === svg ? drawing : null
}

/** How far a place is from a stroke. */
export function distance(s: Stroke, x: number, y: number): number {
  const p = s.points
  let least = Math.hypot(x - p[0]!, y - p[1]!)
  for (let i = 2; i + 1 < p.length; i += 2) {
    const [ax, ay, bx, by] = [p[i - 2]!, p[i - 1]!, p[i]!, p[i + 1]!]
    const length = (bx - ax) ** 2 + (by - ay) ** 2
    const at = length ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / length)) : 0
    least = Math.min(least, Math.hypot(x - ax - at * (bx - ax), y - ay - at * (by - ay)))
  }
  return least
}
/** Without all strokes that the eraser touches. The same list if there are none. */
export function erased(strokes: readonly Stroke[], x: number, y: number, near: number): readonly Stroke[] {
  const left = strokes.filter(s => distance(s, x, y) > near + s.width / 2)
  return left.length === strokes.length ? strokes : left
}

/** The note without the lines and places that show this picture. Null if there is none. */
export function withoutPicture(text: string, is: (target: string) => boolean): string | null {
  // No file can have such a name, so it cannot be mixed up with another link.
  const marked = withPicture(text, is, '\0')
  if (marked === null) return null
  return marked.replace(/^[ \t]*(?:!\[\[\0[^\]\n]*\]\][ \t]*)+(?:\r?\n|$)/gm, '').replace(/!\[\[\0[^\]\n]*\]\]/g, '')
}

/** Every `![[…]]` and `![](…)` that shows `is` shows the file with the link `to` instead. Null if there is none. */
export function withPicture(text: string, is: (target: string) => boolean, to: string): string | null {
  let found = false
  const next = text
    .replace(/!\[\[([^\]|#\n]+)([^\]\n]*)\]\]/g, (all, target: string, rest: string) => { if (!is(target.trim())) return all; found = true; return `![[${to}${rest}]]` })
    .replace(/!\[([^\]\n]*)\]\(<?([^)>\n]+)>?\)/g, (all, _alt: string, target: string) => {
      let path = target.trim()
      try { path = decodeURI(path) } catch { /* it is meant like that */ }
      if (!is(path)) return all
      found = true
      return `![[${to}]]`
    })
  return found ? next : null
}
