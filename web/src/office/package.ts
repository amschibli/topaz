/** Word and PowerPoint files are ZIP files with XML in them. Nothing in them is ever run, and nothing is fetched from elsewhere. */
import { strFromU8, unzipSync } from 'fflate'
import { t } from '../i18n.ts'

/** Unpacked. A tiny file can claim to hold gigabytes. */
const [LARGEST_XML, LARGEST_PICTURE] = [60_000_000, 100_000_000]
export interface Relation { type: string; target: string; external: boolean }

const follow = (from: string, to: string) => {
  if (to.startsWith('/')) return to.slice(1)
  const parts = from.split('/').slice(0, -1)
  for (const p of to.split('/')) { if (p === '..') parts.pop(); else if (p && p !== '.') parts.push(p) }
  return parts.join('/')
}

export class Package {
  #data: Uint8Array
  #names = new Map<string, string>()
  #xml = new Map<string, Element | null>()
  #rels = new Map<string, Map<string, Relation>>()
  constructor(data: Uint8Array) {
    this.#data = data
    // This is how files with a password and those from before 2007 begin.
    if (data[0] === 0xD0 && data[1] === 0xCF) throw new Error(t`This file has a password or an old format. Open it in Word or PowerPoint and save it as .docx or .pptx without a password.`)
    try { unzipSync(data, { filter: f => { this.#names.set(f.name.toLowerCase(), f.name); return false } }) } catch { throw new Error(t`This file is damaged, or it is no Word or PowerPoint file.`) }
  }
  bytes(name: string, largest = LARGEST_PICTURE): Uint8Array<ArrayBuffer> | null {
    const real = this.#names.get(name.toLowerCase())
    if (real === undefined) return null
    try { return (unzipSync(this.#data, { filter: f => f.name === real && f.originalSize <= largest })[real] as Uint8Array<ArrayBuffer> | undefined) ?? null } catch { return null }
  }
  /** The outermost element, or null if there is no such part. */
  xml(name: string): Element | null {
    let root = this.#xml.get(name)
    if (root === undefined) {
      const data = this.bytes(name, LARGEST_XML)
      const text = data && (data[0] === 0xFF && data[1] === 0xFE ? new TextDecoder('utf-16le').decode(data) : strFromU8(data).replace(/^\uFEFF/, ''))
      const doc = text ? new DOMParser().parseFromString(text, 'text/xml') : null
      root = doc && !doc.getElementsByTagName('parsererror').length ? doc.documentElement : null
      this.#xml.set(name, root)
    }
    return root
  }
  /** What a part refers to, by its id. */
  relations(name: string): Map<string, Relation> {
    let all = this.#rels.get(name)
    if (!all) {
      const file = name.split('/').at(-1)!
      all = new Map(kids(this.xml(name.slice(0, name.length - file.length) + `_rels/${file}.rels`)).map(r => {
        const external = r.getAttribute('TargetMode') === 'External'
        const target = r.getAttribute('Target') ?? ''
        return [r.getAttribute('Id') ?? '', { type: (r.getAttribute('Type') ?? '').split('/').at(-1)!, target: external ? target : follow(name, target), external }]
      }))
      this.#rels.set(name, all)
    }
    return all
  }
  related(name: string, type: string): string | null { for (const r of this.relations(name).values()) if (r.type === type && !r.external) return r.target; return null }
  /** The part with the content itself. */
  main(): { name: string; root: Element } {
    const name = this.related('', 'officeDocument')
    const root = name && this.xml(name)
    if (!name || !root) throw new Error(t`This file is damaged, or it is no Word or PowerPoint file.`)
    return { name, root }
  }
}

// ---- XML. The names go without their prefix, because every program may choose its own. ----

type Maybe = Element | null | undefined
export const kids = (e: Maybe, name?: string): Element[] => (e ? [...e.children].filter(c => !name || c.localName === name) : [])
export const kid = (e: Maybe, ...path: string[]): Element | null => {
  let at: Element | null = e ?? null
  for (const name of path) { if (!at) return null; at = kids(at, name)[0] ?? null }
  return at
}
/** The first one anywhere inside. */
export const inside = (e: Maybe, name: string): Element | null => (e ? [...e.getElementsByTagName('*')].find(x => x.localName === name) ?? null : null)
export const attr = (e: Maybe, name: string): string | null => {
  if (!e) return null
  for (const a of e.attributes) if (a.localName === name && !/\/relationships$/.test(a.namespaceURI ?? '')) return a.value
  return null
}
/** An id that leads to another part. */
export const refOf = (e: Maybe, name = 'id'): string => {
  if (e) for (const a of e.attributes) if (a.localName === name && /\/relationships$/.test(a.namespaceURI ?? '')) return a.value
  return ''
}
export const num = (s: string | null): number | null => { const n = s === null || s.trim() === '' ? NaN : Number(s); return Number.isFinite(n) ? n : null }
/** Office writes switches in many ways, and the element alone means yes. */
export const on = (e: Maybe): boolean | null => (e ? !/^(0|false|off|none)$/.test(attr(e, 'val') ?? '1') : null)
/** Newer features come with a replacement for older programs. */
export const chosen = (e: Element): Element[] => (e.localName !== 'AlternateContent' ? [e] : kids(kid(e, 'Choice') ?? kid(e, 'Fallback')).flatMap(chosen))

// ---- What Word texts and slides have in common ----

export interface Run {
  text: string
  bold?: boolean; italic?: boolean; under?: boolean; strike?: boolean; code?: boolean; mark?: boolean
  up?: 'sup' | 'sub'
  link?: string
  /** `text` is a formula as TeX. */
  math?: 'line' | 'block'
  /** The part with the picture. `text` is its description. */
  picture?: string
  /** In pixels. */
  width?: number
  // Only on slides, where they matter.
  size?: number; color?: string; font?: string
}
export interface Paragraph { kind: 'p'; /** 1 to 6 for a heading. */ level: number; list?: { depth: number; marker: string }; align?: 'center' | 'right' | 'justify'; runs: Run[]; /** Room above, in parts of the font size. */ before?: number; line?: number }
export interface Cell { blocks: Block[]; cols: number; rows: number; fill?: string }
export interface TableBlock { kind: 'table'; head: boolean; rows: Cell[][]; widths?: number[]; heights?: number[] }
export type Block = Paragraph | TableBlock

/** Word cuts a text into many pieces that look the same. */
export function joined(runs: Run[]): Run[] {
  const out: Run[] = []
  const looks = ({ text: _, ...rest }: Run) => JSON.stringify(rest)
  for (const r of runs) {
    const last = out.at(-1)
    if (last && !r.math && !r.picture && !last.math && !last.picture && looks(last) === looks(r)) last.text += r.text
    else if (r.text || r.picture) out.push({ ...r })
  }
  return out
}
export const runsText = (runs: Run[]) => runs.map(r => (r.math ? (r.math === 'block' ? `$$${r.text}$$` : `$${r.text}$`) : r.picture ? '' : r.text)).join('')
/** For the search, for flashcards and for the AI. */
export const textOf = (blocks: Block[]): string => blocks.map(b => (b.kind === 'p'
  ? (b.list ? '  '.repeat(b.list.depth) + (/^[•◦▪]$/.test(b.list.marker) ? '-' : b.list.marker) + ' ' : '') + runsText(b.runs)
  : b.rows.map(r => r.map(c => textOf(c.blocks).replace(/\n+/g, ' ')).join(' | ')).join('\n'))).filter(s => s.trim()).join('\n')

/** Only addresses that a browser opens without harm. */
export const safeLink = (r: Relation | undefined): string | undefined => (r?.external && /^(https?:|mailto:)/i.test(r.target) ? r.target : undefined)
const PICTURES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml' }
/** Null for formats that no browser shows, such as WMF. */
export function pictureOf(p: Package, name: string): Blob | null {
  const type = PICTURES[name.split('.').at(-1)!.toLowerCase()]
  const data = type && p.bytes(name)
  return data ? new Blob([data], { type }) : null
}

const ROMAN: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]
/** A number in a list, as `format` wants it. */
export function counted(n: number, format: string): string {
  if (/roman/i.test(format)) { let [s, rest] = ['', Math.min(n, 5000)]; for (const [v, r] of ROMAN) while (rest >= v) { s += r; rest -= v } return /^upper|Uc/.test(format) ? s.toUpperCase() : s }
  if (/letter|alpha/i.test(format)) { const s = String.fromCharCode(97 + (n - 1) % 26).repeat(Math.min(5, Math.ceil(n / 26))); return /^upper|Uc/.test(format) ? s.toUpperCase() : s }
  return format === 'decimalZero' && n < 10 ? '0' + n : String(n)
}
export const BULLETS = ['•', '◦', '▪']
