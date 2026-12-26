import { readProperties, splitFrontmatter } from './properties.ts'
import { findWikilinks, isAttachment, type LinkIndex } from './links.ts'

/** What a note contains, apart from its text. */
export interface Meta {
  links: { target: string; heading: string; from: number; to: number }[]
  /** Without "#", as first written. */
  tags: string[]
}
interface NoteText { path: string; text: string }

export const TAG = /(?<=^|\s)#([\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)/gu

/** Number of lines the frontmatter takes, including both "---". */
export function frontmatterLines(lines: string[]): number {
  if (lines[0] !== '---') return 0
  const end = lines.indexOf('---', 1)
  return end < 0 ? 0 : end + 1
}
export function frontmatterTags(lines: string[]): string[] {
  const out: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const m = /^tags?\s*:\s*(.*)$/i.exec(lines[i]!)
    if (!m) continue
    let value = m[1]!.replace(/\s#.*$/, x => (x.startsWith(' # ') ? '' : x))
    while (/^\s*-\s|^\s+\S/.test(lines[i + 1] ?? '')) value += ',' + lines[++i]!.replace(/^\s*-?\s*/, '')
    for (const t of value.replace(/[[\]"']/g, '').split(/[,\s]+/)) if (t) out.push('#' + t.replace(/^#/, ''))
  }
  return out
}
/** Tags in the text, not in code. */
export function inlineTags(lines: string[], start = 0): { line: number; tag: string }[] {
  const out: { line: number; tag: string }[] = []
  let fence = ''
  for (let line = start; line < lines.length; line++) {
    const l = lines[line]!
    const f = /^\s*(`{3,}|~{3,})/.exec(l)?.[1]
    if (f && (!fence || l.trim().startsWith(fence))) { fence = fence ? '' : f; continue }
    if (fence || !l.includes('#')) continue
    for (const m of l.replace(/`[^`]*`/g, x => ' '.repeat(x.length)).matchAll(TAG)) out.push({ line, tag: m[0] })
  }
  return out
}

const aliasCache = new WeakMap<NoteText, string[]>()
const NONE: string[] = []
/** Other names of a note, from "aliases" in its properties. */
export function aliasesOf(note: NoteText): string[] {
  if (!/^\uFEFF?---/.test(note.text)) return NONE
  let list = aliasCache.get(note)
  if (!list) {
    const { head } = splitFrontmatter(note.text)
    const found = /^alias(es)?\s*:/im.test(head) ? readProperties(head) ?? [] : []
    list = found.filter(p => /^alias(es)?$/i.test(p.key) && p.value !== null).flatMap(p => (Array.isArray(p.value) ? p.value : String(p.value).split(',')))
      .map(v => String(v ?? '').trim()).filter(Boolean)
    aliasCache.set(note, list)
  }
  return list
}

// Notes never change in place, so results can be kept per note object.
const cache = new WeakMap<NoteText, Meta>()
export function metaOf(note: NoteText): Meta {
  let meta = cache.get(note)
  if (!meta) {
    const { text } = note
    const links = findWikilinks(text).filter(l => !isAttachment(l.target)).map(({ target, heading, from, to }) => ({ target, heading, from, to }))
    for (const m of text.matchAll(/\]\(<?([^()<>\n]+?\.md)(?:#([^()<>\n]*))?>?\)/gi)) {
      if (/^[a-z][a-z0-9+.-]*:/i.test(m[1]!)) continue
      try { links.push({ target: decodeURIComponent(m[1]!).replace(/^(\.\.?\/)+/, ''), heading: decodeURIComponent(m[2] ?? ''), from: m.index, to: m.index + m[0].length }) } catch { /* broken % escape */ }
    }
    let tags: string[] = []
    if (/#|tags?\s*:/i.test(text)) {
      const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
      const fm = frontmatterLines(lines)
      const seen = new Set<string>()
      tags = [...frontmatterTags(lines.slice(0, fm)), ...inlineTags(lines, fm).map(t => t.tag)]
        .map(t => t.slice(1).split('/').filter(Boolean).join('/'))
        .filter(t => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()))
    }
    cache.set(note, (meta = { links, tags }))
  }
  return meta
}

export interface TagNode { name: string; path: string; count: number; children: TagNode[] }
/** All tags as a tree. A note counts once for a tag and everything below it. */
export function tagTree(notes: Iterable<NoteText>): TagNode[] {
  const all = new Map<string, TagNode>()
  const root: TagNode = { name: '', path: '', count: 0, children: [] }
  for (const n of notes) {
    const mine = new Set<TagNode>()
    for (const tag of metaOf(n).tags) {
      let parent = root
      let path = ''
      for (const part of tag.split('/')) {
        path = path ? `${path}/${part}` : part
        let node = all.get(path.toLowerCase())
        if (!node) {
          all.set(path.toLowerCase(), (node = { name: part, path, count: 0, children: [] }))
          parent.children.push(node)
        }
        mine.add(node)
        parent = node
      }
    }
    for (const t of mine) t.count++
  }
  const sort = (list: TagNode[]) => { list.sort((a, b) => a.name.localeCompare(b.name)); for (const t of list) sort(t.children) }
  sort(root.children)
  return root.children
}

/** All tags, also those above others: "exam" for "exam/oral". */
export const allTags = (notes: Iterable<NoteText>): string[] => { const list = (nodes: TagNode[]): string[] => nodes.flatMap(n => [n.path, ...list(n.children)]); return list(tagTree(notes)) }

export interface Backlink { path: string; from: number; to: number; line: string }
export interface Connections {
  /** Note -> notes it links to. Missing ones are given by their link text, in `missing`. */
  out: Map<string, Set<string>>
  back: Map<string, Backlink[]>
  missing: Set<string>
}
export function connect(notes: ReadonlyMap<string, NoteText>, index: LinkIndex): Connections {
  const out = new Map<string, Set<string>>()
  const back = new Map<string, Backlink[]>()
  const missing = new Set<string>()
  for (const n of notes.values()) {
    const targets = new Set<string>()
    out.set(n.path, targets)
    for (const l of metaOf(n).links) {
      const to = index.resolve(l.target, n.path)
      if (to === n.path) continue
      if (!to) { missing.add(l.target); targets.add(l.target); continue }
      targets.add(to)
      const start = n.text.lastIndexOf('\n', l.from) + 1
      const end = n.text.indexOf('\n', l.to)
      const line = n.text.slice(Math.max(start, l.from - 100), Math.min(end < 0 ? n.text.length : end, l.to + 100)).trim()
      const list = back.get(to)
      if (list) list.push({ path: n.path, from: l.from, to: l.to, line })
      else back.set(to, [{ path: n.path, from: l.from, to: l.to, line }])
    }
  }
  return { out, back, missing }
}
