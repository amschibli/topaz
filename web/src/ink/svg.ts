import { heightOf, partsOf, type Drawing, type Stroke } from '../drawing/drawing.ts'
import { INKS } from '../pdf/markup.ts'

/** On both sides of the text there is this much room to write. */
export const PAD = 16
const NS = 'http://www.w3.org/2000/svg'
const BLACK = '#' + INKS[0]!.map(n => n.toString(16).padStart(2, '0')).join('')
/** Black ink has the color of the text, or it could not be seen on a dark page. */
export const colorOf = (color: string) => (color === BLACK ? 'var(--text)' : color)

const made = (name: string, look: Record<string, string>) => { const e = document.createElementNS(NS, name); for (const [k, v] of Object.entries(look)) e.setAttribute(k, v); return e }
export function strokeOf(s: Stroke): SVGElement {
  const g = made('g', { stroke: colorOf(s.color) })
  // One group for each, so that places where the parts overlap do not get darker.
  g.append(...partsOf(s).map(p => made('path', { d: p.d, 'stroke-width': String(p.width) })))
  return g
}

export type InkSvg = SVGSVGElement & { lines?: Map<Stroke, SVGElement> }
export function emptySvg(): InkSvg {
  const svg = made('svg', { class: 'ink-svg', 'aria-hidden': 'true' }) as InkSvg
  svg.append(made('g', { class: 'ink-marker' }), made('g', {}))
  return svg
}
/** Shows the drawing. Strokes that are there already are kept, because there can be thousands. */
export function drawInto(svg: InkSvg, d: Drawing, scale: number): void {
  const old = svg.lines ?? new Map<Stroke, SVGElement>()
  const next = new Map<Stroke, SVGElement>()
  const [marker, pen] = svg.children as unknown as [SVGElement, SVGElement]
  for (const s of d.strokes) {
    let el = old.get(s)
    if (!el) { el = strokeOf(s); (s.marker ? marker : pen).append(el) }
    next.set(s, el)
  }
  for (const [s, el] of old) if (!next.has(s)) el.remove()
  svg.lines = next
  const h = heightOf(d)
  svg.setAttribute('viewBox', `0 0 ${d.width} ${h}`)
  svg.style.width = d.width * scale + 'px'
  svg.style.height = h * scale + 'px'
}

/**
 * How large it is shown. The text keeps the width it had when somebody wrote on it, or the writing would be beside its words.
 * If there is less room now, both get smaller.
 */
export function fitTo(d: Drawing, column: number, size: number): { scale: number; width: number; zoom: number } {
  const [wide, was] = [Math.max(1, d.width - 2 * PAD), d.page?.size ?? size]
  const scale = Math.min(size / was, column / wide)
  return { scale, width: (wide * size) / was, zoom: (scale * was) / size }
}
/** Lines of text keep the breaks they had. */
export function holdText(el: { style: CSSStyleDeclaration }, d: Drawing, column: number, size: number, less = 0) {
  const { width, zoom } = fitTo(d, column, size)
  el.style.width = width - less + 'px'
  el.style.setProperty('zoom', String(zoom))
}
