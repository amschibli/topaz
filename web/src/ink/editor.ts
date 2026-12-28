import { StateEffect, StateField, Transaction, type EditorState, type Range } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { edges, erased, forceOf, heightOf, partsOf, simplePen, type Drawing, type Stroke } from '../drawing/drawing.ts'
import { HIGHLIGHTS, INKS, round, simple } from '../pdf/markup.ts'
import { linkHost, refreshLinks } from '../wikilinks.ts'
import { keepInk, moveWithInk } from './keep.ts'
import { findInk, placeFor, type InkLine } from './lines.ts'
import { colorOf, drawInto, emptySvg, fitTo, holdText, PAD, type InkSvg } from './svg.ts'
import { inkTools } from './tools.ts'

const hex = (c: readonly number[]) => '#' + c.map(n => n.toString(16).padStart(2, '0')).join('')
export const PENS = INKS.map(hex)
export const MARKERS = HIGHLIGHTS.map(hex)
export const WIDTHS = [2, 3.5, 6]
const BROAD = 18
/** Below writing with a place of its own there is always room for the next line while somebody writes. */
const ROOM = 64

interface Shown extends InkLine { path: string; drawing: Drawing | undefined }
interface Value { column: number; size: number; writing: boolean; shown: Shown[]; deco: DecorationSet; hidden: DecorationSet }
const measured = StateEffect.define<{ column: number; size: number }>()
const inkChanged = StateEffect.define<null>()

class InkWidget extends WidgetType {
  ink: Shown
  scale: number
  /** It is as high as the writing. */
  room: number
  constructor(ink: Shown, scale: number, room: number) { super(); this.ink = ink; this.scale = scale; this.room = room }
  override eq(o: InkWidget) { return o.ink.path === this.ink.path && o.ink.drawing === this.ink.drawing && o.scale === this.scale && o.room === this.room }
  override get estimatedHeight() { return 0 }
  toDOM() {
    const box = document.createElement('div')
    box.className = 'ink-line'
    box.append(emptySvg())
    this.#fill(box)
    return box
  }
  override updateDOM(box: HTMLElement) { if (box.dataset.path !== this.ink.path) return false; this.#fill(box); return true }
  #fill(box: HTMLElement) {
    const { path, drawing } = this.ink
    box.dataset.path = path
    const svg = box.firstElementChild as InkSvg
    svg.style.left = -PAD * this.scale + 'px'
    if (drawing) drawInto(svg, drawing, this.scale)
  }
  override ignoreEvent() { return true }
}

function build(state: EditorState, v: Pick<Value, 'column' | 'size' | 'writing'>): Value {
  const host = state.facet(linkHost)?.ink
  const shown: Shown[] = []
  const deco: Range<Decoration>[] = []
  const hidden: Range<Decoration>[] = []
  const held = new Set<number>()
  for (const line of host ? findInk(state.doc) : []) {
    const path = host!.store.find(line.target, host!.note)
    const drawing = path && host!.store.drawing(path, host!.note)
    // It shows as an ordinary picture, or as a link to a file that is missing.
    if (!path || drawing === null) continue
    const one: Shown = { ...line, path, drawing: drawing || undefined }
    shown.push(one)
    const scale = drawing && v.column ? fitTo(drawing, v.column, v.size).scale : 1
    const replaced = Decoration.replace({ widget: new InkWidget(one, scale, v.writing ? ROOM : 8), block: true }).range(line.from, line.to)
    deco.push(replaced)
    hidden.push(replaced)
    if (drawing && drawing.page!.over && v.column && !held.has(line.anchor) && state.doc.lineAt(line.anchor).text.trim()) {
      held.add(line.anchor)
      const style = { width: '', setProperty(_: string, zoom: string) { this.zoom = zoom }, zoom: '' }
      holdText({ style: style as unknown as CSSStyleDeclaration }, drawing, v.column, v.size)
      deco.push(Decoration.line({ class: 'ink-held', attributes: { style: `width:${style.width};zoom:${style.zoom}` } }).range(line.anchor))
    }
  }
  return { ...v, shown, deco: Decoration.set(deco, true), hidden: Decoration.set(hidden, true) }
}

const field = StateField.define<Value>({
  create: state => build(state, { column: 0, size: 16, writing: false }),
  update(v, tr) {
    let next = v
    let again = tr.docChanged || tr.startState.facet(linkHost) !== tr.state.facet(linkHost)
    for (const e of tr.effects) {
      if (e.is(measured)) { next = { ...next, ...e.value }; again = true }
      if (e.is(inkChanged) || e.is(refreshLinks)) again = true
    }
    const writing = inkTools.get().on
    if (writing !== v.writing) { next = { ...next, writing }; again = true }
    return again ? build(tr.state, next) : v
  },
  provide: f => [EditorView.decorations.from(f, v => v.deco), EditorView.atomicRanges.of(view => view.state.field(f).hidden)],
})

