/** Reads a Word file: headings, lists, tables, pictures, links, formulas and footnotes. How the pages look on paper does not matter here. */
import { attr, BULLETS, chosen, counted, inside, joined, kid, kids, num, on, Package, refOf, runsText, safeLink, textOf, type Block, type Cell, type Paragraph, type Run } from './package.ts'
import { tex } from './math.ts'

/** A part begins at each large heading, because a Word file does not say where its pages begin. */
export interface Part { title: string; blocks: Block[]; notes: { mark: string; blocks: Block[] }[] }
export interface WordFile { parts: Part[] }

/** So long is a part of a text without headings, in letters. */
const LONG = 3000
const MONO = /courier|consolas|mono\b|monaco|menlo|cascadia|source code|fira code|lucida console/i
/** One pixel is 9525 of the units that Office measures in. */
const PIXEL = 9525

interface Style { name: string; based: string; level: number | null; num: Element | null; bold: boolean | null; italic: boolean | null; font: string; align: string | null }
interface Level { start: number; format: string; text: string; style: string }

const fontOf = (props: Element | null) => { const f = kid(props, 'rFonts'); return attr(f, 'ascii') ?? attr(f, 'hAnsi') ?? '' }

class Reader {
  #p: Package
  #main: string
  #styles = new Map<string, Style>()
  #lists = new Map<string, { abstract: string; levels: Map<number, Level>; restart: Map<number, number> }>()
  #counters = new Map<string, number[]>()
  #begun = new Set<string>()
  #footnotes = new Map<string, Element>()
  /** Footnotes on the way through the text. */
  notes: Part['notes'] = []
  #counted = 0
  /** A page begins here. */
  broke = false

