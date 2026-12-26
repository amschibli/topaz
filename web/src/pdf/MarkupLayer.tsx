import { MessageSquareText } from 'lucide-react'
import type { PageViewport } from 'pdfjs-dist'
import { memo, useEffect, useRef, useState, useSyncExternalStore, type PointerEvent, type RefObject } from 'react'
import { t } from '../i18n.ts'
import type { Marking } from './marking.ts'
import { around, corners, curve, edgeOf, inkRect, isAt, MARKER, newKey, pathOf, removed, simple, strokeAt, touches, withoutStroke, type Color, type Existing, type InkItem, type Item, type State, type TextItem } from './markup.ts'
import { EXTRAS } from './open.ts'
import type { Selection } from './place.ts'
import { quadsOf, textAt } from './spots.ts'

export type Tool = 'highlight' | 'pen' | 'text' | 'erase'
export interface Tools { tool: Tool | null; highlight: Color; ink: Color; /** In points. */ width: number; size: number; /** A finger draws. Otherwise it scrolls, and only a pen or the mouse draws. */ finger: boolean }
export type Chosen = Item | Existing
export const css = (c: Color) => `rgb(${c.join(' ')})`
/** The lines of a text in the file are this far apart. */
const LINE = 1.35
const FONT = '"Topaz PDF", Helvetica, Arial, sans-serif'
let font: Promise<unknown> | null = null
/** The letters that pdf.js uses for Helvetica, so a text looks the same before and after it is saved. */
const loadFont = () => (font ??= new FontFace('Topaz PDF', `url(${EXTRAS}standard_fonts/LiberationSans-Regular.ttf)`).load().then(f => document.fonts.add(f), () => { font = null }))

export interface LayerProps {
  marking: Marking
  tools: Tools
  chosen: Chosen | null
  /** A text that is to be changed. */
  editing: Chosen | null
  scroller: RefObject<HTMLElement | null>
  onChoose: (mark: Chosen | null) => void
  onEdit: (mark: Chosen | null) => void
  /** A pen is used, so fingers can go back to scrolling. */
  onPen: () => void
}
interface Props extends LayerProps { number: number; view: PageViewport; /** The text on the page. */ pieces: RefObject<HTMLElement[]> }
interface Doing { id: number; points: number[]; before: State; moved: boolean; mode: 'draw' | 'marker' | 'select' | 'erase' | 'text' | 'move'; of: Chosen | null; start: [number, number] | null; picked: Selection | null }