type Doing = 'pen' | 'marker' | 'erase'
interface Now { id: number; doing: Doing; points: number[]; force: number[] | null }

const plugin = ViewPlugin.fromClass(class {
  view: EditorView
  live = emptySvg()
  now: Now | null = null
  fingers = new Map<number, number>()
  penDown = false
  last: { path: string; at: number } | null = null
  stops: (() => void)[] = []
  size: ResizeObserver | null = null

  constructor(view: EditorView) {
    this.view = view
    this.live.classList.add('ink-live')
    view.dom.append(this.live)
    const changed = () => { queueMicrotask(() => { if (this.stops.length) view.dispatch({ effects: inkChanged.of(null) }) }) }
    const store = view.state.facet(linkHost)?.ink?.store
    const on = <K extends keyof HTMLElementEventMap>(name: K, run: (e: HTMLElementEventMap[K]) => void) => {
      view.scrollDOM.addEventListener(name, run, { capture: true, passive: false })
      this.stops.push(() => view.scrollDOM.removeEventListener(name, run, { capture: true }))
    }
    if (store) this.stops.push(store.subscribe(changed))
    this.stops.push(inkTools.subscribe(() => { this.look(); changed() }))
    on('pointerdown', e => this.down(e))
    on('pointermove', e => this.move(e))
    on('pointerup', e => this.up(e))
    on('pointercancel', e => this.up(e))
    // A pen that comes near must not scroll. Fingers still do.
    on('pointerover', e => { if (e.pointerType === 'pen') this.near(true) })
    on('pointerleave', e => { if (e.pointerType === 'pen' && e.target === view.scrollDOM) this.near(false) })
    const hold = (e: TouchEvent) => { if (this.active && (this.penDown || inkTools.get().finger) && e.cancelable) e.preventDefault() }
    on('touchstart', hold)
    on('touchmove', hold)
    on('click', e => { if (this.active && (e as PointerEvent).pointerType !== 'touch' && !this.inTool(e.target)) { e.preventDefault(); e.stopPropagation() } })
    on('contextmenu', e => { if (this.active && this.penDown) e.preventDefault() })
    if (typeof ResizeObserver !== 'undefined') { this.size = new ResizeObserver(() => this.measure()); this.size.observe(view.contentDOM) }
    this.look()
    this.measure()
  }
  get ink() { return this.view.state.facet(linkHost)?.ink ?? null }
  get active() { return inkTools.get().on && !!this.ink }
  look() {
    const { on, tool, finger } = inkTools.get()
    this.view.dom.classList.toggle('ink-on', on && !!this.ink)
    this.view.dom.classList.toggle('ink-erase', on && tool === 'erase')
    this.view.dom.classList.toggle('ink-finger', on && finger)
    if (!on) this.near(false)
  }
  near(yes: boolean) { this.view.dom.classList.toggle('ink-near', yes && this.active) }
  /** Search and other panels are not in the page. */
  inTool(target: EventTarget | null) { return !(target instanceof Node && this.view.scrollDOM.contains(target)) }

  // ---- Where things are ----
  update(u: ViewUpdate) {
    if (u.transactions.some(tr => tr.isUserEvent('input') || tr.isUserEvent('delete')) && this.ink) this.ink.store.typed = true
    if (u.docChanged || u.geometryChanged || u.viewportChanged || u.startState.field(field) !== u.state.field(field)) this.measure()
  }
  sheet() {
    const { contentDOM } = this.view
    const look = getComputedStyle(contentDOM)
    const [left, right] = [parseFloat(look.paddingLeft), parseFloat(look.paddingRight)]
    return { left: contentDOM.getBoundingClientRect().left + left, column: contentDOM.clientWidth - left - right, size: parseFloat(look.fontSize) }
  }
  /** Puts each page of writing to its line, and gives it room if it has a place of its own. */
  measure() {
    this.view.requestMeasure({
      key: this,
      read: view => {
        const v = view.state.field(field)
        const { column, size } = this.sheet()
        const places = [...view.contentDOM.querySelectorAll<HTMLElement>(':scope > .ink-line')].flatMap(dom => {
          const ink = v.shown.find(s => s.path === dom.dataset.path)
          if (!ink?.drawing) return []
          const above = view.lineBlockAt(ink.from).top - view.lineBlockAt(ink.anchor).top
          const { scale } = fitTo(ink.drawing, column, size)
          const { page } = ink.drawing
          const top = above + page!.top * scale
          const height = page!.over || !ink.drawing.strokes.length ? 0 : Math.max(0, heightOf(ink.drawing) * scale - top + (v.writing ? ROOM : 8))
          return [{ dom, top, height }]
        })
        return { column, size, places, v }
      },
      write: ({ column, size, places, v }, view) => {
        for (const { dom, top, height } of places) {
          ;(dom.firstElementChild as SVGElement).style.top = -top + 'px'
          if (Math.abs(parseFloat(dom.style.height || '0') - height) > 0.5) { dom.style.height = height + 'px'; view.requestMeasure() }
        }
        if (column > 0 && (Math.abs(v.column - column) > 0.5 || v.size !== size)) queueMicrotask(() => { if (this.stops.length) view.dispatch({ effects: measured.of({ column, size }) }) })
      },
    })
  }

  // ---- The pen ----
  start(e: PointerEvent, doing: Doing) {
    const { press } = inkTools.get()
    this.now = { id: e.pointerId, doing, points: [e.clientX, e.clientY], force: e.pointerType === 'pen' && press && doing === 'pen' ? [forceOf(e.pressure)] : null }
    try { this.view.scrollDOM.setPointerCapture(e.pointerId) } catch { /* it is gone already */ }
    if (doing === 'erase') { this.ink!.store.begin(); this.rub(e) } else this.trace()
  }
  down(e: PointerEvent) {
    if (!this.active || this.inTool(e.target) || (e.pointerType === 'mouse' && e.button !== 0)) return
    const { tool, finger } = inkTools.get()
    if (e.pointerType === 'touch') {
      // The hand comes down while the pen writes.
      if (this.penDown) { e.preventDefault(); e.stopPropagation(); return }
      if (!finger) return
      e.preventDefault()
      e.stopPropagation()
      this.fingers.set(e.pointerId, e.clientY)
      // Two fingers scroll, so what one of them has begun was not meant.
      if (this.fingers.size > 1) { this.stop(); return }
    } else {
      // A click on the bar for scrolling.
      if (e.pointerType === 'mouse' && e.clientX > this.view.scrollDOM.getBoundingClientRect().left + this.view.scrollDOM.clientWidth) return
      e.preventDefault()
      e.stopPropagation()
      if (e.pointerType === 'pen') { this.penDown = true; this.fingers.clear() }
    }
    if (!this.now) this.start(e, e.pointerType === 'pen' && (e.buttons & 32) > 0 ? 'erase' : tool)
  }
  move(e: PointerEvent) {
    const finger = this.fingers.get(e.pointerId)
    if (finger !== undefined) {
      this.fingers.set(e.pointerId, e.clientY)
      if (this.fingers.size > 1) this.view.scrollDOM.scrollBy(0, (finger - e.clientY) / this.fingers.size)
    }
    const { now } = this
    if (now?.id !== e.pointerId) return
    e.preventDefault()
    e.stopPropagation()
    const all = e.getCoalescedEvents?.() ?? []
    for (const p of all.length ? all : [e]) {
      if (Math.hypot(p.clientX - now.points.at(-2)!, p.clientY - now.points.at(-1)!) < 0.4) continue
      now.points.push(p.clientX, p.clientY)
      // Evened out, because pens tremble. Some say 0 in between.
      if (now.force) now.force.push(p.pressure ? now.force.at(-1)! * 0.6 + forceOf(p.pressure) * 0.4 : now.force.at(-1)!)
      if (now.doing === 'erase') this.rub(p)
    }
    if (now.doing !== 'erase') this.trace()
  }
  up(e: PointerEvent) {
    this.fingers.delete(e.pointerId)
    if (e.pointerType === 'pen') this.penDown = false
    const { now } = this
    if (now?.id !== e.pointerId) return
    e.preventDefault()
    e.stopPropagation()
    this.now = null
    this.trace()
    if (now.doing === 'erase') this.ink!.store.end()
    else if (e.type !== 'pointercancel') this.add(now)
  }
  stop() {
    if (this.now?.doing === 'erase') this.ink?.store.end()
    this.now = null
    this.trace()
  }
  pen(doing: Doing) {
    const { ink, light, width } = inkTools.get()
    return doing === 'marker' ? { color: MARKERS[light]!, width: BROAD, marker: true } : { color: PENS[ink]!, width: WIDTHS[width]!, marker: false }
  }
  /** What is seen while the pen is down. */
  trace() {
    const { now } = this
    if (!now || now.doing === 'erase') { this.live.replaceChildren(); return }
    const { left, top } = this.view.dom.getBoundingClientRect()
    const pen = this.pen(now.doing)
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g')
    g.setAttribute('stroke', colorOf(pen.color))
    if (pen.marker) g.setAttribute('class', 'ink-marker')
    for (const p of partsOf({ ...pen, points: now.points.map((n, i) => round(n - (i % 2 ? top : left))), ...(now.force && { force: now.force }) })) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
      path.setAttribute('d', p.d)
      path.setAttribute('stroke-width', String(p.width))
      g.append(path)
    }
    this.live.replaceChildren(g)
  }
  /** From the screen to the paper of a page of writing. */
  paper(ink: Shown, d: Drawing) {
    const { left, column, size } = this.sheet()
    const { scale } = fitTo(d, column, size)
    const top = this.view.documentTop + this.view.lineBlockAt(ink.anchor).top
    return { scale, x: (n: number) => (n - left) / scale + PAD, y: (n: number) => (n - top) / scale + d.page!.top }
  }
  rub(e: { clientX: number; clientY: number; pointerType: string }) {
    const { store } = this.ink!
    for (const s of this.view.state.field(field).shown) {
      const d = s.drawing && store.drawing(s.path, this.ink!.note)
      if (!d) continue
      const to = this.paper(s, d)
      const strokes = erased(d.strokes, to.x(e.clientX), to.y(e.clientY), (e.pointerType === 'touch' ? 12 : 6) / to.scale)
      if (strokes !== d.strokes) store.change(s.path, { ...d, strokes })
    }
  }
  /** Which writing the new stroke belongs to. Null for none that is there. */
  pageAt(y: number, points: readonly number[]): Shown | null {
    const { view } = this
    const { shown } = view.state.field(field)
    // Letters of one word stay together, also where they reach into the next line.
    const before = this.last && Date.now() - this.last.at < 1500 ? shown.find(s => s.path === this.last!.path) : null
    if (before?.drawing?.strokes.length) {
      const to = this.paper(before, before.drawing)
      const [a, b, c, d] = edges(before.drawing.strokes.at(-1)!)
      const [px, py] = [to.x(points[0]!), to.y(points[1]!)]
      if (px > a - 60 && px < c + 60 && py > b - 30 && py < d + 30) return before
    }
    const pos = view.elementAtHeight(y - view.documentTop).from
    const line = view.state.doc.lineAt(pos)
    return shown.find(s => s.from === line.from) ?? shown.findLast(s => s.anchor === line.from) ?? null
  }
  add(now: Now) {
    const { view } = this
    const { store, note } = this.ink!
    const pen = this.pen(now.doing)
    const stroke = (x: (n: number) => number, y: (n: number) => number, scale: number, wide: number): Stroke => {
      const points = now.points.map((n, i) => (i % 2 ? round(y(n)) : round(Math.max(1, Math.min(wide - 1, x(n))))))
      const width = Math.max(0.5, Math.round((pen.width / scale) * 10) / 10)
      return { ...pen, width, ...(now.force ? simplePen(points, now.force, width) : { points: simple(points, 0.35) }) }
    }
    /** Above the paper there is nothing, so it gets longer at the top. */
    const joined = (d: Drawing, s: Stroke): Drawing => {
      const over = Math.floor(edges(s)[1])
      const by = over < 0 ? 40 - over : 0
      const down = (x: Stroke) => (by ? { ...x, points: x.points.map((n, i) => (i % 2 ? round(n + by) : n)) } : x)
      return { ...d, strokes: [...d.strokes.map(down), down(s)], page: { ...d.page!, top: d.page!.top + by } }
    }
    const [, y] = now.points as [number, number]
    const there = this.pageAt(y, now.points)
    if (there) {
      const d = store.drawing(there.path, note)
      // It is still loading.
      if (!d) return
      const to = this.paper(there, d)
      store.change(there.path, joined(d, stroke(to.x, to.y, to.scale, d.width)))
      this.last = { path: there.path, at: Date.now() }
      return
    }
    const made = store.create(note)
    if (!made) return
    const { left, column, size } = this.sheet()
    const height = y - view.documentTop
    const below = height > view.lineBlockAt(view.state.doc.length).bottom
    const line = view.state.doc.lineAt(view.elementAtHeight(height).from)
    const place = placeFor(view.state, line, below, made.link)
    // A line that is only made now begins where the last one ends.
    const block = view.lineBlockAt(place.anchor)
    const top = view.documentTop + (place.anchorAfter === place.anchor ? block.top : block.bottom)
    const empty: Drawing = { width: Math.round(column) + 2 * PAD, paper: 'blank', strokes: [], page: { size, top: 0, over: place.over } }
    store.change(made.path, joined(empty, stroke(n => n - left + PAD, n => n - top, 1, empty.width)), empty)
    // Not a step of its own for Ctrl+Z, because the stroke is one.
    view.dispatch({ changes: place.change!, annotations: noHistory })
    this.last = { path: made.path, at: Date.now() }
  }
  destroy() {
    for (const stop of this.stops) stop()
    this.stops = []
    this.size?.disconnect()
    this.live.remove()
    this.view.dom.classList.remove('ink-on', 'ink-erase', 'ink-finger', 'ink-near')
  }
})
const noHistory = Transaction.addToHistory.of(false)

export const inkOnPage = [field, plugin, keepInk, moveWithInk]