  constructor(p: Package, main: string) {
    this.#p = p
    this.#main = main
    const part = (type: string) => { const name = p.related(main, type); return name ? p.xml(name) : null }
    for (const s of kids(part('styles'), 'style')) {
      const [pPr, rPr] = [kid(s, 'pPr'), kid(s, 'rPr')]
      const name = attr(kid(s, 'name'), 'val') ?? ''
      const heading = /^heading ([1-9])$/i.exec(name)
      const outline = num(attr(kid(pPr, 'outlineLvl'), 'val'))
      this.#styles.set(attr(s, 'styleId') ?? '', {
        name, based: attr(kid(s, 'basedOn'), 'val') ?? '', level: /^title$/i.test(name) ? 1 : heading ? Number(heading[1]) : outline !== null && outline < 9 ? outline + 1 : null,
        num: kid(pPr, 'numPr'), bold: on(kid(rPr, 'b')), italic: on(kid(rPr, 'i')), font: fontOf(rPr), align: attr(kid(pPr, 'jc'), 'val'),
      })
    }
    const lists = part('numbering')
    const abstract = new Map(kids(lists, 'abstractNum').map(a => [attr(a, 'abstractNumId') ?? '', this.#levels(a)]))
    for (const n of kids(lists, 'num')) {
      const id = attr(kid(n, 'abstractNumId'), 'val') ?? ''
      const levels = new Map(abstract.get(id) ?? [])
      const restart = new Map<number, number>()
      for (const o of kids(n, 'lvlOverride')) {
        const at = num(attr(o, 'ilvl')) ?? 0
        for (const [k, v] of this.#levels(o)) levels.set(k, v)
        const start = num(attr(kid(o, 'startOverride'), 'val'))
        if (start !== null) restart.set(at, start)
      }
      this.#lists.set(attr(n, 'numId') ?? '', { abstract: id, levels, restart })
    }
    for (const [type, name] of [['footnotes', 'footnote'], ['endnotes', 'endnote']] as const) for (const f of kids(part(type), name)) if (!attr(f, 'type')) this.#footnotes.set(name + (attr(f, 'id') ?? ''), f)
  }
  #levels(of: Element) {
    return new Map(kids(of, 'lvl').map((l): [number, Level] => [num(attr(l, 'ilvl')) ?? 0, {
      start: num(attr(kid(l, 'start'), 'val')) ?? 1, format: attr(kid(l, 'numFmt'), 'val') ?? 'decimal', text: attr(kid(l, 'lvlText'), 'val') ?? '', style: attr(kid(l, 'pStyle'), 'val') ?? '',
    }]))
  }
  /** The style itself and those it builds on. */
  #chain(id: string | null): Style[] {
    const out: Style[] = []
    for (let s = this.#styles.get(id ?? ''); s && !out.includes(s) && out.length < 20; s = this.#styles.get(s.based)) out.push(s)
    return out
  }

  #marker(props: Element | null, style: string | null): { depth: number; marker: string } | undefined {
    const own = kid(props, 'numPr')
    const from = own ?? this.#chain(style).find(s => s.num)?.num
    const list = this.#lists.get(attr(kid(from, 'numId'), 'val') ?? '')
    if (!list) return
    const said = num(attr(kid(from, 'ilvl'), 'val'))
    const depth = said ?? [...list.levels].find(([, l]) => l.style && l.style === style)?.[0] ?? 0
    const level = list.levels.get(depth)
    if (!level || level.format === 'none') return
    if (level.format === 'bullet') return { depth, marker: BULLETS[depth % 3]! }
    const id = attr(kid(from, 'numId'), 'val')!
    const at = this.#counters.get(list.abstract) ?? []
    this.#counters.set(list.abstract, at)
    const first = `${id} ${depth}`
    if (list.restart.has(depth) && !this.#begun.has(first)) { this.#begun.add(first); at[depth] = list.restart.get(depth)! - 1 }
    at[depth] = (at[depth] ?? level.start - 1) + 1
    at.length = depth + 1
    return { depth, marker: level.text.replace(/%([1-9])/g, (_, n: string) => { const l = list.levels.get(Number(n) - 1); return counted(at[Number(n) - 1] ?? l?.start ?? 1, l?.format ?? 'decimal') }) }
  }

  #run(r: Element, base: Partial<Run>, link: string | undefined, out: Run[], boxes: Block[]) {
    const props = kid(r, 'rPr')
    if (on(kid(props, 'vanish'))) return
    const styles = this.#chain(attr(kid(props, 'rStyle'), 'val'))
    const switched = (name: 'b' | 'i', key: 'bold' | 'italic') => on(kid(props, name)) ?? styles.find(s => s[key] !== null)?.[key] ?? base[key]
    const up = attr(kid(props, 'vertAlign'), 'val')
    const line = attr(kid(props, 'u'), 'val')
    const look: Partial<Run> = {
      bold: switched('b', 'bold') || undefined, italic: switched('i', 'italic') || undefined, under: (!link && !!line && line !== 'none') || undefined, strike: on(kid(props, 'strike')) || undefined,
      code: MONO.test(fontOf(props) || styles.find(s => s.font)?.font || '') || base.code || undefined, up: up === 'superscript' ? 'sup' : up === 'subscript' ? 'sub' : undefined,
      mark: (kid(props, 'highlight') && attr(kid(props, 'highlight'), 'val') !== 'none') || undefined, link,
    }
    const say = (text: string) => { out.push({ ...look, text }) }
    for (const c of kids(r).flatMap(chosen)) switch (c.localName) {
      case 't': say(c.textContent ?? ''); break
      case 'tab': say('\t'); break
      case 'cr': say('\n'); break
      case 'br': if (attr(c, 'type') === 'page') this.broke = true; else say('\n'); break
      case 'noBreakHyphen': say('\u2011'); break
      case 'fldChar': { const box = kid(c, 'ffData', 'checkBox'); if (box) say(on(kid(box, 'checked')) ?? on(kid(box, 'default')) ? '☒' : '☐'); break }
      case 'sym': {
        // Letters of a picture font, for example the boxes of a form.
        const code = parseInt(attr(c, 'char') ?? '', 16)
        const known: Record<number, string> = { 0xF0FE: '☒', 0xF0A8: '☐', 0xF0FC: '✓', 0xF0E0: '→', 0xF0DF: '←', 0xF0B7: '•', 0xF04A: '☺' }
        say(known[code] ?? (code && (code < 0xE000 || code > 0xF8FF) ? String.fromCodePoint(code) : '▫'))
        break
      }
      case 'footnoteReference': case 'endnoteReference': {
        const f = this.#footnotes.get(c.localName.replace('Reference', '') + (attr(c, 'id') ?? ''))
        if (!f) break
        const mark = String(++this.#counted)
        out.push({ text: mark, up: 'sup' })
        // A note does not have notes of its own.
        this.notes.push({ mark, blocks: this.blocks(f) })
        break
      }
      case 'drawing': case 'pict': case 'object': this.#drawing(c, out, boxes)
    }
  }
  #drawing(d: Element, out: Run[], boxes: Block[]) {
    const text = [...d.getElementsByTagName('*')].filter(x => x.localName === 'txbxContent' && !up(x.parentElement, 'txbxContent', d))
    for (const x of text) boxes.push(...this.blocks(x))
    const rels = this.#p.relations(this.#main)
    const about = inside(d, 'docPr')
    const width = num(attr(inside(d, 'extent'), 'cx'))
    for (const b of d.getElementsByTagName('*')) {
      const id = b.localName === 'blip' ? refOf(b, 'embed') : b.localName === 'imagedata' ? refOf(b) : ''
      const r = id ? rels.get(id) : undefined
      if (r && !r.external) out.push({ text: attr(about, 'descr') ?? '', picture: r.target, ...width && { width: Math.round(width / PIXEL) } })
    }
  }
  #inline(e: Element, base: Partial<Run>, link: string | undefined, out: Run[], boxes: Block[]) {
    for (const c of kids(e).flatMap(chosen)) switch (c.localName) {
      case 'r': this.#run(c, base, link, out, boxes); break
      case 'hyperlink': this.#inline(c, base, safeLink(this.#p.relations(this.#main).get(refOf(c))) ?? link, out, boxes); break
      case 'oMath': out.push({ text: tex(c), math: 'line' }); break
      case 'oMathPara': for (const m of kids(c, 'oMath')) out.push({ text: tex(m), math: 'block' }); break
      case 'sdt': this.#inline(kid(c, 'sdtContent') ?? c, base, link, out, boxes); break
      // What was deleted or moved away, with the changes still shown.
      case 'del': case 'moveFrom': case 'pPr': break
      default: this.#inline(c, base, link, out, boxes)
    }
  }
  #paragraph(p: Element): Block[] {
    const props = kid(p, 'pPr')
    const id = attr(kid(props, 'pStyle'), 'val')
    const chain = this.#chain(id)
    const outline = num(attr(kid(props, 'outlineLvl'), 'val'))
    const level = Math.min(6, outline !== null ? (outline < 9 ? outline + 1 : 0) : chain.find(s => s.level !== null)?.level ?? 0)
    if (on(kid(props, 'pageBreakBefore'))) this.broke = true
    const runs: Run[] = []
    const boxes: Block[] = []
    // Headings are bold anyway.
    const base = { bold: (!level && chain.find(s => s.bold !== null)?.bold) || undefined, italic: chain.find(s => s.italic !== null)?.italic || undefined, code: MONO.test(chain.find(s => s.font)?.font ?? '') || undefined }
    this.#inline(p, base, undefined, runs, boxes)
    const done = joined(runs)
    const filled = done.some(r => r.picture || r.text.trim())
    const list = filled ? this.#marker(props, id) : undefined
    const jc = attr(kid(props, 'jc'), 'val') ?? chain.find(s => s.align)?.align
    const align = jc === 'center' ? 'center' : jc === 'right' || jc === 'end' ? 'right' : undefined
    if (level && list && filled) done.unshift({ text: list.marker + ' ' })
    const out: Paragraph = { kind: 'p', level: filled ? level : 0, runs: done, ...align && { align }, ...list && !level && { list } }
    return [...filled ? [out] : [], ...boxes]
  }
  #table(t: Element): Block {
    const look = kid(t, 'tblPr', 'tblLook')
    const style = this.#chain(attr(kid(t, 'tblPr', 'tblStyle'), 'val'))[0]?.name ?? ''
    const lines = kids(t, 'tr')
    const first = !!style && !/^(table grid|normal table)$/i.test(style) && (attr(look, 'firstRow') === '1' || !!(parseInt(attr(look, 'val') ?? '0', 16) & 0x20))
    const rows: Cell[][] = []
    /** By column: the cell that goes on downwards. */
    const open = new Map<number, Cell>()
    for (const tr of lines) {
      const row: Cell[] = []
      let at = 0
      for (const tc of kids(tr).flatMap(c => (c.localName === 'sdt' ? kids(kid(c, 'sdtContent')) : [c])).filter(c => c.localName === 'tc')) {
        const cols = Math.max(1, Math.min(100, num(attr(kid(tc, 'tcPr', 'gridSpan'), 'val')) ?? 1))
        const merge = kid(tc, 'tcPr', 'vMerge')
        const above = open.get(at)
        if (merge && attr(merge, 'val') !== 'restart' && above) above.rows++
        else {
          const cell: Cell = { blocks: this.blocks(tc), cols, rows: 1 }
          if (merge) open.set(at, cell); else open.delete(at)
          row.push(cell)
        }
        at += cols
      }
      rows.push(row)
    }
    return { kind: 'table', head: rows.length > 1 && (first || !!kid(lines[0], 'trPr', 'tblHeader')), rows }
  }
  blocks = (of: Element): Block[] => kids(of).flatMap(chosen).flatMap(c => this.block(c))
  block(c: Element): Block[] {
    if (c.localName === 'p') return this.#paragraph(c)
    if (c.localName === 'tbl') return [this.#table(c)]
    // The table of contents only repeats the headings.
    if (c.localName === 'sdt') return /table of contents/i.test(attr(inside(kid(c, 'sdtPr'), 'docPartGallery'), 'val') ?? '') ? [] : this.blocks(kid(c, 'sdtContent') ?? c)
    return /^(ins|moveTo|customXml|smartTag)$/.test(c.localName) ? this.blocks(c) : []
  }
}
function up(e: Element | null, name: string, end: Element): boolean { for (let x = e; x && x !== end; x = x.parentElement) if (x.localName === name) return true; return false }

