import { Circle, Copy, Eraser, Hand, Highlighter, Lasso, MoveUpRight, PenLine, Redo2, Shapes, Slash, Spline, Square, ScanText, Trash2, Undo2, X, ZoomIn, ZoomOut } from 'lucide-react'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { t } from '../i18n.ts'
import { HIGHLIGHTS, INKS, simple } from '../pdf/markup.ts'
import { erased, forceOf, GAP, heightOf, PAPER_INK, paperPath, PAPERS, partsOf, simplePen, type Drawing, type Paper, type Stroke } from './drawing.ts'
import { KEY, keptChoices, lastPaper } from './paper.ts'
import { areaOf, changed as moved, chosen, moveBy, sizeTo, transformOf, type Area, type Change } from './select.ts'
import { isStraight, shapePoints, SHAPES, type Shape } from './shapes.ts'

type Tool = 'pen' | 'marker' | 'erase' | 'select' | 'shape'
interface Tools {
  tool: Tool; ink: number; light: number; width: number; paper: Paper; shape: Shape
  /** A finger draws. Otherwise it scrolls. */
  finger: boolean
  /** A pen that is pressed harder draws wider. */
  press: boolean
}
const LETTERS: Record<string, Tool> = { p: 'pen', h: 'marker', e: 'erase', s: 'select', f: 'shape' }
const ICONS: Record<Shape, typeof PenLine> = { line: Slash, arrow: MoveUpRight, box: Square, round: Circle }
const NONE: ReadonlySet<Stroke> = new Set()
const hex = (c: readonly number[]) => '#' + c.map(n => n.toString(16).padStart(2, '0')).join('')
const PENS = INKS.map(hex)
const MARKERS = HIGHLIGHTS.map(hex)
const WIDTHS = [2, 3.5, 6]
const BROAD = 18
const ZOOMS = [0.5, 0.75, 1, 1.5, 2, 3]
/** Fingers that only scroll never stay exactly as far apart. */
const APART = 16
/** Below what is drawn there is always this much room. */
const ROOM = 320

function keptTools(): Tools {
  const kept = keptChoices()
  const at = (list: readonly unknown[], i: unknown, otherwise: number) => (typeof i === 'number' && i in list ? i : otherwise)
  return { tool: 'pen', ink: at(PENS, kept.ink, 0), light: at(MARKERS, kept.light, 0), width: at(WIDTHS, kept.width, 0), paper: lastPaper(), finger: kept.finger !== false, press: kept.press !== false, shape: SHAPES.includes(kept.shape as Shape) ? kept.shape as Shape : 'line' }
}

const Line = memo(function Line({ s, moved }: { s: Stroke; moved?: string }) {
  const parts = useMemo(() => partsOf(s), [s])
  return parts.length === 1 ? <path stroke={s.color} strokeWidth={parts[0]!.width} d={parts[0]!.d} transform={moved} /> : <g stroke={s.color} transform={moved}>{parts.map((p, i) => <path key={i} strokeWidth={p.width} d={p.d} />)}</g>
})

