import { round } from '../pdf/markup.ts'

export const SHAPES = ['line', 'arrow', 'box', 'round'] as const
export type Shape = typeof SHAPES[number]

/** The points of a shape that was pulled from one place to another. `even` makes a square, a circle, or a line at a clean angle. */
export function shapePoints(shape: Shape, x: number, y: number, toX: number, toY: number, even = false): number[] {
  let [w, h] = [toX - x, toY - y]
  if (even && (shape === 'line' || shape === 'arrow')) {
    const step = Math.PI / 12
    const angle = Math.round(Math.atan2(h, w) / step) * step
    const length = Math.hypot(w, h)
    ;[w, h] = [Math.cos(angle) * length, Math.sin(angle) * length]
  } else if (even) {
    const side = Math.max(Math.abs(w), Math.abs(h))
    ;[w, h] = [Math.sign(w || 1) * side, Math.sign(h || 1) * side]
  }
  const [x2, y2] = [x + w, y + h]
  let out: number[]
  if (shape === 'line') out = [x, y, x2, y2]
  else if (shape === 'arrow') {
    const length = Math.hypot(w, h)
    const [tip, angle] = [Math.min(22, length / 2), Math.atan2(h, w)]
    const wing = (by: number) => [x2 - tip * Math.cos(angle + by), y2 - tip * Math.sin(angle + by)]
    out = [x, y, x2, y2, ...wing(.5), x2, y2, ...wing(-.5)]
  } else if (shape === 'box') out = [x, y, x2, y, x2, y2, x, y2, x, y]
  // It goes on a little past its start, so that no corner shows where it closes.
  else out = Array.from({ length: 27 }, (_, i) => [x + w / 2 + (w / 2) * Math.cos((i / 24) * 2 * Math.PI), y + h / 2 + (h / 2) * Math.sin((i / 24) * 2 * Math.PI)]).flat()
  return out.map(round)
}
/** Only the round one is a curve. */
export const isStraight = (shape: Shape) => shape !== 'round'