export function readWord(p: Package): WordFile {
  const { name, root } = p.main()
  const body = kid(root, 'body')
  const r = new Reader(p, name)
  const all: { block: Block; broke: boolean; notes: Part['notes'] }[] = []
  for (const c of kids(body).flatMap(chosen)) {
    r.broke = false
    r.notes = []
    // A break in the middle of a paragraph belongs to what comes next, and it is not worth more than that.
    for (const [i, block] of r.block(c).entries()) all.push({ block, broke: i === 0 && r.broke, notes: i === 0 ? r.notes : [] })
  }
  const levels = all.flatMap(({ block: b }) => (b.kind === 'p' && b.level ? [b.level] : []))
  const top = Math.max(2, Math.min(...levels, 9))
  const parts: Part[] = []
  let long = 0
  for (const { block, broke, notes } of all) {
    const heading = block.kind === 'p' && block.level > 0 && block.level <= top
    if (!parts.length || heading || (!levels.length && (broke || long > LONG))) { parts.push({ title: heading ? titleOf(block) : '', blocks: [], notes: [] }); long = 0 }
    const part = parts.at(-1)!
    part.blocks.push(block)
    part.notes.push(...notes)
    long += textOf([block]).length
  }
  return { parts: parts.length ? parts : [{ title: '', blocks: [], notes: [] }] }
}
const titleOf = (b: Block) => (b.kind === 'p' ? runsText(b.runs).replace(/\s+/g, ' ').trim() : '')
export const partText = (p: Part) => [textOf(p.blocks), ...p.notes.map(n => `${n.mark}: ${textOf(n.blocks)}`)].filter(Boolean).join('\n')