interface Props {
  start: Drawing
  /** It was there before. */
  existing: boolean
  /** It comes from last time, and was never saved. */
  unsaved: boolean
  onDraft: (d: Drawing) => void
  /** Answers when it is safe. */
  onSave: (d: Drawing) => Promise<void>
  /** Shows what is written here as text. */
  onText?: () => void
  /** Takes it out of the note. */
  onRemove: () => void
  onClose: () => void
}
/** A sheet of paper to write and draw on, with a pen, a finger or the mouse. */
export function DrawingDialog({ start, existing, unsaved, onDraft, onSave, onText, onRemove, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const sheet = useRef<SVGSVGElement>(null)
  const live = useRef<SVGGElement>(null)
  const [tools, setTools] = useState(keptTools)
  const [drawing, setDrawing] = useState(start)
  // Several strokes can end before the page is drawn again.
  const newest = useRef(start)
  const past = useRef<Drawing[]>([])
  const future = useRef<Drawing[]>([])
  const [zoom, setZoom] = useState(1)
  const [size, setSize] = useState({ w: start.width, h: 600 })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [touch] = useState(() => navigator.maxTouchPoints > 0)
  /** A pen was used on this device. */
  const [pen, setPen] = useState(() => keptChoices().press !== undefined)
  const [selected, setSelected] = useState(NONE)
  /** While what is selected is being moved. */
  const [shift, setShift] = useState<Change | null>(null)
  const picked = useMemo(() => drawing.strokes.filter(s => selected.has(s)), [drawing, selected])
  const area = useMemo(() => (picked.length ? areaOf(picked) : null), [picked])

  // Measured before it is seen. Otherwise the paper jumps, and a quick first stroke lands in the wrong place.
  useLayoutEffect(() => {
    ref.current!.showModal()
    const el = stage.current!
    const measure = () => setSize(old => (old.w === el.clientWidth && old.h === el.clientHeight ? old : { w: el.clientWidth, h: el.clientHeight }))
    measure()
    const seen = new ResizeObserver(measure)
    seen.observe(el)
    return () => seen.disconnect()
  }, [])
  // A button that was just used can disappear with its group. The keys have to go on working.
  useLayoutEffect(() => { if (document.activeElement === document.body) ref.current!.focus() })
  const change = (c: Partial<Tools>) => {
    if (c.tool && c.tool !== 'select') setSelected(NONE)
    setTools(old => {
      const now = { ...old, ...c }
      try { const { tool: _, press, ...rest } = now; localStorage.setItem(KEY, JSON.stringify(pen || c.press !== undefined ? { ...rest, press } : rest)) } catch { /* storage is blocked */ }
      return now
    })
  }

  // ---- Steps ----
  const show = (d: Drawing) => { newest.current = d; setDrawing(d) }
  const step = (d: Drawing, before = newest.current) => {
    if (d === before) return
    past.current = [...past.current, before].slice(-200)
    future.current = []
    show(d)
    onDraft(d)
  }
  const travel = (from: typeof past, to: typeof past) => {
    const d = from.current.pop()
    if (!d) return
    to.current.push(newest.current)
    show(d)
    onDraft(d)
  }

  // ---- What is selected ----
  const alter = (c: Change) => {
    if (!area || (!c.dx && !c.dy && c.by === 1)) return
    const [strokes, next] = moved(newest.current.strokes, new Set(picked), area, c)
    step({ ...newest.current, strokes })
    setSelected(new Set(next))
  }
  const copy = () => {
    if (!area) return
    const [, next] = moved(picked, new Set(picked), area, moveBy(area, 24, 24, drawing.width))
    step({ ...newest.current, strokes: [...newest.current.strokes, ...next] })
    setSelected(new Set(next))
  }
  const removePicked = () => { step({ ...newest.current, strokes: newest.current.strokes.filter(s => !selected.has(s)) }); setSelected(NONE) }
  const recolor = (i: number) => {
    const next = new Map(picked.map(s => [s, { ...s, color: (s.marker ? MARKERS : PENS)[i]! }]))
    step({ ...newest.current, strokes: newest.current.strokes.map(s => next.get(s) ?? s) })
    setSelected(new Set(next.values()))
  }

  // ---- Drawing ----
  type Doing = 'draw' | 'erase' | 'shape' | 'lasso' | 'move' | 'size'
  const now = useRef<{ id: number; points: number[]; force: number[] | null; before: Drawing; selected: ReadonlySet<Stroke>; doing: Doing } | null>(null)
  const fingers = useRef(new Map<number, [number, number]>())
  /** On a small screen all of it is there, on a large one it is not blown up. */
  const fit = Math.min(1.25, Math.max(120, size.w) / drawing.width)
  const scale = fit * zoom
  const tall = useMemo(() => heightOf(drawing), [drawing])
  // Zooming in does not make the paper shorter. Otherwise it could not be moved to the place between the fingers.
  const height = Math.max(tall + ROOM, size.h / Math.min(fit, scale))
  const placeOf = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = sheet.current!.getBoundingClientRect()
    return [((e.clientX - r.left) / r.width) * drawing.width, ((e.clientY - r.top) / r.height) * height]
  }

  // ---- Zoom ----
  /** A place on the paper, and where on the screen it has to stay. */
  const held = useRef<{ paper: [number, number]; x: number; y: number } | null>(null)
  const pinch = useRef<{ apart: number; zoom: number; on: boolean } | null>(null)
  const zoomed = useRef(1)
  const hold = () => {
    const h = held.current
    if (!h) return
    const off = () => { const r = sheet.current!.getBoundingClientRect(); const k = r.width / drawing.width; return { r, k, x: r.left + h.paper[0] * k - h.x, y: r.top + h.paper[1] * k - h.y } }
    const { x, y } = off()
    stage.current!.scrollBy(x, y)
    // At the edge of the paper it cannot stay. Then the fingers hold another place from now on.
    const { r, k, ...left } = off()
    if (Math.hypot(left.x, left.y) > 1) h.paper = [(h.x - r.left) / k, (h.y - r.top) / k]
  }
  useLayoutEffect(hold, [zoom])
  const zoomTo = (to: number) => {
    const next = Math.min(ZOOMS.at(-1)!, Math.max(ZOOMS[0]!, to))
    if (next === zoomed.current) return hold()
    zoomed.current = next
    setZoom(next)
  }
  const zoomAt = (to: number, x: number, y: number) => { held.current = { paper: placeOf({ clientX: x, clientY: y }), x, y }; zoomTo(to) }
  const zoomBy = (to: number) => { const r = stage.current!.getBoundingClientRect(); zoomAt(to, r.left + r.width / 2, r.top + r.height / 2) }
  /** The middle between two fingers, and how far they are apart. */
  const between = () => {
    const [a, b] = [...fingers.current.values()] as [[number, number], [number, number]]
    return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, apart: Math.max(20, Math.hypot(a[0] - b[0], a[1] - b[1])) }
  }
  /** Whenever a finger comes or goes, the others start anew. */
  const grip = () => {
    cancelAnimationFrame(frame.current)
    frame.current = 0
    pinch.current = null
    if (fingers.current.size !== 2) return
    const { x, y, apart } = between()
    pinch.current = { apart, zoom: zoomed.current, on: false }
    held.current = { paper: placeOf({ clientX: x, clientY: y }), x, y }
  }
  /** Both fingers move at once but are told one after the other, so they are looked at together, once for each picture. */
  const frame = useRef(0)
  const pinched = () => {
    cancelAnimationFrame(frame.current)
    const p = pinch.current
    if (!frame.current || !p || !sheet.current) return
    frame.current = 0
    const { x, y, apart } = between()
    if (!p.on && Math.abs(apart - p.apart) > APART) { p.on = true; p.apart = apart }
    Object.assign(held.current!, { x, y })
    zoomTo(p.on ? p.zoom * apart / p.apart : zoomed.current)
  }
  // The mouse wheel with Ctrl, which is also what two fingers on a touchpad send. React cannot keep the browser from zooming.
  const wheel = useRef<(e: WheelEvent) => void>(null)
  wheel.current = e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); if (!now.current) zoomAt(zoomed.current * Math.exp(-e.deltaY / 300), e.clientX, e.clientY) } }
  useEffect(() => {
    const el = stage.current!
    const turned = (e: WheelEvent) => wheel.current!(e)
    el.addEventListener('wheel', turned, { passive: false })
    return () => el.removeEventListener('wheel', turned)
  }, [])

  const marker = tools.tool === 'marker'
  const look = marker ? { color: MARKERS[tools.light]!, width: BROAD, marker } : { color: PENS[tools.ink]!, width: WIDTHS[tools.width]!, marker }
  const rub = (e: { clientX: number; clientY: number; pointerType?: string }) => {
    const [x, y] = placeOf(e)
    const strokes = erased(newest.current.strokes, x, y, (e.pointerType === 'touch' ? 12 : 6) / scale)
    if (strokes !== newest.current.strokes) show({ ...newest.current, strokes })
  }
  const trace = (s: Stroke | null) => {
    live.current!.replaceChildren(...(s ? partsOf(s) : []).map(p => { const el = document.createElementNS('http://www.w3.org/2000/svg', 'path'); el.setAttribute('d', p.d); el.setAttribute('stroke-width', String(p.width)); return el }))
  }
  const stop = () => { const d = now.current; now.current = null; trace(null); setShift(null); return d }
  const shapeFrom = (p: number[], even: boolean): Stroke => {
    const inside = (n: number) => Math.max(0, Math.min(n, drawing.width))
    return { points: shapePoints(tools.shape, inside(p[0]!), Math.max(0, p[1]!), inside(p.at(-2)!), Math.max(0, p.at(-1)!), even), ...look, ...(isStraight(tools.shape) && { straight: true }) }
  }
  const shiftOf = ({ points: p, doing }: { points: number[]; doing: Doing }, a: Area): Change => {
    const [x, y] = [p.at(-2)! - p[0]!, p.at(-1)! - p[1]!]
    return doing === 'move' ? moveBy(a, x, y, drawing.width) : sizeTo(a, a.x + a.w + x, a.y + a.h + y, drawing.width)
  }
  /** The edge is a little outside, where it can be reached with a finger. */
  const PAD = 8 / scale
  const doingAt = (x: number, y: number): Doing => {
    if (tools.tool === 'shape') return 'shape'
    if (tools.tool !== 'select') return 'draw'
    if (!area) return 'lasso'
    const [right, bottom] = [area.x + area.w + PAD, area.y + area.h + PAD]
    if (Math.hypot(x - right, y - bottom) < 18 / scale) return 'size'
    return x > area.x - PAD && x < right && y > area.y - PAD && y < bottom ? 'move' : 'lasso'
  }
  /** What is seen while the pen is down. */
  const preview = (d: NonNullable<typeof now.current>, even: boolean) => {
    if (d.doing === 'draw') trace({ points: d.points, ...look, ...(d.force && { force: d.force }) })
    else if (d.doing === 'shape') trace(shapeFrom(d.points, even))
    else if (d.doing === 'lasso') trace({ points: d.points, ...look, width: 1.5 / scale, straight: true })
    else if (area) setShift(shiftOf(d, area))
  }
  const down = (e: PointerEvent) => {
    if ((e.pointerType === 'mouse' && e.button !== 0) || busy) return
    // With a pen in the hand, a finger or the hand on the screen is not meant to draw.
    if (e.pointerType === 'pen' && !pen) setPen(true)
    if (e.pointerType === 'pen' && (tools.finger || !pen)) change({ finger: false, press: tools.press })
    if (e.pointerType === 'touch') {
      // The hand comes down while the pen writes.
      if (now.current && !fingers.current.has(now.current.id)) return
      fingers.current.set(e.pointerId, [e.clientX, e.clientY])
      grip()
      // Two fingers scroll and zoom, so what one of them has begun was not meant.
      if (fingers.current.size > 1) { const d = stop(); if (d) { show(d.before); setSelected(d.selected) } return }
      if (!tools.finger) return
    } else if (e.pointerType === 'pen') { fingers.current.clear(); grip() }
    // Next to the paper, fingers can only scroll and zoom.
    if (now.current || !sheet.current!.contains(e.target as Node)) return
    const at = placeOf(e)
    const doing = tools.tool === 'erase' || (e.pointerType === 'pen' && (e.buttons & 32) > 0) ? 'erase' : doingAt(...at)
    const d = now.current = { id: e.pointerId, points: at, force: e.pointerType === 'pen' && tools.press && tools.tool === 'pen' ? [forceOf(e.pressure)] : null, before: newest.current, selected, doing }
    sheet.current!.setPointerCapture(e.pointerId)
    if (doing === 'lasso') setSelected(NONE)
    if (doing === 'erase') rub(e); else if (doing === 'draw') preview(d, false)
  }
  const move = (e: PointerEvent) => {
    const finger = fingers.current.get(e.pointerId)
    if (finger) {
      fingers.current.set(e.pointerId, [e.clientX, e.clientY])
      if (pinch.current) frame.current ||= requestAnimationFrame(() => pinched())
      else if (fingers.current.size === 1 && !tools.finger) stage.current!.scrollBy(finger[0] - e.clientX, finger[1] - e.clientY)
    }
    const d = now.current
    if (d?.id !== e.pointerId) return
    const all = e.nativeEvent.getCoalescedEvents?.() ?? []
    for (const p of all.length ? all : [e.nativeEvent]) {
      const [x, y] = placeOf(p)
      if (Math.hypot(x - d.points.at(-2)!, y - d.points.at(-1)!) < 0.4) continue
      d.points.push(x, y)
      // Evened out, because pens tremble. Some say 0 in between.
      if (d.force) d.force.push(p.pressure ? d.force.at(-1)! * 0.6 + forceOf(p.pressure) * 0.4 : d.force.at(-1)!)
      if (d.doing === 'erase') rub(p)
    }
    if (d.doing !== 'erase') preview(d, e.shiftKey)
  }
  const up = (e: PointerEvent) => {
    if (fingers.current.has(e.pointerId)) { pinched(); fingers.current.delete(e.pointerId); grip() }
    if (now.current?.id !== e.pointerId) return
    const d = stop()!
    if (e.type === 'pointercancel') return show(d.before)
    if (d.doing === 'erase') return step(newest.current, d.before)
    if (d.doing === 'lasso') return setSelected(new Set(chosen(newest.current.strokes, d.points, 8 / scale)))
    if (d.doing === 'move' || d.doing === 'size') return d.points.length > 2 && area ? alter(shiftOf(d, area)) : undefined
    const add = (s: Stroke) => step({ ...newest.current, strokes: [...newest.current.strokes, s] })
    // A tap is no shape.
    if (d.doing === 'shape') return Math.hypot(d.points.at(-2)! - d.points[0]!, d.points.at(-1)! - d.points[1]!) > 4 ? add(shapeFrom(d.points, e.shiftKey)) : undefined
    const inside = d.points.map((n, i) => Math.max(0, i % 2 ? n : Math.min(n, drawing.width)))
    add({ ...(d.force ? simplePen(inside, d.force, look.width) : { points: simple(inside, 0.35) }), ...look })
  }

  // ---- The end ----
  const changed = unsaved || drawing !== start && (drawing.strokes !== start.strokes || (existing && drawing.paper !== start.paper))
  const save = async () => {
    if (busy) return
    if (!changed || (!existing && !drawing.strokes.length)) { onClose(); return true }
    setBusy(true)
    setError('')
    try { await onSave(newest.current); onClose(); return true } catch (e) { setError(e instanceof Error ? e.message : t`Something went wrong`); setBusy(false) }
  }
  const discard = () => { if (!changed || confirm(existing ? t`Leave the drawing as it was before?` : t`Throw this drawing away?`)) onClose() }
  const remove = () => { if (changed && !confirm(t`Delete the drawing, with what you have just changed?`)) return; onRemove(); onClose() }
  const key = (e: React.KeyboardEvent) => {
    e.stopPropagation()
    const k = e.key.toLowerCase()
    if (e.ctrlKey || e.metaKey) {
      if (k === 'z' && !e.shiftKey) travel(past, future)
      else if (k === 'y' || k === 'z') travel(future, past)
      else if (k === 's' || k === 'enter') void save()
      else if (k === 'a') { change({ tool: 'select' }); setSelected(new Set(newest.current.strokes)) }
      else if (k === 'd' && area) copy()
      else return
    } else if (e.altKey || e.target instanceof HTMLSelectElement) return
    else if (area && (k === 'delete' || k === 'backspace')) removePicked()
    else if (area && k === 'escape') setSelected(NONE)
    else if (area && k.startsWith('arrow')) { const by = e.shiftKey ? 25 : 4; alter(moveBy(area, k === 'arrowleft' ? -by : k === 'arrowright' ? by : 0, k === 'arrowup' ? -by : k === 'arrowdown' ? by : 0, drawing.width)) }
    else if (LETTERS[k]) change({ tool: LETTERS[k] })
    else return
    e.preventDefault()
  }

  const button = (tool: Tool, name: string, Icon: typeof PenLine, letter: string) => <button type="button" className="icon" aria-label={name} title={`${name} (${letter})`} aria-pressed={tools.tool === tool} onClick={() => change({ tool })}><Icon /></button>
  const colors = marker ? MARKERS : PENS
  const names = marker ? [t`Yellow`, t`Green`, t`Blue`, t`Pink`, t`Orange`] : [t`Black`, t`Blue`, t`Red`, t`Green`, t`Orange`]
  const shapeNames: Record<Shape, string> = { line: t`Line`, arrow: t`Arrow`, box: t`Rectangle`, round: t`Ellipse` }
  const lines = (some: readonly Stroke[]) => some.map((s, i) => <Line key={i} s={s} moved={shift && area && selected.has(s) ? transformOf(area, shift) : undefined} />)
  const paperNames: Record<Paper, string> = { blank: t`Blank`, lines: t`Lines`, squares: t`Squares` }
  const near = (by: 1 | -1) => (by > 0 ? ZOOMS.find(z => z > zoom + 0.01) : ZOOMS.findLast(z => z < zoom - 0.01))
  return (
    <dialog ref={ref} tabIndex={-1} className="drawing" aria-label={t`Drawing`} onKeyDown={key} onCancel={e => { e.preventDefault(); void save() }}>
      <div className="pdf-tools" role="toolbar" aria-label={t`Drawing`}>
        {button('pen', t`Pen`, PenLine, 'P')}
        {button('marker', t`Highlight`, Highlighter, 'H')}
        {button('erase', t`Eraser`, Eraser, 'E')}
        {button('shape', t`Shapes`, Shapes, 'F')}
        {button('select', t`Select and move`, Lasso, 'S')}
        {tools.tool === 'shape' && <span className="pdf-widths" role="group" aria-label={t`Shapes`}>{SHAPES.map(s => { const Icon = ICONS[s]; return <button type="button" key={s} className="icon" aria-label={shapeNames[s]} title={shapeNames[s]} aria-pressed={s === tools.shape} onClick={() => change({ shape: s })}><Icon /></button> })}</span>}
        {tools.tool === 'select' && (area ? (
          <span className="pdf-colors" role="group" aria-label={t`Selected`}>
            {PENS.map((c, i) => <button type="button" key={c} className="swatch" aria-label={names[i]} title={names[i]} style={{ '--ink': picked.every(s => s.marker) ? MARKERS[i] : c } as React.CSSProperties} onClick={() => recolor(i)} />)}
            <button type="button" className="icon" aria-label={t`Duplicate`} title={`${t`Duplicate`} (Ctrl+D)`} onClick={copy}><Copy /></button>
            <button type="button" className="icon danger" aria-label={t`Delete selection`} title={`${t`Delete selection`} (Del)`} onClick={removePicked}><Trash2 /></button>
          </span>
        ) : <p className="muted">{t`Draw a line around it, or tap it.`}</p>)}
        {tools.tool !== 'erase' && tools.tool !== 'select' && <span className="pdf-colors" role="group" aria-label={t`Color`}>{colors.map((c, i) => <button type="button" key={c} className="swatch" aria-label={names[i]} title={names[i]} aria-pressed={i === (marker ? tools.light : tools.ink)} style={{ '--ink': c } as React.CSSProperties} onClick={() => change(marker ? { light: i } : { ink: i })} />)}</span>}
        {(tools.tool === 'pen' || tools.tool === 'shape') && <span className="pdf-widths" role="group" aria-label={t`Width`}>{WIDTHS.map((w, i) => { const name = [t`Thin`, t`Medium`, t`Thick`][i]!; return <button type="button" key={w} className="icon" aria-label={name} title={name} aria-pressed={i === tools.width} onClick={() => change({ width: i })}><i style={{ height: w }} /></button> })}</span>}
        {pen && tools.tool === 'pen' && <button type="button" className="icon" aria-label={t`Pressure`} title={t`Press harder to draw wider`} aria-pressed={tools.press} onClick={() => change({ press: !tools.press })}><Spline /></button>}
        {tools.tool !== 'select' && <select aria-label={t`Paper`} title={t`Paper`} value={drawing.paper} onChange={e => { const paper = e.target.value as Paper; change({ paper }); step({ ...newest.current, paper }) }}>{PAPERS.map(p => <option key={p} value={p}>{paperNames[p]}</option>)}</select>}
        {touch && <button type="button" className="icon" aria-label={t`Draw with the finger`} title={tools.finger ? t`One finger draws, two fingers scroll and zoom` : t`Fingers scroll, only the pen draws`} aria-pressed={tools.finger} onClick={() => change({ finger: !tools.finger })}><Hand /></button>}
        <span className="pdf-widths drawing-zoom">
          <button type="button" className="icon" aria-label={t`Smaller`} title={t`Smaller`} disabled={!near(-1)} onClick={() => zoomBy(near(-1)!)}><ZoomOut /></button>
          <button type="button" className="icon" aria-label={t`Larger`} title={t`Larger`} disabled={!near(1)} onClick={() => zoomBy(near(1)!)}><ZoomIn /></button>
        </span>
        <span className="pdf-widths">
          <button type="button" className="icon" aria-label={t`Undo`} title={`${t`Undo`} (Ctrl+Z)`} disabled={!past.current.length} onClick={() => travel(past, future)}><Undo2 /></button>
          <button type="button" className="icon" aria-label={t`Redo`} title={`${t`Redo`} (Ctrl+Y)`} disabled={!future.current.length} onClick={() => travel(future, past)}><Redo2 /></button>
        </span>
        <span className="pdf-steps">
          {/* Two trash cans at once would be easy to mix up. */}
          {existing && onText && !area && <button type="button" className="icon" aria-label={t`Handwriting as text`} title={t`Handwriting as text`} disabled={busy} onClick={() => void save().then(ok => { if (ok) onText() })}><ScanText /></button>}
          {existing && !area && <button type="button" className="icon danger" aria-label={t`Delete drawing`} title={t`Delete drawing`} disabled={busy} onClick={remove}><Trash2 /></button>}
          <button type="button" className="icon" aria-label={t`Close without saving`} title={t`Close without saving`} disabled={busy} onClick={discard}><X /></button>
          <button type="button" className="primary" aria-label={busy ? undefined : t`Save and close`} disabled={busy} onClick={() => void save()}>{busy ? t`Saving…` : <><span className="phone-only">{t`Save`}</span><span className="desktop-only">{t`Save and close`}</span></>}</button>
        </span>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      <div ref={stage} className="drawing-stage" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <svg ref={sheet} className={tools.tool} viewBox={`0 0 ${drawing.width} ${height}`} style={{ width: drawing.width * scale, height: height * scale }}>
          {drawing.paper !== 'blank' && <><pattern id="drawing-paper" width={GAP[drawing.paper]} height={GAP[drawing.paper]} patternUnits="userSpaceOnUse"><path d={paperPath(drawing.paper)} fill="none" stroke={PAPER_INK} /></pattern><rect width="100%" height="100%" fill="url(#drawing-paper)" /></>}
          <g fill="none" strokeLinecap="round" strokeLinejoin="round">
            {lines(drawing.strokes.filter(s => s.marker))}
            {marker && <g ref={live} stroke={look.color} />}
            {lines(drawing.strokes.filter(s => !s.marker))}
            {!marker && <g ref={live} className={tools.tool === 'select' ? 'lasso' : undefined} stroke={look.color} strokeDasharray={tools.tool === 'select' ? `${6 / scale} ${5 / scale}` : undefined} />}
          </g>
          {area && <g className="drawing-area" transform={shift ? transformOf(area, shift) : undefined}>
            <rect x={area.x - PAD} y={area.y - PAD} width={area.w + 2 * PAD} height={area.h + 2 * PAD} rx={4 / scale} strokeDasharray={`${6 / scale} ${4 / scale}`} />
            <circle cx={area.x + area.w + PAD} cy={area.y + area.h + PAD} r={7 / scale} />
          </g>}
        </svg>
      </div>
    </dialog>
  )
}
