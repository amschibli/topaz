import { around, curve, pathOf } from '../pdf/markup.ts'

/** Handwriting in a note. It is an ordinary SVG picture, so every program can show it. */
export interface Stroke { /** x and y of each point, one after the other. */ points: number[]; color: string; width: number; marker: boolean }
export const PAPERS = ['blank', 'lines', 'squares'] as const
export type Paper = typeof PAPERS[number]
export interface Drawing { width: number; paper: Paper; strokes: readonly Stroke[] }
/** Between two lines or squares of the paper. */
export const GAP = { lines: 32, squares: 25 }

const lowest = (strokes: readonly Stroke[]) => strokes.reduce((y, s) => Math.max(y, around(s.points)[3] + s.width / 2), 0)
/** The paper ends a little below the last line. */
export const heightOf = (d: Drawing) => Math.max(160, Math.ceil(lowest(d.strokes) + 24))
export const shapeOf = (s: Stroke) => pathOf(curve(s.points))
/** What a marker has drawn is below the ink, so that the text stays easy to read. */
export const inOrder = (strokes: readonly Stroke[]) => [...strokes.filter(s => s.marker), ...strokes.filter(s => !s.marker)]
export const paperPath = (p: Exclude<Paper, 'blank'>) => (p === 'lines' ? `M0 ${GAP.lines - .5}H${GAP.lines}` : `M${GAP.squares - .5} 0V${GAP.squares - .5}H0`)
export const PAPER_INK = '#cfdae6'

export function svgOf(d: Drawing): string {
  const h = heightOf(d)
  const gap = d.paper === 'blank' ? 0 : GAP[d.paper]
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" data-topaz-drawing="1" data-paper="${d.paper}" width="${d.width}" height="${h}" viewBox="0 0 ${d.width} ${h}">`,
    '<rect width="100%" height="100%" fill="#fff"/>',
    ...(d.paper === 'blank' ? [] : [`<pattern id="paper" width="${gap}" height="${gap}" patternUnits="userSpaceOnUse"><path d="${paperPath(d.paper)}" fill="none" stroke="${PAPER_INK}"/></pattern><rect width="100%" height="100%" fill="url(#paper)"/>`]),
    '<g fill="none" stroke-linecap="round" stroke-linejoin="round">',
    ...inOrder(d.strokes).map(s => `<path${s.marker ? ' data-marker="1"' : ''} stroke="${s.color}" stroke-width="${s.width}" d="${shapeOf(s)}"/>`),
    '</g>', '</svg>', '',
  ].join('\n')
}

/** Null for any other picture, and if another program has changed something that would be lost here. */
export function readDrawing(svg: string): Drawing | null {
  const head = /^<svg xmlns="[^"]+" data-topaz-drawing="1" data-paper="(\w+)" width="(\d+)"/.exec(svg)
  if (!head || !(PAPERS as readonly string[]).includes(head[1]!)) return null
  const strokes = [...svg.matchAll(/^<path( data-marker="1")? stroke="(#[0-9a-f]{6})" stroke-width="([\d.]+)" d="M([^"]+)"\/>$/gm)].map(([, marker, color, width, d]): Stroke => {
    // The last two numbers of each part are a point that was drawn. The others only make the curve.
    const points = d!.split('L')[0]!.split('C').flatMap(part => part.split(' ').map(Number).slice(-2))
    return { points, color: color!, width: Number(width), marker: !!marker }
  })
  const drawing: Drawing = { width: Number(head[2]), paper: head[1] as Paper, strokes }
  if (!strokes.every(s => s.points.length >= 2 && s.points.every(Number.isFinite))) return null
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