/** What was marked on a page, and the place to draw on. */
export const MarkupLayer = memo(function MarkupLayer({ marking, number, view, pieces, tools, chosen, editing, scroller, onChoose, onEdit, onPen }: Props) {
  useSyncExternalStore(marking.subscribe, () => marking.version)
  const box = useRef<HTMLDivElement>(null)
  const line = useRef<SVGPathElement>(null)
  const area = useRef<SVGPathElement>(null)
  const [there, setThere] = useState<readonly Existing[]>([])
  useEffect(() => { let gone = false; void marking.marksOn(number).then(list => { if (!gone) setThere(list) }, () => {}); return () => { gone = true } }, [marking, number])
  const { state } = marking
  const items = state.items.filter(i => i.page === number)
  const old = there.filter(e => !state.gone.includes(e))
  /** A text that is new. */
  const [fresh, setFresh] = useState<TextItem | null>(null)
  const { tool } = tools
  const letters = tool === 'text' || items.some(i => i.kind === 'text')
  useEffect(() => { if (letters) void loadFont() }, [letters])
  const swipes = tool !== null && tool !== 'text'

  const placeOf = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect()
    return view.convertToPdfPoint(((e.clientX - r.left) / r.width) * view.width, ((e.clientY - r.top) / r.height) * view.height) as [number, number]
  }
  /** How many points a finger or the mouse may miss by. */
  const edge = (e: { pointerType?: string }) => ((e.pointerType === 'touch' ? 12 : 4) * view.width) / (box.current?.getBoundingClientRect().width || view.width)
  const find = (x: number, y: number, near: number): Chosen | null => marking.state.items.findLast(i => i.page === number && touches(i, x, y, near)) ?? there.findLast(e => !marking.state.gone.includes(e) && isAt(e, x, y, near)) ?? null

  // ---- Drawing ----
  /** What the finger, the pen or the mouse is doing right now. */
  const now = useRef<Doing | null>(null)
  const fingers = useRef(new Map<number, [number, number]>())
  const last = useRef<{ item: InkItem; at: number } | null>(null)
  const show = (d: Doing | null) => {
    line.current?.setAttribute('d', d?.mode === 'draw' ? pathOf(curve(d.points)) : '')
    area.current?.setAttribute('d', d?.mode === 'marker' ? polygon(edgeOf(d.points, MARKER)) : d?.picked ? areas(quadsOf(pieces.current, d.picked, box.current!.getBoundingClientRect(), view)) : '')
  }
  const stop = () => { const d = now.current; now.current = null; show(null); return d }
  const rub = (e: { clientX: number; clientY: number; pointerType?: string }) => {
    const [x, y] = placeOf(e)
    const near = edge(e)
    const of = find(x, y, near)
    if (!of) return
    const ink = 'kind' in of ? of : of.item
    marking.show(ink?.kind === 'ink' ? withoutStroke(marking.state, of, strokeAt(ink, x, y, near)) : removed(marking.state, of))
  }
  const down = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (e.pointerType === 'pen') onPen()
    if (e.pointerType === 'touch') {
      fingers.current.set(e.pointerId, [e.clientX, e.clientY])
      // Two fingers scroll and zoom, so what one of them has begun was not meant.
      if (fingers.current.size > 1) { const d = stop(); if (d) marking.show(d.before); return }
      if (!tools.finger && swipes) return
    }
    if (now.current) return
    const [x, y] = placeOf(e)
    const d: Doing = { id: e.pointerId, points: [x, y], before: marking.state, moved: false, mode: 'text', of: null, start: null, picked: null }
    if (tool === 'pen') d.mode = 'draw'
    else if (tool === 'erase' || (e.pointerType === 'pen' && e.buttons & 32)) d.mode = 'erase'
    else if (tool === 'highlight') { d.start = textAt(pieces.current, e.clientX, e.clientY, false); d.mode = d.start ? 'select' : 'marker' }
    else { const of = find(x, y, edge(e)); if (of && ('kind' in of ? of : of.item)?.kind === 'text') { d.of = of; d.mode = 'move' } }
    now.current = d
    e.currentTarget.setPointerCapture(e.pointerId)
    if (d.mode === 'erase') rub(e); else if (d.mode === 'draw') show(d)
  }
  const move = (e: PointerEvent) => {
    const finger = fingers.current.get(e.pointerId)
    if (finger) {
      if (fingers.current.size === 2) scroller.current?.scrollBy((finger[0] - e.clientX) / 2, (finger[1] - e.clientY) / 2)
      fingers.current.set(e.pointerId, [e.clientX, e.clientY])
    }
    const d = now.current
    if (d?.id !== e.pointerId) return
    const all = e.nativeEvent.getCoalescedEvents?.() ?? []
    for (const p of all.length ? all : [e.nativeEvent]) {
      const [x, y] = placeOf(p)
      if (Math.hypot(x - d.points.at(-2)!, y - d.points.at(-1)!) < 0.3) continue
      d.points.push(x, y)
      if (d.mode === 'erase') rub(p)
    }
    d.moved ||= Math.hypot(d.points.at(-2)! - d.points[0]!, d.points.at(-1)! - d.points[1]!) > edge(e) / 2
    if (d.mode === 'select' && d.moved) {
      const end = textAt(pieces.current, e.clientX, e.clientY, true)
      if (end) d.picked = between(pieces.current, d.start!, end, e.pointerType === 'touch')
    }
    if (d.mode === 'draw' || d.moved) show(d)
    if (d.mode === 'move' && d.moved) {
      const [a, b] = [view.convertToViewportPoint(d.points[0]!, d.points[1]!), view.convertToViewportPoint(d.points.at(-2)!, d.points.at(-1)!)] as [number, number][]
      box.current!.querySelector(`[data-key="${CSS.escape(keyOf(d.of!))}"]`)?.setAttribute('transform', `translate(${b![0] - a![0]} ${b![1] - a![1]})`)
    }
  }
  const up = (e: PointerEvent) => {
    fingers.current.delete(e.pointerId)
    if (now.current?.id !== e.pointerId) return
    const d = stop()!
    if (e.type === 'pointercancel') return marking.show(d.before)
    const [x, y] = [d.points[0]!, d.points[1]!]
    if (d.mode === 'draw') {
      const points = simple(d.points)
      // Letters are made of several strokes, and belong together.
      const l = last.current
      const word = l && Date.now() - l.at < 900 && marking.state.items.at(-1) === l.item && l.item.color === tools.ink && l.item.width === tools.width && l.item.page === number ? l.item : null
      const strokes = [...word?.strokes ?? [], points]
      const look = { strokes, rect: inkRect(strokes, tools.width) }
      const item: InkItem = word ? marking.change(word, look as Partial<Item>, true) as InkItem : { key: newKey(), kind: 'ink', page: number, comment: '', color: tools.ink, width: tools.width, marker: false, ...look }
      if (!word) marking.add(item)
      last.current = { item, at: Date.now() }
    } else if (d.mode === 'erase') marking.settle(d.before)
    else if (tool === 'highlight') {
      if (!d.moved) return onChoose(find(x, y, edge(e)))
      const common = { key: newKey(), page: number, comment: '', color: tools.highlight }
      if (d.mode === 'marker') { const points = simple(d.points); return marking.add({ ...common, kind: 'ink', strokes: [points], rect: around(edgeOf(points, MARKER), 0.5), width: MARKER, marker: true }) }
      const quads = d.picked ? quadsOf(pieces.current, d.picked, box.current!.getBoundingClientRect(), view) : []
      if (quads.length) marking.add({ ...common, kind: 'highlight', quads, rect: around(quads) })
    } else if (d.of && d.moved) {
      const [dx, dy] = [d.points.at(-2)! - x, d.points.at(-1)! - y]
      const [r, item] = [d.of.rect, 'kind' in d.of ? d.of : d.of.item!]
      marking.change(d.of, { ...item, key: newKey(), rect: [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy] })
    } else if (d.of) onEdit(d.of)
    // A tap beside a text that is being written only ends that.
    else if (!editing && !fresh) setFresh({ key: newKey(), kind: 'text', page: number, comment: '', color: tools.ink, text: '', size: tools.size, rotation: view.rotation, rect: [x, y, x, y] })
  }
  const catcher = useRef<HTMLDivElement>(null)
  // The browser wants to scroll with a pen as with a finger. This is the only way to tell it in time.
  useEffect(() => {
    const el = catcher.current
    if (!el) return
    const touch = (e: TouchEvent) => { if (now.current && (now.current.mode !== 'text') && e.cancelable) e.preventDefault() }
    el.addEventListener('touchstart', touch, { passive: false })
    return () => el.removeEventListener('touchstart', touch)
  }, [tool])

  const at = (x: number, y: number) => { const [a, b] = view.convertToViewportPoint(x, y) as [number, number]; return { left: `${(a / view.width) * 100}%`, top: `${(b / view.height) * 100}%` } }
  const chosenBox = chosen && chosen.page === number ? boxOf(view, chosen.rect) : null
  const written = editing?.page === number ? editing : null
  const writing = fresh ?? (written ? ('kind' in written ? written : written.item) as TextItem : null)
  const size = `0 0 ${view.width} ${view.height}`
  const matrix = `matrix(${view.transform.join(' ')})`
  const finish = (item: TextItem, text: string) => {
    if (fresh) setFresh(null); else onEdit(null)
    const body = text.replace(/\s+$/, '')
    if (!body) { if (written && !fresh) marking.remove(written); return }
    if (written && !fresh && body === item.text) return
    const rect = textRect(view, item.rect, body, item.size)
    if (written && !fresh) marking.change(written, { text: body, rect } as Partial<Item>)
    else marking.add({ ...item, text: body, rect })
  }
  return (
    <>
      <div ref={box} className="pdf-draw" aria-hidden="true">
        <svg className="pdf-wide" viewBox={size} preserveAspectRatio="none">
          <g transform={matrix}>
            {items.map(i => (i.kind === 'highlight' || (i.kind === 'ink' && i.marker) ? <path key={i.key} fill={css(i.color)} d={shapeOf(i)} /> : null))}
            <path ref={area} fill={css(tools.highlight)} />
          </g>
        </svg>
        <svg viewBox={size} preserveAspectRatio="none">
          <g transform={matrix} fill="none" strokeLinecap="round" strokeLinejoin="round">
            {items.map(i => (i.kind === 'ink' && !i.marker ? <path key={i.key} stroke={css(i.color)} strokeWidth={i.width} d={shapeOf(i)} /> : null))}
            <path ref={line} stroke={css(tools.ink)} strokeWidth={tools.width} />
          </g>
          {items.map(i => { if (i.kind !== 'text' || i === written) return null; const b = boxOf(view, i.rect); return <text key={i.key} data-key={i.key} fill={css(i.color)} fontSize={i.size}>{i.text.split('\n').map((l, n) => <tspan key={n} x={b.left} y={b.top + i.size + n * LINE * i.size}>{l}</tspan>)}</text> })}
          {chosenBox && !written && <rect className="pdf-chosen" x={chosenBox.left - 2} y={chosenBox.top - 2} width={chosenBox.width + 4} height={chosenBox.height + 4} rx="3" />}
        </svg>
      </div>
      {tool && <div ref={catcher} className={`pdf-catch ${tool}`} style={{ touchAction: swipes && tools.finger ? 'none' : undefined }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />}
      {[...items, ...old].filter(m => m.comment).map(m => <button key={keyOf(m)} className="pdf-comment" style={at(m.rect[2], m.rect[3])} aria-label={t`Comment: ${m.comment.slice(0, 80)}`} title={m.comment} onClick={e => { e.stopPropagation(); onChoose(m) }}><MessageSquareText /></button>)}
      {writing && <Writing key={writing.key} item={writing} place={boxOf(view, writing.rect)} view={view} onDone={text => finish(writing, text)} />}
    </>
  )
})
/** Finds the mark at a place of the page. `x` and `y` go from 0 to 1. */
export async function markAt(marking: Marking, number: number, view: PageViewport, x: number, y: number, near: number): Promise<Chosen | null> {
  const [a, b] = view.convertToPdfPoint(x * view.width, y * view.height) as [number, number]
  const there = await marking.marksOn(number)
  return marking.state.items.findLast(i => i.page === number && touches(i, a, b, near)) ?? there.findLast(e => !marking.state.gone.includes(e) && isAt(e, a, b, near)) ?? null
}
const keyOf = (m: Chosen) => ('kind' in m ? m.key : m.id)

