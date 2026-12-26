/** Reads a PowerPoint file: where everything is on a slide, its texts, pictures, tables, simple shapes and notes. Movement and effects are left out. */
import { attr, BULLETS, chosen, counted, inside, joined, kid, kids, num, on, Package, refOf, safeLink, textOf, type Block, type Cell, type Paragraph, type Relation, type Run } from './package.ts'
import { tex } from './math.ts'

/** Everything in pixels of the slide, which is then shown in any size. */
export interface Box {
  x: number; y: number; w: number; h: number
  turn?: number
  fill?: string
  line?: { color: string; width: number }
  shape: 'box' | 'round' | 'ellipse' | { /** Points for clip-path, in percent. */ cut: string } | { /** A drawn line or shape as SVG. */ path: string; w: number; h: number; ends?: [boolean, boolean] }
  blocks: Block[]
  anchor: 'start' | 'center' | 'end'
  pad: [left: number, top: number, right: number, bottom: number]
  picture?: string
  crop?: [left: number, top: number, right: number, bottom: number]
  /** The text does not wrap. */
  wide?: boolean
  /** From the design of all slides, so its text says nothing about this one. */
  quiet?: boolean
}
export interface Slide { title: string; hidden: boolean; back: string; backPicture?: string; boxes: Box[]; notes: Block[] }
export interface SlideFile { width: number; height: number; slides: Slide[] }

const PIXEL = 9525
const px = (s: string | null, otherwise = 0) => (num(s) ?? otherwise) / PIXEL
/** Sizes of letters are in hundredths of a point. */
const letters = (s: string | null) => { const n = num(s); return n === null ? null : n / 75 }

// ---- Colors ----

type Rgb = [number, number, number]
type Theme = { colors: Map<string, string>; fonts: Map<string, string>; fills: Element[] }
const hex = (s: string | null): Rgb | null => (s && /^[\da-f]{6}$/i.test(s) ? [0, 2, 4].map(i => parseInt(s.slice(i, i + 2), 16)) as Rgb : null)
const NAMED: Record<string, string> = { black: '000000', white: 'ffffff', red: 'ff0000', green: '008000', blue: '0000ff', yellow: 'ffff00', orange: 'ffa500', gray: '808080', grey: '808080', ltGray: 'd3d3d3', dkGray: 'a9a9a9', dkBlue: '00008b', dkRed: '8b0000', dkGreen: '006400', ltBlue: 'add8e6', purple: '800080', cyan: '00ffff', magenta: 'ff00ff' }
function toHsl([r, g, b]: Rgb): [number, number, number] {
  const [R, G, B] = [r / 255, g / 255, b / 255]
  const [max, min] = [Math.max(R, G, B), Math.min(R, G, B)]
  const l = (max + min) / 2
  const d = max - min
  if (!d) return [0, 0, l]
  const h = max === R ? ((G - B) / d + 6) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4
  return [h * 60, d / (1 - Math.abs(2 * l - 1)), l]
}
function toRgb(h: number, s: number, l: number): Rgb {
  const f = (n: number) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))) }
  return [f(0), f(8), f(4)]
}
const within = (n: number) => Math.max(0, Math.min(1, n))

