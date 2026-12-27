import { Eraser, Hand, Highlighter, PenLine, Redo2, Trash2, Undo2, X, ZoomIn, ZoomOut } from 'lucide-react'
import { memo, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { t } from '../i18n.ts'
import { curve, HIGHLIGHTS, INKS, pathOf, simple } from '../pdf/markup.ts'
import { erased, GAP, heightOf, inOrder, PAPER_INK, paperPath, PAPERS, shapeOf, type Drawing, type Paper, type Stroke } from './drawing.ts'
import { KEY, keptChoices, lastPaper } from './paper.ts'

type Tool = 'pen' | 'marker' | 'erase'
interface Tools { tool: Tool; ink: number; light: number; width: number; paper: Paper; /** A finger draws. Otherwise it scrolls. */ finger: boolean }
const hex = (c: readonly number[]) => '#' + c.map(n => n.toString(16).padStart(2, '0')).join('')
const PENS = INKS.map(hex)
const MARKERS = HIGHLIGHTS.map(hex)
const WIDTHS = [2, 3.5, 6]
const BROAD = 18
const ZOOMS = [0.5, 0.75, 1, 1.5, 2, 3]
/** Below what is drawn there is always this much room. */
const ROOM = 320

function keptTools(): Tools {
  const kept = keptChoices()
  const at = (list: readonly unknown[], i: unknown, otherwise: number) => (typeof i === 'number' && i in list ? i : otherwise)
  return { tool: 'pen', ink: at(PENS, kept.ink, 0), light: at(MARKERS, kept.light, 0), width: at(WIDTHS, kept.width, 0), paper: lastPaper(), finger: kept.finger !== false }
}

const Line = memo(function Line({ s }: { s: Stroke }) { return <path stroke={s.color} strokeWidth={s.width} d={shapeOf(s)} /> })

interface Props {
  start: Drawing
  /** It was there before. */
  existing: boolean
  /** It comes from last time, and was never saved. */
  unsaved: boolean
  onDraft: (d: Drawing) => void
  /** Answers when it is safe. */
  onSave: (d: Drawing) => Promise<void>
  /** Takes it out of the note. */
  onRemove: () => void
  onClose: () => void
}
/** A sheet of paper to write and draw on, with a pen, a finger or the mouse. */
export function DrawingDialog({ start, existing, unsaved, onDraft, onSave, onRemove, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const sheet = useRef<SVGSVGElement>(null)
  const live = useRef<SVGPathElement>(null)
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
  const change = (c: Partial<Tools>) => setTools(old => {
    const now = { ...old, ...c }
    try { const { tool: _, ...rest } = now; localStorage.setItem(KEY, JSON.stringify(rest)) } catch { /* storage is blocked */ }
    return now
  })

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

  // ---- Drawing ----
  const now = useRef<{ id: number; points: number[]; before: Drawing; erase: boolean } | null>(null)
  const fingers = useRef(new Map<number, [number, number]>())
  /** On a small screen all of it is there, on a large one it is not blown up. */
  const scale = Math.min(1.25, Math.max(120, size.w) / drawing.width) * zoom
  const height = Math.max(heightOf(drawing) + ROOM, size.h / scale)
  const placeOf = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = sheet.current!.getBoundingClientRect()
    return [((e.clientX - r.left) / r.width) * drawing.width, ((e.clientY - r.top) / r.height) * height]
  }
  const marker = tools.tool === 'marker'
  const look = marker ? { color: MARKERS[tools.light]!, width: BROAD, marker } : { color: PENS[tools.ink]!, width: WIDTHS[tools.width]!, marker }
  const rub = (e: { clientX: number; clientY: number; pointerType?: string }) => {
    const [x, y] = placeOf(e)
    const strokes = erased(newest.current.strokes, x, y, (e.pointerType === 'touch' ? 12 : 6) / scale)
    if (strokes !== newest.current.strokes) show({ ...newest.current, strokes })
  }
  const trace = (points: number[] | null) => live.current!.setAttribute('d', points ? pathOf(curve(points)) : '')
  const stop = () => { const d = now.current; now.current = null; trace(null); return d }
  const down = (e: PointerEvent) => {
    if ((e.pointerType === 'mouse' && e.button !== 0) || busy) return
    // With a pen in the hand, a finger or the hand on the screen is not meant to draw.
    if (e.pointerType === 'pen' && tools.finger) change({ finger: false })
    if (e.pointerType === 'touch') {
      fingers.current.set(e.pointerId, [e.clientX, e.clientY])
      // Two fingers scroll, so what one of them has begun was not meant.
      if (fingers.current.size > 1) { const d = stop(); if (d) show(d.before); return }
      if (!tools.finger) return
    }
    if (now.current) return
    const d = now.current = { id: e.pointerId, points: placeOf(e), before: newest.current, erase: tools.tool === 'erase' || (e.pointerType === 'pen' && (e.buttons & 32) > 0) }
    e.currentTarget.setPointerCapture(e.pointerId)
    if (d.erase) rub(e); else trace(d.points)
  }
  const move = (e: PointerEvent) => {
    const finger = fingers.current.get(e.pointerId)
    if (finger) {
      const all = fingers.current.size
      if (all === 2 || (all === 1 && !tools.finger)) stage.current!.scrollBy((finger[0] - e.clientX) / all, (finger[1] - e.clientY) / all)
      fingers.current.set(e.pointerId, [e.clientX, e.clientY])
    }
    const d = now.current
    if (d?.id !== e.pointerId) return
    const all = e.nativeEvent.getCoalescedEvents?.() ?? []
    for (const p of all.length ? all : [e.nativeEvent]) {
      const [x, y] = placeOf(p)
      if (Math.hypot(x - d.points.at(-2)!, y - d.points.at(-1)!) < 0.4) continue
      d.points.push(x, y)
      if (d.erase) rub(p)
    }
    if (!d.erase) trace(d.points)
  }
  const up = (e: PointerEvent) => {
    fingers.current.delete(e.pointerId)
    if (now.current?.id !== e.pointerId) return
    const d = stop()!
    if (e.type === 'pointercancel') return show(d.before)
    if (d.erase) return step(newest.current, d.before)
    const inside = d.points.map((n, i) => Math.max(0, i % 2 ? n : Math.min(n, drawing.width)))
    step({ ...newest.current, strokes: [...newest.current.strokes, { points: simple(inside, 0.35), ...look }] })
  }

  // ---- The end ----
  const changed = unsaved || drawing !== start && (drawing.strokes !== start.strokes || (existing && drawing.paper !== start.paper))
  const save = async () => {
    if (busy) return
    if (!changed || (!existing && !drawing.strokes.length)) return onClose()
    setBusy(true)
    setError('')
    try { await onSave(newest.current); onClose() } catch (e) { setError(e instanceof Error ? e.message : t`Something went wrong`); setBusy(false) }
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
      else return
    } else if (!e.altKey && k in { p: 1, h: 1, e: 1 } && !(e.target instanceof HTMLSelectElement)) change({ tool: ({ p: 'pen', h: 'marker', e: 'erase' } as const)[k as 'p' | 'h' | 'e'] })
    else return
    e.preventDefault()
  }

  const button = (tool: Tool, name: string, Icon: typeof PenLine, letter: string) => <button type="button" className="icon" aria-label={name} title={`${name} (${letter})`} aria-pressed={tools.tool === tool} onClick={() => change({ tool })}><Icon /></button>
  const colors = marker ? MARKERS : PENS
  const names = marker ? [t`Yellow`, t`Green`, t`Blue`, t`Pink`, t`Orange`] : [t`Black`, t`Blue`, t`Red`, t`Green`, t`Orange`]
  const paperNames: Record<Paper, string> = { blank: t`Blank`, lines: t`Lines`, squares: t`Squares` }
  const near = (by: 1 | -1) => ZOOMS[ZOOMS.indexOf(zoom) + by]
  return (
    <dialog ref={ref} className="drawing" aria-label={t`Drawing`} onKeyDown={key} onCancel={e => { e.preventDefault(); void save() }}>
      <div className="pdf-tools" role="toolbar" aria-label={t`Drawing`}>
        {button('pen', t`Pen`, PenLine, 'P')}
        {button('marker', t`Highlight`, Highlighter, 'H')}
        {button('erase', t`Eraser`, Eraser, 'E')}
        {tools.tool !== 'erase' && <span className="pdf-colors" role="group" aria-label={t`Color`}>{colors.map((c, i) => <button type="button" key={c} className="swatch" aria-label={names[i]} title={names[i]} aria-pressed={i === (marker ? tools.light : tools.ink)} style={{ '--ink': c } as React.CSSProperties} onClick={() => change(marker ? { light: i } : { ink: i })} />)}</span>}
        {tools.tool === 'pen' && <span className="pdf-widths" role="group" aria-label={t`Width`}>{WIDTHS.map((w, i) => { const name = [t`Thin`, t`Medium`, t`Thick`][i]!; return <button type="button" key={w} className="icon" aria-label={name} title={name} aria-pressed={i === tools.width} onClick={() => change({ width: i })}><i style={{ height: w }} /></button> })}</span>}
        <select aria-label={t`Paper`} title={t`Paper`} value={drawing.paper} onChange={e => { const paper = e.target.value as Paper; change({ paper }); step({ ...newest.current, paper }) }}>{PAPERS.map(p => <option key={p} value={p}>{paperNames[p]}</option>)}</select>
        {touch && <button type="button" className="icon" aria-label={t`Draw with the finger`} title={tools.finger ? t`One finger draws, two fingers scroll` : t`Fingers scroll, only the pen draws`} aria-pressed={tools.finger} onClick={() => change({ finger: !tools.finger })}><Hand /></button>}
        <span className="pdf-widths">
          <button type="button" className="icon" aria-label={t`Smaller`} title={t`Smaller`} disabled={!near(-1)} onClick={() => setZoom(near(-1)!)}><ZoomOut /></button>
          <button type="button" className="icon" aria-label={t`Larger`} title={t`Larger`} disabled={!near(1)} onClick={() => setZoom(near(1)!)}><ZoomIn /></button>
        </span>
        <span className="pdf-widths">
          <button type="button" className="icon" aria-label={t`Undo`} title={`${t`Undo`} (Ctrl+Z)`} disabled={!past.current.length} onClick={() => travel(past, future)}><Undo2 /></button>
          <button type="button" className="icon" aria-label={t`Redo`} title={`${t`Redo`} (Ctrl+Y)`} disabled={!future.current.length} onClick={() => travel(future, past)}><Redo2 /></button>
        </span>
        <span className="pdf-steps">
          {existing && <button type="button" className="icon danger" aria-label={t`Delete drawing`} title={t`Delete drawing`} disabled={busy} onClick={remove}><Trash2 /></button>}
          <button type="button" className="icon" aria-label={t`Close without saving`} title={t`Close without saving`} disabled={busy} onClick={discard}><X /></button>
          <button type="button" className="primary" disabled={busy} onClick={() => void save()}>{busy ? t`Saving…` : t`Save and close`}</button>
        </span>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      <div ref={stage} className="drawing-stage">
        <svg ref={sheet} className={tools.tool} viewBox={`0 0 ${drawing.width} ${height}`} style={{ width: drawing.width * scale, height: height * scale }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          {drawing.paper !== 'blank' && <><pattern id="drawing-paper" width={GAP[drawing.paper]} height={GAP[drawing.paper]} patternUnits="userSpaceOnUse"><path d={paperPath(drawing.paper)} fill="none" stroke={PAPER_INK} /></pattern><rect width="100%" height="100%" fill="url(#drawing-paper)" /></>}
          <g fill="none" strokeLinecap="round" strokeLinejoin="round">
            {inOrder(drawing.strokes).filter(s => s.marker).map((s, i) => <Line key={i} s={s} />)}
            {marker && <path ref={live} stroke={look.color} strokeWidth={look.width} />}
            {drawing.strokes.filter(s => !s.marker).map((s, i) => <Line key={i} s={s} />)}
            {!marker && <path ref={live} stroke={look.color} strokeWidth={look.width} />}
          </g>
        </svg>
      </div>
    </dialog>
  )
}
