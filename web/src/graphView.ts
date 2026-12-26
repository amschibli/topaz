import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationNodeDatum } from 'd3-force'
import { COLORS, type Groups } from './graphColors.ts'
import { placeLabels, wrapLabel, type Dot, type Label, type Side } from './graphLabels.ts'
import { nameOf } from './links.ts'
import { fold } from './search.ts'

interface Camera { scale: number; x: number; y: number }
/** Where everything was in the last picture, so that a change in the notes does not turn it all around. */
export interface Kept { center: string | null; places: Map<string, [x: number, y: number]>; camera: Camera | null }
export const nothingKept = (): Kept => ({ center: null, places: new Map(), camera: null })

interface Node extends SimulationNodeDatum {
  id: string
  /** Is only linked to, but not written yet. */
  missing: boolean
  folded: string
  /** How many links it has. */
  degree: number
  size: number
  /** A number of the palette, -1 for gray, -2 if it is missing. */
  color: number
  /** The place on the screen in the last picture. */
  dot: Dot
  /** How visible the dot and its name are, from 0 to 1. Both change little by little. */
  light: number
  named: number
  side: Side
  label: Label | null
  whole: Label | null
  /** Makes each note float in its own way. */
  phase: number
}
interface Edge { source: Node; target: Node }

interface Options {
  nodes: string[]
  edges: [string, string][]
  center: string | null
  exists: (id: string) => boolean
  /** Shows only the finished picture, and nothing that glides or fades. */
  calm: boolean
  floating: boolean
  kept: Kept
  onOpen: (path: string) => void
}
export interface GraphView {
  setGroups(groups: Groups): void
  /** Picks out the notes with this in their name, and of this group. */
  setWanted(text: string, group: number | null): void
  /** After a change of the colors or the font. */
  restyle(): void
  stop(): void
}

const MANY = 1500
const TICK = 1000 / 60
const DIM = 0.15
const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v))
const phaseOf = (id: string) => { let h = 7; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 6283; return h / 1000 }