class Look {
  theme: Theme
  map: Map<string, string>
  constructor(theme: Theme, map: Map<string, string>) { this.theme = theme; this.map = map }
  /** The color inside of a fill, or null. `own` is what "the color of the shape" means here. */
  color(of: Element | null, own?: string): string | null {
    const c = kids(of).find(e => /Clr$/.test(e.localName))
    if (!c) return null
    const val = attr(c, 'val')
    let rgb: Rgb | null = null
    if (c.localName === 'srgbClr') rgb = hex(val)
    else if (c.localName === 'sysClr') rgb = hex(attr(c, 'lastClr'))
    else if (c.localName === 'prstClr') rgb = hex(NAMED[val ?? ''] ?? null)
    else if (c.localName === 'schemeClr') { if (val === 'phClr') return own ?? null; rgb = hex(this.theme.colors.get(this.map.get(val ?? '') ?? val ?? '') ?? null) }
    if (!rgb) return null
    let alpha = 1
    for (const m of kids(c)) {
      const by = (num(attr(m, 'val')) ?? 0) / 100_000
      if (m.localName === 'alpha') alpha = within(by)
      else if (m.localName === 'shade') rgb = rgb.map(x => Math.round(x * by)) as Rgb
      else if (m.localName === 'tint') rgb = rgb.map(x => Math.round(255 - (255 - x) * by)) as Rgb
      else if (m.localName === 'lumMod' || m.localName === 'lumOff') { const [h, s, l] = toHsl(rgb); rgb = toRgb(h, s, within(m.localName === 'lumMod' ? l * by : l + by)) }
    }
    return alpha < 1 ? `rgb(${rgb.join(' ')} / ${alpha})` : `rgb(${rgb.join(' ')})`
  }
  /** As CSS for a background. Null if nothing is said, and '' if there is none. */
  fill(props: Element | null, own?: string): string | null {
    const f = kids(props).find(e => /^(solidFill|gradFill|noFill|pattFill|blipFill|grpFill)$/.test(e.localName)) ?? (props && /Fill$/.test(props.localName) ? props : null)
    if (!f) return null
    if (f.localName === 'solidFill') return this.color(f, own) ?? ''
    if (f.localName === 'pattFill') return this.color(kid(f, 'bgClr')) ?? ''
    if (f.localName === 'gradFill') {
      const stops = kids(kid(f, 'gsLst'), 'gs').flatMap(s => { const c = this.color(s, own); return c ? [{ at: (num(attr(s, 'pos')) ?? 0) / 1000, c }] : [] }).sort((a, b) => a.at - b.at)
      if (stops.length < 2) return stops[0]?.c ?? ''
      return `linear-gradient(${Math.round((num(attr(kid(f, 'lin'), 'ang')) ?? 0) / 60_000) + 90}deg, ${stops.map(s => `${s.c} ${s.at}%`).join(', ')})`
    }
    return ''
  }
  font(name: string | null): string | undefined { const n = name?.startsWith('+') ? this.theme.fonts.get(name.slice(1, 3)) : name; return n && /^[\p{L}\d _-]+$/u.test(n) ? n : undefined }
}

// ---- Shapes ----

const CUTS: Record<string, string> = {
  triangle: '50% 0, 100% 100%, 0 100%', rtTriangle: '0 0, 100% 100%, 0 100%', diamond: '50% 0, 100% 50%, 50% 100%, 0 50%', flowChartDecision: '50% 0, 100% 50%, 50% 100%, 0 50%', hexagon: '25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%', parallelogram: '20% 0, 100% 0, 80% 100%, 0 100%', trapezoid: '20% 0, 80% 0, 100% 100%, 0 100%',
  rightArrow: '0 25%, 65% 25%, 65% 0, 100% 50%, 65% 100%, 65% 75%, 0 75%', leftArrow: '100% 25%, 35% 25%, 35% 0, 0 50%, 35% 100%, 35% 75%, 100% 75%', downArrow: '25% 0, 25% 65%, 0 65%, 50% 100%, 100% 65%, 75% 65%, 75% 0', upArrow: '25% 100%, 25% 35%, 0 35%, 50% 0, 100% 35%, 75% 35%, 75% 100%', leftRightArrow: '0 50%, 20% 0, 20% 25%, 80% 25%, 80% 0, 100% 50%, 80% 100%, 80% 75%, 20% 75%, 20% 100%',
  homePlate: '0 0, 80% 0, 100% 50%, 80% 100%, 0 100%', chevron: '0 0, 80% 0, 100% 50%, 80% 100%, 0 100%, 20% 50%', pentagon: '50% 0, 100% 38%, 82% 100%, 18% 100%, 0 38%', star5: '50% 0, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%', plus: '35% 0, 65% 0, 65% 35%, 100% 35%, 100% 65%, 65% 65%, 65% 100%, 35% 100%, 35% 65%, 0 65%, 0 35%, 35% 35%',
}
const isLine = (name: string) => /^(line|straightConnector1|bentConnector\d|curvedConnector\d)$/.test(name)