// ---- Shapes on the screen ----
const polygon = (p: number[]) => 'M' + Array.from({ length: p.length / 2 }, (_, i) => `${p[2 * i]} ${p[2 * i + 1]}`).join('L') + 'Z'
const areas = (q: number[]) => { let d = ''; for (let i = 0; i < q.length; i += 8) d += polygon([q[i]!, q[i + 1]!, q[i + 2]!, q[i + 3]!, q[i + 6]!, q[i + 7]!, q[i + 4]!, q[i + 5]!]); return d }
const shapes = new WeakMap<Item, string>()
/** A page full of handwriting is drawn again with every new stroke, so each shape is worked out only once. */
function shapeOf(i: Item): string {
  let d = shapes.get(i)
  if (d === undefined) shapes.set(i, (d = i.kind === 'highlight' ? areas(i.quads) : i.kind === 'ink' ? i.strokes.map(s => (i.marker ? polygon(edgeOf(s, i.width)) : pathOf(curve(s)))).join('') : ''))
  return d
}
function boxOf(view: PageViewport, r: Item['rect']) {
  const c = corners(r)
  const p = [0, 2, 4, 6].map(i => view.convertToViewportPoint(c[i]!, c[i + 1]!) as [number, number])
  const [xs, ys] = [p.map(q => q[0]), p.map(q => q[1])]
  const [left, top] = [Math.min(...xs), Math.min(...ys)]
  return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top }
}
/** From one letter to another, in whichever direction. A finger is not exact, so it gets whole words. */
function between(pieces: HTMLElement[], a: [number, number], b: [number, number], words: boolean): Selection | null {
  const [from, to] = a[0] < b[0] || (a[0] === b[0] && a[1] <= b[1]) ? [a, b] : [b, a]
  let [start, end] = [from[1], to[1]]
  if (words) {
    const [first, last] = [pieces[from[0]]!.textContent!, pieces[to[0]]!.textContent!]
    while (start > 0 && /\S/.test(first[start - 1]!)) start--
    while (end < last.length && /\S/.test(last[end]!)) end++
  }
  return from[0] < to[0] || start < end ? [from[0], start, to[0], end] : null
}
let measure: CanvasRenderingContext2D | null = null
/** The room for a text that begins at the top left of `at`. */
export function textRect(view: PageViewport, at: Item['rect'], text: string, size: number): Item['rect'] {
  measure ??= document.createElement('canvas').getContext('2d')!
  measure.font = `100px ${FONT}`
  const lines = text.split('\n')
  const { left, top } = boxOf(view, at)
  // A little more, because the letters of another program can be wider.
  const [w, h] = [(Math.max(...lines.map(l => measure!.measureText(l).width)) * size) / 100 * 1.03 + 2, lines.length * LINE * size]
  return around([...view.convertToPdfPoint(left, top), ...view.convertToPdfPoint(left + w, top + h)] as number[])
}