/** Draws the graph and keeps it moving until `stop`. */
export function showGraph(el: HTMLCanvasElement, o: Options): GraphView {
  const { kept, center, calm } = o
  const ctx = el.getContext('2d')!
  const nodes: Node[] = o.nodes.map(id => {
    const place = kept.places.get(id)
    return { id, missing: !o.exists(id), folded: fold(id), degree: 0, size: 0, color: -1, dot: { x: 0, y: 0, r: 0 }, light: 1, named: 0, side: 'below', label: null, whole: null, phase: phaseOf(id), ...(place && { x: place[0], y: place[1] }) }
  })
  const byId = new Map(nodes.map(n => [n.id, n]))
  const edges: Edge[] = o.edges.map(([a, b]) => ({ source: byId.get(a)!, target: byId.get(b)! }))
  const linked = new Map<Node, Set<Node>>(nodes.map(n => [n, new Set()]))
  for (const { source, target } of edges) { linked.get(source)!.add(target); linked.get(target)!.add(source) }
  for (const n of nodes) { n.degree = linked.get(n)!.size; n.size = 5 + Math.min(11, Math.sqrt(n.degree) * 2.2) }
  const byDegree = [...nodes].sort((a, b) => b.degree - a.degree)
  /** Those that have a name from any distance. */
  const hubs = new Set(byDegree.slice(0, 12))
  const known = nodes.filter(n => n.x !== undefined).length
  // A new note starts next to one it is linked with.
  for (const n of nodes) {
    const friend = n.x === undefined && [...linked.get(n)!].find(f => kept.places.has(f.id))
    if (friend) { n.x = friend.x! + 30 * Math.cos(n.phase); n.y = friend.y! + 30 * Math.sin(n.phase) }
  }

  let [width, height, ratio] = [0, 0, 1]
  const camera: Camera = { scale: 1, x: 0, y: 0 }
  /** Where the view glides to. */
  const aim: Camera = { ...camera }
  /** Once the view was changed by hand, it stays as it is. Before that, everything is kept in sight. */
  let moved = false
  if (kept.camera && kept.center === center) { Object.assign(camera, kept.camera); Object.assign(aim, kept.camera); moved = true }

  // ---- Movement ----
  const pullX = forceX<Node>(0)
  const pullY = forceY<Node>(0)
  const sim = forceSimulation<Node>(nodes)
    .force('link', forceLink<Node, Edge>(edges).distance(80).strength(e => 0.7 / Math.sqrt(Math.min(e.source.degree, e.target.degree))))
    .force('charge', forceManyBody<Node>().strength(-220).distanceMax(600))
    .force('collide', forceCollide<Node>(n => n.size + 16))
    // Keeps notes without links from drifting away.
    .force('x', pullX).force('y', pullY)
    .stop()
  // Each step takes long with thousands of notes, so there are fewer.
  if (nodes.length > MANY) sim.alphaDecay(1 - 0.001 ** (1 / 200))
  sim.alpha(!known ? 1 : kept.center !== center ? 0.6 : known === nodes.length ? 0.05 : 0.3)

  let held: Node | null = null
  let owed = 0
  const settling = () => held !== null || sim.alpha() >= sim.alphaMin()
  /** At least one note finds its place in here. `most` is the time it may take. */
  function run(steps: number, most: number) {
    const end = performance.now() + most
    while (steps-- > 0 && settling()) { sim.tick(); if (performance.now() > end) break }
  }
  function move(ms: number) {
    if (!settling()) return
    if (!held && (!ready || (nodes.length > MANY && sim.alpha() > 0.05))) return run(Infinity, 24)
    // As many steps as fit into the time that has passed, so that it is equally fast on every screen.
    owed += ms
    const steps = Math.round(owed / TICK)
    owed -= steps * TICK
    run(Math.min(3, steps), 24)
  }
  function fit() {
    if (!nodes.length || !width) return
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity]
    for (const n of nodes) { x0 = Math.min(x0, n.x!); x1 = Math.max(x1, n.x!); y0 = Math.min(y0, n.y!); y1 = Math.max(y1, n.y!) }
    const [side, edge] = [Math.min(90, width * 0.15), Math.min(56, height * 0.1)]
    aim.scale = Math.min(1.5, (width - 2 * side) / Math.max(x1 - x0, 1), (height - 2 * edge) / Math.max(y1 - y0, 1))
    aim.x = -((x0 + x1) / 2) * aim.scale
    aim.y = -((y0 + y1) / 2) * aim.scale
  }
  /** Comes closer to the goal, the more time has passed. */
  const towards = (v: number, goal: number, ms: number, near: number) => { const next = calm ? goal : v + (goal - v) * (1 - Math.exp(-passed / ms)); return Math.abs(goal - next) < near ? goal : next }
  function glide(): boolean {
    camera.scale = towards(camera.scale, aim.scale, 80, aim.scale / 2000)
    camera.x = towards(camera.x, aim.x, 80, 0.1)
    camera.y = towards(camera.y, aim.y, 80, 0.1)
    return camera.scale !== aim.scale || camera.x !== aim.x || camera.y !== aim.y
  }

  // ---- What is picked out ----
  let hovered: Node | null = null
  let groups: Groups = { names: [], of: () => -1 }
  let wanted = ''
  let only: number | null = null
  const lit = (n: Node) => (hovered ? n === hovered || linked.get(hovered)!.has(n) : (!wanted || n.folded.includes(wanted)) && (only === null || n.color === only))
  function light(): boolean {
    let changing = false
    for (const n of nodes) {
      const goal = lit(n) ? 1 : DIM
      if (n.light !== goal) { n.light = towards(n.light, goal, 90, 0.01); changing ||= n.light !== goal }
    }
    return changing
  }

  // ---- Drawing ----
  const colors = { text: '', muted: '', edge: '', accent: '', bg: '' }
  const palette: string[] = []
  const font = { size: 14, family: 'sans-serif' }
  const setFont = (zoomed: number) => { ctx.font = `500 ${font.size * zoomed}px ${font.family}` }
  const measure = (s: string) => ctx.measureText(s).width
  function readStyle() {
    const probe = document.createElement('span')
    el.after(probe)
    const style = getComputedStyle(probe)
    const color = (name: string) => { probe.style.color = `var(--${name})`; return style.color }
    for (const k of Object.keys(colors) as (keyof typeof colors)[]) colors[k] = color(k)
    for (let i = 0; i < COLORS; i++) palette[i] = color(`group-${i + 1}`)
    font.size = Math.max(13, parseFloat(style.fontSize) * 0.95)
    font.family = style.fontFamily
    probe.remove()
    for (const n of nodes) n.label = n.whole = null
  }
  const inView = (n: Node, by: number) => n.dot.x > -by && n.dot.x < width + by && n.dot.y > -by && n.dot.y < height + by
  const marked = (n: Node) => n === hovered || n.id === center

  /** How far the notes swing, from 0 to 1, how fast, and the time in their world. It stands still while one is pointed at, so that none slips away. */
  let [float, pace, clock] = [0, 1, 0]
  function draw(): boolean {
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, width, height)
    const { scale } = camera
    const [midX, midY] = [width / 2 + camera.x, height / 2 + camera.y]
    const sway = float * Math.min(4, 6 * scale)
    const grow = scale ** 0.65
    for (const n of nodes) {
      n.dot.x = midX + n.x! * scale + sway * Math.sin(clock / 1300 + n.phase)
      n.dot.y = midY + n.y! * scale + sway * Math.cos(clock / 1700 + n.phase * 1.7)
      n.dot.r = Math.max(1.5, n.size * grow)
    }
    drawLines()
    const colored = groups.names.length > 0
    for (const n of nodes) {
      if (!inView(n, n.dot.r + 6)) continue
      ctx.beginPath()
      ctx.arc(n.dot.x, n.dot.y, n.dot.r, 0, Math.PI * 2)
      // The lines end a little before the dot, also when it is faint.
      if (n.dot.r > 2.5) { ctx.globalAlpha = 1; ctx.fillStyle = ctx.strokeStyle = colors.bg; ctx.lineWidth = 3; ctx.stroke(); ctx.fill() }
      ctx.globalAlpha = n.light
      ctx.fillStyle = ctx.strokeStyle = !colored && (marked(n) || (wanted && lit(n))) ? colors.accent : palette[n.color] ?? colors.muted
      if (n.missing) { ctx.lineWidth = 1.5; ctx.stroke() } else ctx.fill()
      if (marked(n)) {
        ctx.globalAlpha = 1
        ctx.strokeStyle = colors.text
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.arc(n.dot.x, n.dot.y, n.dot.r + 4, 0, Math.PI * 2)
        ctx.stroke()
      }
    }
    const changing = drawNames()
    ctx.globalAlpha = 1
    return changing
  }

  /** Lines that look alike are drawn together. The key is the color and how visible they are, or -1 for those of the note under the pointer. */
  const strokes = new Map<number, number[]>()
  function drawLines() {
    for (const list of strokes.values()) list.length = 0
    for (const { source: a, target: b } of edges) {
      if ((a.dot.x < 0 && b.dot.x < 0) || (a.dot.y < 0 && b.dot.y < 0) || (a.dot.x > width && b.dot.x > width) || (a.dot.y > height && b.dot.y > height)) continue
      const color = a.color === b.color && a.color >= 0 ? a.color + 1 : 0
      const key = hovered && (a === hovered || b === hovered) ? -1 : color * 10 + Math.round(Math.min(a.light, b.light) * 8)
      let list = strokes.get(key)
      if (!list) strokes.set(key, (list = []))
      list.push(a.dot.x, a.dot.y, b.dot.x, b.dot.y)
    }
    const many = nodes.length > MANY
    for (const [key, list] of [...strokes].sort((a, b) => (a[0] < 0 ? 1 : b[0] < 0 ? -1 : a[0] - b[0]))) {
      const color = Math.floor(key / 10)
      ctx.globalAlpha = key < 0 ? 1 : ((key % 10) / 8) * (many ? 0.3 : 0.6)
      ctx.strokeStyle = key < 0 ? colors.accent : color ? palette[color - 1]! : colors.edge
      ctx.lineWidth = key < 0 ? 2 : many ? 0.7 : 1.2
      // One very long path is slow to draw.
      for (let i = 0; i < list.length; i += 1200) {
        ctx.beginPath()
        for (let k = i; k < Math.min(list.length, i + 1200); k += 4) { ctx.moveTo(list[k]!, list[k + 1]!); ctx.lineTo(list[k + 2]!, list[k + 3]!) }
        ctx.stroke()
      }
    }
  }

  /**
   * The names lie on top, with a rim in the color of the page so that no line runs through them. Those with the most links come
   * first. From far away only they have a name, and the closer one comes, the more there are.
   */
  function drawNames(): boolean {
    const zoomed = clamp(camera.scale ** 0.25, 1, 1.25)
    const line = font.size * 1.2 * zoomed
    setFont(1)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    ctx.lineJoin = 'round'
    const labelOf = (n: Node) => (marked(n) ? (n.whole ??= wrapLabel(nameOf(n.id), 260, 4, measure)) : (n.label ??= wrapLabel(nameOf(n.id), 150, 2, measure)))
    const gapOf = (n: Node) => (marked(n) ? 8 : 4)
    const all = nodes.length <= 60 || hovered !== null || wanted !== '' || only !== null
    const large = (n: Node) => n.dot.r >= (n.named ? 5.8 : 6.2)
    const near = byDegree.filter(n => inView(n, 100) && (n.id === center || lit(n)) && (all || marked(n) || large(n) || hubs.has(n)))
    const list = [...near.filter(marked), ...near.filter(n => !marked(n))]
    const sides = placeLabels(list.map(n => {
      const l = labelOf(n)
      return { dot: n.dot, gap: gapOf(n), width: l.width * zoomed, height: l.lines.length * line, was: n.named > 0.1 ? n.side : null, must: marked(n) }
    }), near.slice(0, 300).map(n => n.dot), width, height)
    const room = new Set<Node>()
    list.forEach((n, i) => { const side = sides[i]; if (side) { room.add(n); n.side = side } })
    const drawn = nodes.filter(n => n.named > 0 || room.has(n)).map(n => [n, labelOf(n)] as const)
    setFont(zoomed)
    let changing = false
    for (const [n, label] of drawn) {
      const goal = room.has(n) ? 1 : 0
      n.named = towards(n.named, goal, 110, 0.02)
      changing ||= n.named !== goal
      if (!n.named) continue
      const { x, y, r } = n.dot
      const top = n.side === 'below' ? y + r + gapOf(n) : y - r - gapOf(n) - label.lines.length * line
      ctx.globalAlpha = n.named
      ctx.strokeStyle = colors.bg
      ctx.lineWidth = 5
      label.lines.forEach((s, i) => ctx.strokeText(s, x, top + i * line))
      ctx.fillStyle = colors.text
      label.lines.forEach((s, i) => ctx.fillText(s, x, top + i * line))
    }
    return changing
  }

  // ---- One picture after the other ----
  let ready = !calm
  let seen = false
  let frame = 0
  let [last, passed] = [0, TICK]
  /** Something other than the floating is going on. */
  let busy = true
  /** How long a picture takes. If it is much, floating would only make the device warm. */
  let cost = 0
  const next = () => { frame ||= requestAnimationFrame(show) }
  const wake = () => { busy = true; next() }
  function show(time: number) {
    frame = 0
    // Floating is slow, so half of the pictures are enough.
    if (!busy && time - last < 30) return next()
    passed = last ? clamp(time - last, 1, 60) : TICK
    last = time
    move(passed)
    ready ||= !settling()
    if (!ready) return next()
    const start = performance.now()
    if (!moved) fit()
    if (!seen && width) { if (!moved) Object.assign(camera, aim); seen = true }
    const gliding = glide()
    const changing = light()
    const floats = o.floating && !calm && nodes.length <= MANY && cost < 12
    const still = hovered || pointers.size ? 0 : 1
    float = towards(float, floats ? 1 : 0, 500, 0.01)
    pace = towards(pace, still, 120, 0.01)
    clock += passed * pace
    const naming = draw()
    cost = cost * 0.95 + (performance.now() - start) * 0.05
    busy = settling() || gliding || changing || naming || (float !== 1 && floats) || (float !== 0 && !floats) || pace !== still
    if (busy || (float && pace)) next()
    else last = 0
  }

  const resize = new ResizeObserver(([entry]) => {
    const box = el.getBoundingClientRect()
    const exact = entry?.devicePixelContentBoxSize?.[0]
    const dpr = devicePixelRatio || 1
    ;[width, height] = [box.width, box.height]
    // Exactly as many dots as the screen has there. Anything else makes the text blurry.
    const dots = (given: number | undefined, size: number) => (given !== undefined && Math.abs(given - size * dpr) < 1.5 ? given : Math.round(size * dpr))
    el.width = dots(exact?.inlineSize, width)
    el.height = dots(exact?.blockSize, height)
    ratio = width ? el.width / width : dpr
    shape()
    if (!width || !ready || !seen) return wake()
    // The canvas is empty now, and would stay so until the next picture.
    if (!moved) { fit(); Object.assign(camera, aim) }
    draw()
    wake()
  })
  /** On a phone the notes spread out in the height, on a PC in the width. */
  function shape() {
    const tall = width ? clamp(height / width, 0.5, 2) : 1
    pullX.strength(0.05 * tall)
    pullY.strength(0.05 / tall)
  }
  ;({ width, height } = el.getBoundingClientRect())
  shape()
  // The first moments are wild and nothing to look at.
  if (!known && !calm) run(40, 60)
  try { resize.observe(el, { box: 'device-pixel-content-box' }) } catch { resize.observe(el) }

  // ---- Mouse and fingers ----
  const at = (e: { clientX: number; clientY: number }) => { const b = el.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top] as const }
  const slack = (e: PointerEvent) => (e.pointerType === 'mouse' ? 5 : 16)
  function find(x: number, y: number, by: number): Node | null {
    let best: Node | null = null
    let distance = by
    for (const n of nodes) {
      const d = Math.hypot(n.dot.x - x, n.dot.y - y) - n.dot.r
      if (d < distance) { best = n; distance = d }
    }
    return best
  }
  /** A part of the graph always stays in sight. */
  function stay() {
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity]
    for (const n of nodes) { x0 = Math.min(x0, n.x!); x1 = Math.max(x1, n.x!); y0 = Math.min(y0, n.y!); y1 = Math.max(y1, n.y!) }
    if (x0 > x1) return
    const [w, h] = [width * 0.3, height * 0.3]
    aim.x = clamp(aim.x, -w - x1 * aim.scale, w - x0 * aim.scale)
    aim.y = clamp(aim.y, -h - y1 * aim.scale, h - y0 * aim.scale)
  }
  function zoom(x: number, y: number, factor: number, atOnce: boolean) {
    const scale = clamp(aim.scale * factor, 0.05, 6)
    const [cx, cy] = [x - width / 2, y - height / 2]
    aim.x = cx - ((cx - aim.x) * scale) / aim.scale
    aim.y = cy - ((cy - aim.y) * scale) / aim.scale
    aim.scale = scale
    stay()
    if (atOnce) Object.assign(camera, aim)
    moved = true
    wake()
  }
  /** The one that is pointed at already has a little more room, so that it is not lost by a tremble. */
  const under = (e: PointerEvent) => {
    const [x, y] = at(e)
    return hovered && Math.hypot(hovered.dot.x - x, hovered.dot.y - y) - hovered.dot.r < slack(e) + 5 ? hovered : find(x, y, slack(e))
  }
  const hover = (n: Node | null) => { if (n !== hovered) { hovered = n; wake() } }
  const pointers = new Map<number, readonly [number, number]>()
  let dragged = 0
  let grabbed: { node: Node; dx: number; dy: number } | null = null
  function letGo() {
    grabbed = null
    if (!held) return
    held.fx = held.fy = null
    held = null
    sim.alphaTarget(0)
    if (calm) sim.alpha(0)
    wake()
  }
  const down = (e: PointerEvent) => {
    if (e.button) return
    el.setPointerCapture(e.pointerId)
    const [x, y] = at(e)
    if (!pointers.size) {
      dragged = 0
      const node = under(e)
      grabbed = node && { node, dx: width / 2 + camera.x + node.x! * camera.scale - x, dy: height / 2 + camera.y + node.y! * camera.scale - y }
    } else letGo()
    pointers.set(e.pointerId, [x, y])
  }
  const go = (e: PointerEvent) => {
    const now = at(e)
    const before = pointers.get(e.pointerId)
    if (!before) {
      if (e.pointerType !== 'mouse') return
      const n = under(e)
      hover(n)
      el.style.cursor = n ? 'pointer' : ''
      return
    }
    dragged += Math.hypot(now[0] - before[0], now[1] - before[1])
    if (pointers.size === 2) {
      const other = [...pointers].find(([id]) => id !== e.pointerId)![1]
      const length = (p: readonly [number, number]) => Math.max(1, Math.hypot(p[0] - other[0], p[1] - other[1]))
      zoom((now[0] + other[0]) / 2, (now[1] + other[1]) / 2, length(now) / length(before), true)
    } else if (dragged > CLICK) {
      el.style.cursor = 'grabbing'
      moved = true
      if (grabbed) {
        // The others follow, because they hang on it.
        if (!held) { held = grabbed.node; hover(held); sim.alphaTarget(0.25).alpha(Math.max(sim.alpha(), 0.25)) }
        held.fx = (now[0] + grabbed.dx - width / 2 - camera.x) / camera.scale
        held.fy = (now[1] + grabbed.dy - height / 2 - camera.y) / camera.scale
      } else {
        aim.x += now[0] - before[0]
        aim.y += now[1] - before[1]
        stay()
        Object.assign(camera, aim)
      }
      wake()
    }
    pointers.set(e.pointerId, now)
  }
  const up = (e: PointerEvent) => {
    const single = pointers.size === 1
    const node = grabbed?.node
    if (!pointers.delete(e.pointerId)) return
    letGo()
    if (e.pointerType !== 'mouse') hover(null)
    el.style.cursor = hovered ? 'pointer' : ''
    if (e.type === 'pointerup' && single && dragged <= CLICK && node && !node.missing) o.onOpen(node.id)
    wake()
  }
  const leave = () => { if (!pointers.size) hover(null) }
  const wheel = (e: WheelEvent) => { e.preventDefault(); zoom(...at(e), Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015)), false) }
  /** Everything into sight again. */
  const all = (e: MouseEvent) => { if (!hovered && !find(...at(e), 5)) { moved = false; wake() } }
  const off = new AbortController()
  const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void) => el.addEventListener(type, fn, { signal: off.signal, passive: false })
  on('pointerdown', down)
  on('pointermove', go)
  on('pointerup', up)
  on('pointercancel', up)
  on('pointerleave', leave)
  on('wheel', wheel)
  on('dblclick', all)

  readStyle()
  const restyle = () => { if (!off.signal.aborted) { readStyle(); wake() } }
  void document.fonts?.ready.then(restyle)
  return {
    setGroups(g) { groups = g; for (const n of nodes) n.color = n.missing ? -2 : g.of(n.id); wake() },
    setWanted(text, group) { wanted = text; only = group; wake() },
    restyle,
    stop() {
      off.abort()
      cancelAnimationFrame(frame)
      frame = -1
      resize.disconnect()
      kept.center = center
      kept.camera = moved ? { ...aim } : null
      for (const n of nodes) kept.places.set(n.id, [n.x!, n.y!])
      el.style.cursor = ''
    },
  }
}
/** Up to this many pixels it was a click and not a movement. */
const CLICK = 6