/** A shape that someone drew. Null if its points are calculated, because that would be a language of its own. */
function drawn(geometry: Element | null): { path: string; w: number; h: number } | null {
  const paths = kids(kid(geometry, 'pathLst'), 'path')
  if (!paths.length) return null
  const [w, h] = [num(attr(paths[0], 'w')) ?? 0, num(attr(paths[0], 'h')) ?? 0]
  let out = ''
  for (const step of kids(paths[0])) {
    const pts = kids(step, 'pt').flatMap(p => [num(attr(p, 'x')), num(attr(p, 'y'))])
    if (pts.some(n => n === null) || step.localName === 'arcTo') return null
    out += ({ moveTo: 'M', lnTo: 'L', cubicBezTo: 'C', quadBezTo: 'Q', close: 'Z' }[step.localName] ?? '') + pts.join(' ')
  }
  return w && h && out ? { path: out, w, h } : null
}

// ---- Texts ----

/** Where the look of a text comes from, the closest first. */
type Styles = (Element | null)[]
const LEVELS = ['lvl1pPr', 'lvl2pPr', 'lvl3pPr', 'lvl4pPr', 'lvl5pPr', 'lvl6pPr', 'lvl7pPr', 'lvl8pPr', 'lvl9pPr']
interface Holder { type: string; idx: string | null; e: Element }

interface Sheet { name: string; root: Element; rels: Map<string, Relation> }
interface Family { look: Look; layout: Sheet | null; master: Sheet | null; styles: Element | null }