function Writing({ item, place, view, onDone }: { item: TextItem; place: { left: number; top: number }; view: PageViewport; onDone: (text: string) => void }) {
  const [text, setText] = useState(item.text)
  const ref = useRef<HTMLTextAreaElement>(null)
  const done = useRef(false)
  const finish = () => { if (!done.current) { done.current = true; onDone(text) } }
  const end = useRef(finish)
  end.current = finish
  useEffect(() => {
    const el = ref.current!
    el.focus({ preventScroll: true })
    el.setSelectionRange(el.value.length, el.value.length)
    void el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    // React runs this twice while developing, so only a real end counts.
    return () => { setTimeout(() => { if (!el.isConnected) end.current() }) }
  }, [])
  const lines = text.split('\n')
  return (
    <textarea ref={ref} className="pdf-write" aria-label={t`Text on the page`} value={text} rows={lines.length} cols={Math.max(12, ...lines.map(l => l.length + 2))} spellCheck={false} wrap="off"
      style={{ left: `${(place.left / view.width) * 100}%`, top: `${(place.top / view.height) * 100}%`, color: css(item.color), fontSize: `calc(${item.size}px * var(--total-scale-factor))`, fontFamily: FONT, lineHeight: LINE }}
      onPointerDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()} onChange={e => setText(e.target.value)} onBlur={finish}
      onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); finish() } }} />
  )
}
