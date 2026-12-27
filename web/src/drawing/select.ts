import { round } from '../pdf/markup.ts'
import { distance, edges, type Stroke } from './drawing.ts'

export interface Area { x: number; y: number; w: number; h: number }

/** Whether a place is within the line somebody drew around something. The line closes by itself. */
function within(line: readonly number[], x: number, y: number): boolean {
  let inside = false
  for (let i = 0, j = line.length - 2; i < line.length; j = i, i += 2) {
    const [ax, ay, bx, by] = [line[i]!, line[i + 1]!, line[j]!, line[j + 1]!]
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside
  }
  return inside
}
/** What is mostly inside of the line. A tap takes the one stroke under it, the one on top if there are several. */
export function chosen(strokes: readonly Stroke[], line: readonly number[], near: number): Stroke[] {
  const [x, y] = [line[0]!, line[1]!]
  let reach = 0
  for (let i = 0; i < line.length; i += 2) reach = Math.max(reach, Math.hypot(line[i]! - x, line[i + 1]! - y))
  if (reach < near) { const one = strokes.findLast(s => distance(s, x, y) <= near + s.width / 2); return one ? [one] : [] }
  return strokes.filter(s => {
    let [all, inside] = [0, 0]
    // Long straight lines have few points, so the places between them count too.
    for (let i = 0; i < s.points.length; i += 2) {
      const [ax, ay] = [s.points[i]!, s.points[i + 1]!]
      const [bx, by] = [s.points[i + 2] ?? ax, s.points[i + 3] ?? ay]
      const parts = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 12))
      for (let k = 0; k < parts; k++) { all++; if (within(line, ax + ((bx - ax) * k) / parts, ay + ((by - ay) * k) / parts)) inside++ }
    }
    return inside / all > 0.6
  })
}
/** The space they take up, with the width of the lines. */
export function areaOf(strokes: readonly Stroke[]): Area {
  let [x, y, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const s of strokes) { const [a, b, c, d] = edges(s); x = Math.min(x, a); y = Math.min(y, b); x2 = Math.max(x2, c); y2 = Math.max(y2, d) }
  return { x, y, w: x2 - x, h: y2 - y }
}

/** `by` is how many times as large, seen from the upper left corner. */
export interface Change { dx: number; dy: number; by: number }
const limit = (n: number, min: number, max: number) => Math.max(min, Math.min(Math.max(min, max), n))
/** Nothing leaves the paper. At the bottom it grows. */
export const moveBy = (a: Area, dx: number, dy: number, width: number): Change => ({ dx: limit(dx, -a.x, width - a.x - a.w), dy: Math.max(dy, -a.y), by: 1 })
export const sizeTo = (a: Area, x: number, y: number, width: number): Change => ({ dx: 0, dy: 0, by: limit(Math.max((x - a.x) / a.w, (y - a.y) / a.h), 0.2, Math.min(10, (width - a.x) / a.w)) })
export const transformOf = (a: Area, c: Change) => (c.by === 1 ? `translate(${c.dx} ${c.dy})` : `translate(${a.x} ${a.y}) scale(${c.by}) translate(${-a.x} ${-a.y})`)
/** The lines keep their width, as if they had been written in that size. */
export function changed(strokes: readonly Stroke[], picked: ReadonlySet<Stroke>, a: Area, { dx, dy, by }: Change): [all: Stroke[], picked: Stroke[]] {
  const now: Stroke[] = []
  const all = strokes.map(s => {
    if (!picked.has(s)) return s
    const next = { ...s, points: s.points.map((n, i) => (i % 2 ? round(a.y + (n - a.y) * by + dy) : round(a.x + (n - a.x) * by + dx))) }
    now.push(next)
    return next
  })
  return [all, now]
}