class Reader {
  #p: Package
  #defaults: Element | null
  #families = new Map<string, Family>()
  constructor(p: Package, defaults: Element | null) { this.#p = p; this.#defaults = defaults }

  sheet(name: string | null): Sheet | null { const root = name ? this.#p.xml(name) : null; return name && root ? { name, root, rels: this.#p.relations(name) } : null }
  #theme(name: string | null): Theme {
    const root = kid(name ? this.#p.xml(name) : null, 'themeElements')
    const colors = new Map(kids(kid(root, 'clrScheme')).map(c => [c.localName, attr(kid(c, 'srgbClr'), 'val') ?? attr(kid(c, 'sysClr'), 'lastClr') ?? '000000']))
    const fonts = new Map((['major', 'minor'] as const).map(f => [f.slice(0, 2).replace('ma', 'mj').replace('mi', 'mn'), attr(kid(root, 'fontScheme', f + 'Font', 'latin'), 'typeface') ?? '']))
    return { colors, fonts, fills: [...kids(kid(root, 'fmtScheme', 'fillStyleLst')), ...kids(kid(root, 'fmtScheme', 'bgFillStyleLst'))] }
  }
  /** The slide with what it is based on. */
  family(slide: Sheet): Family {
    const layout = this.sheet(this.#p.related(slide.name, 'slideLayout'))
    let f = this.#families.get(layout?.name ?? '')
    if (!f) {
      const master = this.sheet(layout && this.#p.related(layout.name, 'slideMaster'))
      const map = new Map([...kid(master?.root, 'clrMap')?.attributes ?? []].map(a => [a.localName, a.value]))
      this.#families.set(layout?.name ?? '', (f = { look: new Look(this.#theme(master && this.#p.related(master.name, 'theme')), map), layout, master, styles: kid(master?.root, 'txStyles') }))
    }
    const other = kid(slide.root, 'clrMapOvr', 'overrideClrMapping') ?? kid(f.layout?.root, 'clrMapOvr', 'overrideClrMapping')
    return other ? { ...f, look: new Look(f.look.theme, new Map([...other.attributes].map(a => [a.localName, a.value]))) } : f
  }
  static holder(e: Element): Holder | null {
    const ph = kid(kids(e).find(x => /^nv\w*Pr$/.test(x.localName)), 'nvPr', 'ph')
    return ph && { type: (attr(ph, 'type') ?? 'obj').replace('ctrTitle', 'title'), idx: attr(ph, 'idx'), e }
  }
  /** What a shape takes over from the layout and the master. */
  #above(h: Holder, f: Family): Element[] {
    const all = (s: Sheet | null) => kids(kid(s?.root, 'cSld', 'spTree')).flatMap(e => Reader.holder(e) ?? [])
    const [inLayout, inMaster] = [all(f.layout), all(f.master)]
    const first = (h.idx !== null && inLayout.find(x => x.idx === h.idx)) || inLayout.find(x => x.type === h.type) || null
    const type = first?.type ?? h.type
    const second = inMaster.find(x => x.type === type) ?? (/^(title|dt|ftr|sldNum)$/.test(type) ? undefined : inMaster.find(x => x.type === 'body'))
    return [first?.e, second?.e].filter(e => e !== undefined)
  }

  #paragraphs(body: Element | null, styles: Styles, rels: Map<string, Relation>, look: Look, color: string | undefined, scale: number): Block[] {
    const out: Paragraph[] = []
    const counters: number[] = []
    for (const p of kids(body, 'p')) {
      const props = kid(p, 'pPr')
      const lvl = Math.max(0, Math.min(8, num(attr(props, 'lvl')) ?? 0))
      const layers = [props, ...styles.map(s => kid(s, LEVELS[lvl]!) ?? null)].filter(e => e !== null)
      const get = (name: string) => { for (const l of layers) { const v = attr(l, name); if (v !== null) return v } return null }
      const child = (names: RegExp) => { for (const l of layers) { const c = kids(l).find(x => names.test(x.localName)); if (c) return c } return null }
      const looks = layers.map(l => kid(l, 'defRPr')).filter(e => e !== null)
      const runs: Run[] = []
      const add = (r: Element, text: string) => {
        const own = kid(r, 'rPr')
        const all = [own, ...looks].filter(e => e !== null)
        const of = (name: string) => { for (const l of all) { const v = attr(l, name); if (v !== null) return v } return null }
        const part = (name: string) => { for (const l of all) { const c = kid(l, name); if (c) return c } return null }
        const link = kid(own, 'hlinkClick')
        const href = safeLink(rels.get(refOf(link)))
        const base = num(of('baseline')) ?? 0
        const said = look.color(kid(own, 'solidFill')) ?? (href ? look.color(null) : null) ?? color ?? look.color(part('solidFill'))
        const font = look.font(attr(part('latin'), 'typeface'))
        runs.push({
          text: /^all$/.test(of('cap') ?? '') ? text.toUpperCase() : text, size: Math.round((letters(of('sz')) ?? 24) * scale * 10) / 10,
          ...said && { color: said }, ...font && { font }, ...href && { link: href },
          ...on1(of('b')) && { bold: true }, ...on1(of('i')) && { italic: true }, ...!href && (of('u') ?? 'none') !== 'none' && { under: true }, ...(of('strike') ?? 'noStrike') !== 'noStrike' && { strike: true },
          ...base > 0 ? { up: 'sup' as const } : base < 0 ? { up: 'sub' as const } : {},
        })
      }
      for (const c of kids(p).flatMap(chosen)) {
        if (c.localName === 'r' || c.localName === 'fld') add(c, kid(c, 't')?.textContent ?? '')
        else if (c.localName === 'br') add(c, '\n')
        else if (c.localName === 'm') for (const m of [...c.getElementsByTagName('*')].filter(x => x.localName === 'oMath')) runs.push({ text: tex(m), math: kid(c, 'oMathPara') ? 'block' : 'line', size: Math.round((letters(attr(looks[0] ?? null, 'sz')) ?? 24) * scale * 10) / 10 })
      }
      const filled = runs.some(r => r.text.trim())
      if (!filled) runs.splice(0, runs.length, ...out.length || kids(body, 'p').length > 1 ? [{ text: '', size: Math.round((letters(attr(kid(p, 'endParaRPr'), 'sz') ?? attr(looks[0] ?? null, 'sz')) ?? 24) * scale * 10) / 10 }] : [])
      const bullet = filled ? child(/^bu(None|Char|AutoNum|Blip)$/) : null
      let list: Paragraph['list']
      if (bullet?.localName === 'buAutoNum') {
        const type = attr(bullet, 'type') ?? 'arabicPeriod'
        counters.length = lvl + 1
        counters[lvl] = (counters[lvl] ?? (num(attr(bullet, 'startAt')) ?? 1) - 1) + 1
        const n = counted(counters[lvl], type)
        list = { depth: lvl, marker: /ParenBoth$/.test(type) ? `(${n})` : /ParenR$/.test(type) ? n + ')' : /Plain$/.test(type) ? n : n + '.' }
      } else {
        if (filled) counters.length = Math.min(counters.length, lvl)
        if (bullet?.localName === 'buChar' || bullet?.localName === 'buBlip') { const c = attr(bullet, 'char') ?? ''; list = { depth: lvl, marker: /^[-–—*→✓•◦▪»›o]$/u.test(c) && c !== 'o' ? c : BULLETS[lvl % 3]! } }
      }
      const algn = get('algn')
      const before = child(/^spcBef$/)
      const line = num(attr(kid(child(/^lnSpc$/), 'spcPct'), 'val'))
      const size = runs[0]?.size ?? 24
      const room = letters(attr(kid(before, 'spcPts'), 'val'))
      out.push({
        kind: 'p', level: 0, runs: filled ? joined(runs) : runs, ...list && { list },
        ...algn === 'ctr' ? { align: 'center' as const } : algn === 'r' ? { align: 'right' as const } : algn === 'just' ? { align: 'justify' as const } : {},
        ...out.length > 0 && { before: room !== null ? room / size : (num(attr(kid(before, 'spcPct'), 'val')) ?? 0) / 100_000 }, ...line && { line: line / 100_000 },
      })
    }
    return out
  }

  #table(t: Element, rels: Map<string, Relation>, look: Look): Block {
    const rows: Cell[][] = []
    const head = attr(kid(t, 'tblPr'), 'firstRow') === '1'
    const text = look.color(textColor('tx1')) ?? undefined
    for (const tr of kids(t, 'tr')) {
      const row: Cell[] = []
      for (const tc of kids(tr, 'tc')) {
        if (attr(tc, 'hMerge') === '1' || attr(tc, 'vMerge') === '1') continue
        const fill = look.fill(kid(tc, 'tcPr'))
        row.push({ blocks: this.#paragraphs(kid(tc, 'txBody'), [this.#defaults], rels, look, text, 1), cols: num(attr(tc, 'gridSpan')) ?? 1, rows: num(attr(tc, 'rowSpan')) ?? 1, ...fill && { fill } })
      }
      rows.push(row)
    }
    return { kind: 'table', head, rows, widths: kids(kid(t, 'tblGrid'), 'gridCol').map(c => px(attr(c, 'w'))), heights: kids(t, 'tr').map(r => px(attr(r, 'h'))) }
  }
  /** The numbers behind a chart. Drawing it would need more than the file says. */
  #chart(name: string): Block[] {
    const chart = inside(this.#p.xml(name), 'chart')
    const words = (e: Element | null) => [...e?.getElementsByTagName('*') ?? []].filter(x => x.localName === 't' || x.localName === 'v').map(x => x.textContent ?? '').join(' ').trim()
    const points = (e: Element | null) => new Map([...e?.getElementsByTagName('*') ?? []].filter(x => x.localName === 'pt').map(x => [num(attr(x, 'idx')) ?? 0, kid(x, 'v')?.textContent ?? '']))
    const series = [...chart?.getElementsByTagName('*') ?? []].filter(x => x.localName === 'ser').slice(0, 12)
    const cell = (s: string): Cell => ({ blocks: [{ kind: 'p', level: 0, runs: [{ text: s, size: 18 }] }], cols: 1, rows: 1 })
    const short = (s: string) => { const n = num(s); return n === null ? s : String(Math.round(n * 1000) / 1000) }
    const title = words(kid(chart, 'title'))
    const names = points(kid(series[0], 'cat') ?? kid(series[0], 'xVal'))
    const values = series.map(s => points(kid(s, 'val') ?? kid(s, 'yVal')))
    const count = Math.min(40, Math.max(names.size, ...values.map(v => v.size), 0))
    return [
      ...title ? [{ kind: 'p' as const, level: 0, runs: [{ text: title, size: 24, bold: true }] }] : [],
      ...count ? [{ kind: 'table' as const, head: true, widths: [1.5, ...series.map(() => 1)], rows: [[cell(''), ...series.map(s => cell(words(kid(s, 'tx'))))], ...Array.from({ length: count }, (_, i) => [cell(names.get(i) ?? String(i + 1)), ...values.map(v => cell(short(v.get(i) ?? '')))])] }] : [],
    ]
  }

  /** Everything on a sheet. `own` is false for the layout and the master, whose empty places for texts are not shown. */
  boxes(sheet: Sheet, f: Family, own: boolean): Box[] {
    const { look } = f
    const out: Box[] = []
    type Move = { x: (n: number) => number; y: (n: number) => number; sx: number; sy: number }
    const read = (e: Element, move: Move, groupFill: string) => {
      if (attr(kid(kids(e).find(x => /^nv/.test(x.localName)), 'cNvPr'), 'hidden') === '1') return
      const holder = Reader.holder(e)
      if (holder && !own) return
      const above = holder && own ? this.#above(holder, f) : []
      const props = kid(e, 'spPr') ?? kid(e, 'grpSpPr')
      const frame = kid(e, 'xfrm') ?? kid(props, 'xfrm') ?? above.map(a => kid(a, 'spPr', 'xfrm')).find(Boolean) ?? null
      const [ox, oy, ow, oh] = [px(attr(kid(frame, 'off'), 'x')), px(attr(kid(frame, 'off'), 'y')), px(attr(kid(frame, 'ext'), 'cx')), px(attr(kid(frame, 'ext'), 'cy'))]
      if (e.localName === 'grpSp') {
        const [cx, cy, cw, ch] = [px(attr(kid(frame, 'chOff'), 'x')), px(attr(kid(frame, 'chOff'), 'y')), px(attr(kid(frame, 'chExt'), 'cx')) || ow || 1, px(attr(kid(frame, 'chExt'), 'cy')) || oh || 1]
        const [sx, sy] = [ow / cw || 1, oh / ch || 1]
        const next: Move = frame ? { x: n => move.x(ox + (n - cx) * sx), y: n => move.y(oy + (n - cy) * sy), sx: move.sx * sx, sy: move.sy * sy } : move
        for (const c of kids(e).flatMap(chosen)) read(c, next, look.fill(props) ?? groupFill)
        return
      }
      if (!/^(sp|pic|cxnSp|graphicFrame)$/.test(e.localName)) return
      const box: Box = { x: move.x(ox), y: move.y(oy), w: ow * move.sx, h: oh * move.sy, shape: 'box', blocks: [], anchor: 'start', pad: [0, 0, 0, 0] }
      const turn = (num(attr(frame, 'rot')) ?? 0) / 60_000
      if (turn) box.turn = Math.round(turn * 10) / 10
      if (e.localName === 'graphicFrame') {
        const data = kid(e, 'graphic', 'graphicData')
        const table = kid(data, 'tbl')
        const chart = kid(data, 'chart')
        const art = kid(data, 'relIds')
        const target = (ref: string) => { const r = sheet.rels.get(ref); return r && !r.external ? r.target : null }
        if (table) box.blocks = [this.#table(table, sheet.rels, look)]
        else if (chart) { const name = target(refOf(chart)); box.blocks = name ? this.#chart(name) : [] }
        else if (art) {
          // PowerPoint keeps a drawing of its SmartArt.
          const model = this.#p.xml(target(refOf(art, 'dm')) ?? '')
          const drawing = this.sheet(target(attr(inside(model, 'dataModelExt'), 'relId') ?? ''))
          for (const s of kids(kid(drawing?.root, 'spTree'))) read(s, { x: n => box.x + n * move.sx, y: n => box.y + n * move.sy, sx: move.sx, sy: move.sy }, '')
          return
        } else { const pic = data && [...data.getElementsByTagName('*')].find(x => x.localName === 'pic'); const r = sheet.rels.get(refOf(inside(pic, 'blip'), 'embed')); if (r && !r.external) box.picture = r.target }
        if (box.blocks.length || box.picture) out.push(box)
        return
      }
      const shapes = [props, ...above.map(a => kid(a, 'spPr'))]
      const style = kid(e, 'style')
      const themed = (ref: string) => { const r = kid(style, ref); return r && num(attr(r, 'idx')) ? r : null }
      // ---- Its form ----
      const geometry = shapes.map(s => kid(s, 'prstGeom') ?? kid(s, 'custGeom')).find(Boolean) ?? null
      const name = attr(geometry, 'prst') ?? ''
      const custom = geometry?.localName === 'custGeom' ? drawn(geometry) : null
      const ln = shapes.map(s => kid(s, 'ln')).find(Boolean) ?? null
      const lineColor = kid(ln, 'noFill') ? null : look.color(kid(ln, 'solidFill')) ?? (themed('lnRef') && look.color(kid(style, 'lnRef')))
      if (lineColor) box.line = { color: lineColor, width: Math.max(0.75, px(attr(ln, 'w'), PIXEL)) * Math.min(move.sx, move.sy) }
      if (isLine(name) || e.localName === 'cxnSp') {
        if (!box.line) return
        const [fx, fy] = [attr(frame, 'flipH') === '1', attr(frame, 'flipV') === '1']
        const [w, h] = [Math.max(box.w, 0.01), Math.max(box.h, 0.01)]
        const [a, b, c, d] = [fx ? w : 0, fy ? h : 0, fx ? 0 : w, fy ? 0 : h]
        const end = (n: string) => (attr(kid(ln, n), 'type') ?? 'none') !== 'none'
        box.shape = { path: /^bent/.test(name) ? `M${a} ${b}L${(a + c) / 2} ${b}L${(a + c) / 2} ${d}L${c} ${d}` : `M${a} ${b}L${c} ${d}`, w, h, ends: [end('headEnd'), end('tailEnd')] }
        out.push(box)
        return
      }
      box.shape = custom ?? (CUTS[name] ? { cut: CUTS[name] } : /^(ellipse|flowChartConnector|donut)$/.test(name) ? 'ellipse' : /^(round|flowChartAlternate|flowChartTerminator|wedgeRound|teardrop|cloud)/.test(name) ? 'round' : 'box')
      // ---- Its color or picture ----
      const blip = e.localName === 'pic' ? kid(e, 'blipFill') : kid(props, 'blipFill')
      if (blip) {
        const picture = kid(blip, 'blip')
        const svg = refOf(inside(picture, 'svgBlip'), 'embed')
        const r = sheet.rels.get(refOf(picture, 'embed')) ?? sheet.rels.get(svg)
        if (r && !r.external) box.picture = r.target
        const cut = kid(blip, 'srcRect')
        if (cut) { const crop = (['l', 't', 'r', 'b'] as const).map(s => (num(attr(cut, s)) ?? 0) / 100_000) as [number, number, number, number]; if (crop.some(n => n > 0.001) && crop[0] + crop[2] < 0.98 && crop[1] + crop[3] < 0.98) box.crop = crop.map(n => Math.max(0, n)) as typeof crop }
      } else {
        const said = shapes.map(s => (s && kid(s, 'grpFill') ? groupFill : look.fill(s))).find(x => x !== null)
        const ref = themed('fillRef')
        const fill = said ?? (ref && (look.fill(look.theme.fills[(num(attr(ref, 'idx')) ?? 1) - 1] ?? null, look.color(ref) ?? undefined) || look.color(ref)))
        if (fill) box.fill = fill
      }
      // ---- Its text ----
      const body = kid(e, 'txBody')
      if (body) {
        const frames = [body, ...above.map(a => kid(a, 'txBody'))].map(b => kid(b, 'bodyPr'))
        const get = (n: string) => { for (const b of frames) { const v = attr(b, n); if (v !== null) return v } return null }
        box.pad = [px(get('lIns'), 91_440), px(get('tIns'), 45_720), px(get('rIns'), 91_440), px(get('bIns'), 45_720)]
        const anchor = get('anchor')
        box.anchor = anchor === 'ctr' ? 'center' : anchor === 'b' ? 'end' : 'start'
        if (get('wrap') === 'none') box.wide = true
        const type = holder?.type === 'title' ? 'titleStyle' : holder && !/^(dt|ftr|sldNum)$/.test(holder.type) ? 'bodyStyle' : 'otherStyle'
        const styles: Styles = [kid(body, 'lstStyle'), ...above.map(a => kid(a, 'txBody', 'lstStyle')), kid(f.styles, type), this.#defaults]
        // Text on a colored shape has the color that its style says.
        const color = (holder ? null : look.color(kid(style, 'fontRef'))) ?? undefined
        box.blocks = this.#paragraphs(body, styles, sheet.rels, look, color, (num(attr(kid(frames[0], 'normAutofit'), 'fontScale')) ?? 100_000) / 100_000)
      }
      const says = box.blocks.some(b => b.kind === 'table' || b.runs.some(r => r.text.trim()))
      if (!says) box.blocks = []
      if (holder && /^(dt|ftr|sldNum)$/.test(holder.type)) box.quiet = true
      if (says || box.picture || box.fill || box.line) out.push(box)
    }
    for (const e of kids(kid(sheet.root, 'cSld', 'spTree')).flatMap(chosen)) read(e, { x: n => n, y: n => n, sx: 1, sy: 1 }, '')
    return out
  }

  slide(sheet: Sheet): Slide {
    const f = this.family(sheet)
    const shown = attr(sheet.root, 'showMasterSp') !== '0'
    const behind = shown ? [...f.master && attr(f.layout?.root, 'showMasterSp') !== '0' ? this.boxes(f.master, f, false) : [], ...f.layout ? this.boxes(f.layout, f, false) : []] : []
    let back = ''
    let backPicture: string | undefined
    for (const s of [sheet, f.layout, f.master]) {
      const bg = kid(s?.root, 'cSld', 'bg')
      if (!s || !bg) continue
      const [props, ref] = [kid(bg, 'bgPr'), kid(bg, 'bgRef')]
      const own = f.look.color(ref) ?? undefined
      const r = s.rels.get(refOf(kid(props, 'blipFill', 'blip'), 'embed'))
      if (r && !r.external) backPicture = r.target
      const index = num(attr(ref, 'idx')) ?? 0
      back = (props ? f.look.fill(props) : f.look.fill(f.look.theme.fills[index > 1000 ? index - 998 : index - 1] ?? null, own) || own) ?? ''
      break
    }
    const boxes = this.boxes(sheet, f, true)
    for (const b of behind) b.quiet = true
    const title = kids(kid(sheet.root, 'cSld', 'spTree')).find(e => Reader.holder(e)?.type === 'title')
    const words = title ? textOf(this.#paragraphs(kid(title, 'txBody'), [], sheet.rels, f.look, undefined, 1)).replace(/\s+/g, ' ').trim() : ''
    const notes = this.sheet(this.#p.related(sheet.name, 'notesSlide'))
    const said = kids(kid(notes?.root, 'cSld', 'spTree')).find(e => Reader.holder(e)?.type === 'body')
    return {
      title: words, hidden: attr(sheet.root, 'show') === '0', back, ...backPicture && { backPicture }, boxes: [...behind, ...boxes],
      notes: said ? this.#paragraphs(kid(said, 'txBody'), [], notes!.rels, f.look, undefined, 1).filter(b => textOf([b])).map(b => (b.kind === 'p' ? { ...b, runs: b.runs.map(({ size: _, color: __, font: ___, ...r }) => r) } : b)) : [],
    }
  }
}
const on1 = (s: string | null) => s === '1' || s === 'true'
/** A fill that only names a color of the theme. */
function textColor(name: string): Element {
  const e = document.implementation.createDocument(null, 'solidFill').documentElement
  const c = e.ownerDocument.createElement('schemeClr')
  c.setAttribute('val', name)
  e.append(c)
  return e
}

export function readSlides(p: Package): SlideFile {
  const { name, root } = p.main()
  const rels = p.relations(name)
  const size = kid(root, 'sldSz')
  const r = new Reader(p, kid(root, 'defaultTextStyle'))
  const slides = kids(kid(root, 'sldIdLst'), 'sldId').flatMap(id => { const s = r.sheet(rels.get(refOf(id))?.target ?? null); return s ? [r.slide(s)] : [] })
  return { width: px(attr(size, 'cx'), 12_192_000), height: px(attr(size, 'cy'), 6_858_000), slides }
}
/** The title first, then the rest from top to bottom as it was put there, then the notes of the speaker. */
export function slideText(s: Slide): string {
  const parts = s.boxes.filter(b => !b.quiet).map(b => textOf(b.blocks)).filter(Boolean)
  const at = parts.findIndex(x => x.replace(/\s+/g, ' ').trim() === s.title)
  if (at > 0) parts.unshift(...parts.splice(at, 1))
  return [...parts, textOf(s.notes)].filter(Boolean).join('\n')
}
