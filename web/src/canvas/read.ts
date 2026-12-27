/** Reads the canvas files of Obsidian, see https://jsoncanvas.org. */
import { t } from '../i18n.ts'

type Side = 'top' | 'right' | 'bottom' | 'left'
interface Box { id: string; x: number; y: number; width: number; height: number; /** For CSS, or nothing. */ color: string }
export type CanvasNode = Box & ({ type: 'text'; text: string } | { type: 'file'; file: string; part: string } | { type: 'link'; url: string } | { type: 'group'; label: string })
/** `line` is the path of an SVG, `arrows` the triangles at its ends. */
export interface CanvasEdge { id: string; line: string; arrows: string[]; color: string; label: string; x: number; y: number }
/** Moved so that everything begins at 0. Groups come first, because they lie below. */
export interface Canvas { nodes: CanvasNode[]; edges: CanvasEdge[]; width: number; height: number }

/** Around everything, also for lines that go out to the side. */
const MARGIN = 80
const MAX = 3000
const COLORS: Record<string, string> = { 1: '#e93147', 2: '#ec7500', 3: '#e0ac00', 4: '#08b94e', 5: '#00bfbc', 6: '#7852ee' }
const colorOf = (v: unknown) => (typeof v === 'string' ? COLORS[v] ?? (/^#[0-9a-f]{6}$/i.test(v) ? v : '') : '')
const text = (v: unknown) => (typeof v === 'string' ? v : '')
const number = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e6 ? v : null)

const OUT: Record<Side, [number, number]> = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] }
const at = (b: Box, side: Side): [number, number] => [b.x + b.width * (OUT[side][0] + 1) / 2, b.y + b.height * (OUT[side][1] + 1) / 2]
/** The side of a box that looks towards another one. */
function sideTo(a: Box, b: Box): Side {
  const [dx, dy] = [b.x + b.width / 2 - a.x - a.width / 2, b.y + b.height / 2 - a.y - a.height / 2]
  return Math.abs(dx) * a.height > Math.abs(dy) * a.width ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'bottom' : 'top'
}
const sideOf = (v: unknown, a: Box, b: Box): Side => (typeof v === 'string' && Object.hasOwn(OUT, v) ? v as Side : sideTo(a, b))
const round = (n: number) => Math.round(n * 10) / 10
function arrow([x, y]: [number, number], side: Side): string {
  const [ox, oy] = OUT[side]
  const corner = (k: number) => `${round(x + ox * 11 + oy * 6 * k)},${round(y + oy * 11 + ox * 6 * k)}`
  return `${round(x)},${round(y)} ${corner(1)} ${corner(-1)}`
}

export function readCanvas(source: string): Canvas {
  let raw: { nodes?: unknown; edges?: unknown }
  try { raw = JSON.parse(source.trim() || '{}') } catch { throw new Error(t`This canvas is damaged and cannot be read.`) }
  const list = (v: unknown) => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') as Record<string, unknown>[] : [])
  if (!raw || typeof raw !== 'object') throw new Error(t`This canvas is damaged and cannot be read.`)
  if (list(raw.nodes).length > MAX || list(raw.edges).length > MAX) throw new Error(t`This canvas is too large to show.`)
  const nodes = list(raw.nodes).flatMap((n): CanvasNode[] => {
    const [x, y, width, height] = [number(n.x), number(n.y), number(n.width), number(n.height)]
    if (x === null || y === null || width === null || height === null || width <= 0 || height <= 0) return []
    const box = { id: text(n.id), x, y, width, height, color: colorOf(n.color) }
    switch (n.type) {
      case 'text': return [{ ...box, type: 'text', text: text(n.text) }]
      case 'file': return [{ ...box, type: 'file', file: text(n.file), part: text(n.subpath).replace(/^#/, '') }]
      case 'link': return [{ ...box, type: 'link', url: text(n.url) }]
      case 'group': return [{ ...box, type: 'group', label: text(n.label) }]
      default: return []
    }
  })
  const [left, top] = [Math.min(...nodes.map(n => n.x), Infinity) - MARGIN, Math.min(...nodes.map(n => n.y), Infinity) - MARGIN]
  for (const n of nodes) { n.x -= left; n.y -= top }
  const byId = new Map(nodes.map(n => [n.id, n]))
  const edges = list(raw.edges).flatMap((e): CanvasEdge[] => {
    const [a, b] = [byId.get(text(e.fromNode)), byId.get(text(e.toNode))]
    if (!a || !b) return []
    const [from, to] = [sideOf(e.fromSide, a, b), sideOf(e.toSide, b, a)]
    const [p, q] = [at(a, from), at(b, to)]
    const reach = Math.min(200, Math.max(30, Math.hypot(q[0] - p[0], q[1] - p[1]) / 2))
    const [c, d] = [[p[0] + OUT[from][0] * reach, p[1] + OUT[from][1] * reach], [q[0] + OUT[to][0] * reach, q[1] + OUT[to][1] * reach]] as const
    // The middle of the curve.
    const mid = (i: 0 | 1) => round((p[i] + 3 * c[i] + 3 * d[i] + q[i]) / 8)
    return [{
      id: text(e.id), line: `M${p.map(round)} C${c.map(round)} ${d.map(round)} ${q.map(round)}`, color: colorOf(e.color), label: text(e.label), x: mid(0), y: mid(1),
      arrows: [...(e.fromEnd === 'arrow' ? [arrow(p, from)] : []), ...(e.toEnd === 'none' ? [] : [arrow(q, to)])],
    }]
  })
  nodes.sort((a, b) => Number(b.type === 'group') - Number(a.type === 'group'))
  return { nodes, edges, width: Math.max(0, ...nodes.map(n => n.x + n.width)) + MARGIN, height: Math.max(0, ...nodes.map(n => n.y + n.height)) + MARGIN }
}
