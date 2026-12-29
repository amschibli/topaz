/** Copies a note, makes a part of it a note of its own, or puts several into one. Links keep leading to the same text. */
import { fenceIn } from '../../shared/fence.ts'
import { deckTags, parseNote } from './cards/parse.ts'
import type { CardSettings } from './cards/settings.ts'
import { CODE_AND_LINKS, findPathLinks, findWikilinks, folderOf, fromHere, isAttachment, LinkIndex, nameOf, pathFrom } from './links.ts'
import { aliasesOf } from './meta.ts'
import { headingIndex, outlineOf, sameTitle, type Heading } from './outline.ts'
import { readProperties, setProperty, splitFrontmatter } from './properties.ts'

/** Asks the workspace to make a note of the selected text. */
export const SPLIT_START = 'topaz-split'

interface Note { path: string; text: string }
type Notes = ReadonlyMap<string, Note>
/** What a link leads to: a note, and in it a heading ("A" or "A#B"), a block ("^id") or nothing. */
type Goal = [path: string, heading: string]

const eol = (text: string) => (text.includes('\r\n') ? '\r\n' : '\n')
const withEol = (text: string, nl: string) => text.replace(/\r?\n/g, () => nl)

// ---- Links ----

interface Index { notes: LinkIndex; has: ReadonlySet<string>; files: LinkIndex; hasFile: ReadonlySet<string> }
function indexOf(notes: Note[], files: Iterable<string>): Index {
  const [paths, names] = [new Set(notes.map(n => n.path)), new Set(files)]
  return { notes: new LinkIndex(paths, notes.flatMap(n => aliasesOf(n).map((a): [string, string] => [a, n.path]))), has: paths, files: new LinkIndex(names), hasFile: names }
}
const percent = (s: string) => s.replace(/[ %()<>]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())

/** Text that moves from one note to another, or stays in one, with links to the same places as before. */
function relinked(text: string, from: string, to: string, before: Index, after: Index, goal: (path: string, heading: string) => Goal, newFiles?: ReadonlyMap<string, string>): string {
  if (!text.includes('[[') && !text.includes('](')) return text
  const edits: { from: number; to: number; text: string }[] = []
  for (const l of findWikilinks(text)) {
    if (l.target && isAttachment(l.target)) {
      const old = before.files.resolve(l.target, from)
      const now = old && (newFiles?.get(old) ?? old)
      if (now && after.files.resolve(l.target, to) !== now) edits.push({ from: l.targetFrom, to: l.targetTo, text: after.files.linkText(now, to) })
      continue
    }
    const old = before.notes.resolve(l.target, from)
    if (!old) continue
    const [path, heading] = goal(old, l.heading)
    if (heading === l.heading && after.notes.resolve(l.target, to) === path) continue
    const inner = text.slice(l.targetFrom, l.to - 2)
    const bar = inner.indexOf('|')
    let alias = bar < 0 ? '' : inner.slice(inner[bar - 1] === '\\' ? bar - 1 : bar)
    // The reader should see the same words as before.
    if (!alias && !l.heading && heading && text[l.from] !== '!') {
      const line = text.slice(text.lastIndexOf('\n', l.from) + 1, l.from).replace(/\[\[[^\]\n]*\]\]/g, '')
      alias = (line.includes('|') ? '\\|' : '|') + l.target
    }
    edits.push({ from: l.targetFrom, to: l.to - 2, text: (path === to && heading ? '' : after.notes.linkText(path, to)) + (heading && '#' + heading) + alias })
  }
  for (const l of findPathLinks(text)) {
    const note = /\.md$/i.test(l.target)
    const find = (where: Index, source: string) => {
      const exact = fromHere(l.target, source)
      return exact !== null && (note ? where.has : where.hasFile).has(exact) ? exact : (note ? where.notes : where.files).resolve(l.target.replace(/^(\.\.?\/)+/, ''), source)
    }
    const old = find(before, from)
    if (!old) continue
    const end = l.to + (/^#[^()<>\n"]*[^()<>\n"\s]/.exec(text.slice(l.to, l.to + 500))?.[0].length ?? 0)
    let was = text.slice(l.to + 1, end)
    try { was = decodeURIComponent(was) } catch { /* broken % escape */ }
    const [path, heading] = note ? goal(old, was) : [newFiles?.get(old) ?? old, was]
    // One that starts at the folder of the note should not only work by chance, because the name is known.
    const near = fromHere(l.target, from) === old && fromHere(l.target, to) !== path
    if (heading === was && !near && find(after, to) === path) continue
    const shown = (l.target.startsWith('.') ? pathFrom(to, path) : path) + (heading && '#' + heading)
    edits.push({ from: l.from, to: end, text: l.bare ? percent(shown) : shown })
  }
  for (const e of edits.sort((a, b) => b.from - a.from)) text = text.slice(0, e.from) + e.text + text.slice(e.to)
  return text
}

/** The shortest link text for a heading. If its title is there twice, the one above it comes first. */
function nameFor(headings: Heading[], index: number): string {
  const title = (h: Heading) => h.title.replace(/[#|^[\]\\:]+/g, ' ').replace(/\s+/g, ' ').trim()
  let level = headings[index]!.level
  let name = title(headings[index]!)
  if (!name) return ''
  for (let i = index - 1; i >= 0 && headingIndex(headings, name) !== index; i--) {
    if (headings[i]!.level < level && title(headings[i]!)) { level = headings[i]!.level; name = title(headings[i]!) + '#' + name }
  }
  return name
}
const headingFor = (headings: Heading[], index: number, was: string) => (headingIndex(headings, was) === index ? was : nameFor(headings, index))

/** The others with what changes in them. */
function linkers(notes: Notes, without: ReadonlySet<string>, before: Index, after: Index, goal: (path: string, heading: string) => Goal): Map<string, string> {
  const out = new Map<string, string>()
  for (const n of notes.values()) {
    if (without.has(n.path)) continue
    const text = relinked(n.text, n.path, n.path, before, after, goal)
    if (text !== n.text) out.set(n.path, text)
  }
  return out
}

// ---- Code and footnotes ----

/** Blocks of code, with their fences. The last one may have no end. */
function fences(text: string): { from: number; to: number; open: string }[] {
  const out: { from: number; to: number; open: string }[] = []
  let [at, open, from] = [0, '', 0]
  for (const line of text.split('\n')) {
    const f = fenceIn(line, open)
    if (f && !open) [open, from] = [f, at]
    else if (f) { out.push({ from, to: at + line.trimEnd().length, open: '' }); open = '' }
    at += line.length + 1
  }
  if (open) out.push({ from, to: text.length, open })
  return out
}
const FOOTNOTE = /\[\^([^\]\s]+)\]/g
function footnotes(text: string): { used: Set<string>; defined: Map<string, { from: number; to: number }> } {
  const plain = text.replace(CODE_AND_LINKS, x => ' '.repeat(x.length))
  const used = new Set<string>()
  const defined = new Map<string, { from: number; to: number }>()
  for (const m of plain.matchAll(FOOTNOTE)) {
    if (plain[m.index + m[0].length] !== ':' || !/(?:^|\n) {0,3}$/.test(plain.slice(Math.max(0, m.index - 4), m.index))) { used.add(m[1]!); continue }
    // Lines that are further in belong to it.
    const end = m.index + /^[^\n]*(?:\n(?: {2,}|\t)[^\n]*)*/.exec(text.slice(m.index))![0].trimEnd().length
    if (!defined.has(m[1]!)) defined.set(m[1]!, { from: text.lastIndexOf('\n', m.index - 1) + 1, to: end })
  }
  return { used, defined }
}
function renameFootnotes(text: string, taken: ReadonlySet<string>): string {
  const { used, defined } = footnotes(text)
  const own = new Set([...used, ...defined.keys()])
  const names = new Map<string, string>()
  for (const id of own) if (taken.has(id)) { let n = 2; while (taken.has(`${id}-${n}`) || own.has(`${id}-${n}`)) n++; names.set(id, `${id}-${n}`) }
  if (!names.size) return text
  const skip = [...text.matchAll(CODE_AND_LINKS)].map(m => [m.index, m.index + m[0].length] as const)
  return text.replace(FOOTNOTE, (all, id: string, at: number) => (names.has(id) && !skip.some(([a, b]) => at >= a && at < b) ? `[^${names.get(id)}]` : all))
}

// ---- Copy ----

/** The text of a copy. It learns from the start, and has no other names, or links could suddenly lead to it. */
export function copyText(text: string): string {
  for (const p of readProperties(text) ?? []) if (/^(alias(es)?|sr-(due|interval|ease))$/i.test(p.key)) text = setProperty(text, p.key, undefined)
  return text.replace(/^> \[!sr\|card-metadata\][^\n]*(?:\n|$)/gm, '').replace(/(?:\r?\n> |\r?\n|[ \t])?<!--SR:.+?-->/g, '')
}
/** With other files instead of some of those it shows. */
export function withFiles(text: string, path: string, files: Iterable<string>, instead: ReadonlyMap<string, string>): string {
  const all = [...files]
  return relinked(text, path, path, indexOf([], all), indexOf([], [...all, ...instead.values()]), (p, h) => [p, h], instead)
}
/** "Name (copy)", or with a number if there is one. */
export function copyPath(path: string, name: (name: string, n: number) => string, taken: (path: string) => boolean): string {
  for (let n = 1; ; n++) {
    const to = [folderOf(path), name(nameOf(path), n) + '.md'].filter(Boolean).join('/')
    if (!taken(to)) return to
  }
}

// ---- Split ----

/** `inline`: some words within a line. Otherwise whole lines. */
export interface Part { from: number; to: number; inline: boolean }

export function sectionPart(text: string, index: number): Part {
  const headings = outlineOf(text)
  const h = headings[index]!
  const end = headings.find((x, i) => i > index && x.level <= h.level)?.at ?? text.length
  return { from: h.at, to: h.at + text.slice(h.at, end).trimEnd().length, inline: false }
}
/** What is taken for a selection: never half a flashcard, half a block of code, or a heading without its text. */
export function partOf(path: string, text: string, from: number, to: number, s: CardSettings | null): Part | null {
  from = Math.max(from, splitFrontmatter(text).head.length, text.startsWith('\uFEFF') ? 1 : 0)
  if (to <= from || !text.slice(from, to).trim()) return null
  while (/\s/.test(text[from]!)) from++
  while (/\s/.test(text[to - 1]!)) to--
  const start = (at: number) => text.lastIndexOf('\n', at - 1) + 1
  const end = (at: number) => { const nl = text.indexOf('\n', at); return at + text.slice(at, nl < 0 ? text.length : nl).trimEnd().length }
  const first = start(from)
  let inline = !text.slice(from, to).includes('\n') && !(text.slice(first, from).trim() === '' && to === end(to))
  if (!text.slice(from, to).includes('\n')) {
    const heading = outlineOf(text).findIndex(h => h.at === first)
    if (heading >= 0) return sectionPart(text, heading)
  }
  const blocks = fences(text)
  if (blocks.some(b => from < b.to && to > b.from)) inline = false
  if (inline) return { from, to, inline }
  const whole = [...blocks, ...(s ? parseNote(path, text, s) : [])]
  for (let again = true; again;) {
    again = false
    from = Math.max(start(from), 0)
    to = end(to)
    for (const w of whole) if (from < w.to && to > w.from && (from > w.from || to < w.to)) { from = Math.min(from, w.from); to = Math.max(to, w.to); again = true }
  }
  return { from: Math.max(from, splitFrontmatter(text).head.length), to, inline }
}

/** A name for a note, from its first line. */
export function nameFrom(text: string): string {
  const line = splitFrontmatter(text).body.split('\n').map(l => l
    .replace(/<!--.*?-->|!\[\[[^\]]*\]\]/g, '').replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, '$1').replace(/^[\s>]*(?:#{1,6}\s+|[-*+]\s+(?:\[.\]\s+)?|\d+[.)]\s+)?/, '')
    .replace(/[*_=`~]{2,}|`/g, '').replace(/[\\/:*?"<>|#^[\]\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '')).find(Boolean) ?? ''
  if (line.length <= 60) return line
  const cut = line.slice(0, 60)
  return cut.slice(0, cut.lastIndexOf(' ') > 20 ? cut.lastIndexOf(' ') : 60).trim()
}

export interface Split { /** The text of the new note. */ text: string; /** The old note, and those with links to the part. */ texts: Map<string, string> }

/** Makes a part of a note a note of its own. A link to it stays where it was. */
export function splitNote(notes: Notes, files: Iterable<string>, path: string, part: Part, to: string, s: CardSettings | null): Split {
  const old = notes.get(path)!.text
  const nl = eol(old)
  const { head } = splitFrontmatter(old)
  const questions = s ? parseNote(path, old, s) : []
  const inside = (at: number) => at >= part.from && at < part.to
  const decks = s ? deckTags(path, old, s) : { note: [], lines: [] }
  const above = (at: number) => decks.lines.filter(l => l.at < at).at(-1)
  const spare = decks.note.length ? decks.note : decks.lines[0]?.tags ?? []

  // The new one has the tags of the old one, so that its cards stay in their deck.
  const props = readProperties(old) ?? []
  let top = ''
  const tagKey = props.find(p => /^tags?$/i.test(p.key) && p.kind !== 'complex')
  let tags = (Array.isArray(tagKey?.value) ? tagKey.value.map(String) : String(tagKey?.value ?? '').split(/[,\s]+/)).map(x => x.replace(/^#/, '')).filter(Boolean)
  const firstCard = questions.find(q => inside(q.from))
  if (firstCard) {
    const line = above(firstCard.from)
    if (!line || !inside(line.at)) tags = [...tags.filter(x => !line || !decks.note.includes('#' + x)), ...(line?.tags ?? spare).map(x => x.slice(1))]
  }
  if (tags.length) top = setProperty(top, 'tags', [...new Set(tags)])
  for (const p of props) if (/^(lang|language|sprache)$/i.test(p.key) && p.kind !== 'complex') top = setProperty(top, p.key, p.value)

  let body = old.slice(part.from, part.to)
  const lines = body.split('\n')
  const indent = part.inline ? '' : /^[ \t]*/.exec(lines[0]!)![0]
  if (indent && lines.every(l => !l.trim() || l.startsWith(indent))) body = lines.map(l => (l.trim() ? l.slice(indent.length) : l)).join('\n')

  // Cards below the part may count on a tag in it.
  const last = decks.lines.filter(l => inside(l.at)).at(-1)
  const needTag = !!last && questions.some(q => !inside(q.from) && (q.from > part.to ? above(q.from) === last : !decks.note.length && decks.lines.every(l => inside(l.at))))
  const outside = questions.length - questions.filter(q => inside(q.from)).length

  const link = '\uE010'
  let stub = link
  let [before, after] = [old.slice(0, part.from), old.slice(part.to)]
  if (!part.inline) {
    const item = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]+/.exec(old.slice(part.from, part.to))?.[0]
    stub = (item ?? indent) + link + (needTag && outside ? nl + nl + last.tags.join(' ') : '')
    // On its own, so that it does not become a part of the lines around it.
    if (!item || needTag) {
      if (before.length > head.length && !/\n[ \t]*\r?\n$/.test(before)) before += nl
      if (after.trim() && !/^\r?\n[ \t]*\r?\n/.test(after)) after = nl + after
    }
  }
  // Footnotes go where they are used.
  const notesOf = footnotes(old)
  const define = (text: string, where: string) => {
    const has = footnotes(text)
    const add = [...has.used].filter(id => !has.defined.has(id) && notesOf.defined.has(id)).map(id => { const d = notesOf.defined.get(id)!; return old.slice(d.from, d.to) })
    return add.length ? text.trimEnd() + nl + nl + add.join(nl) + nl : text + where
  }
  const usedThere = footnotes(old.slice(part.from, part.to)).used
  const hadThere = footnotes(old.slice(part.from, part.to)).defined
  body = define(body, nl)
  let rest = define(before + stub + after, '')
  const left = footnotes(rest)
  for (const [id, d] of [...left.defined].sort((a, b) => b[1].from - a[1].from)) {
    // Defined twice, only one of them went along.
    if (usedThere.has(id) && !left.used.has(id) && !hadThere.has(id)) rest = rest.slice(0, d.from) + rest.slice(d.to).replace(/^\r?\n/, '')
  }
  const text = top.replace(/\r?\n/g, () => nl) + body

  const headings = { old: outlineOf(old), rest: outlineOf(rest), now: outlineOf(text) }
  const moved = headings.old.findIndex(h => inside(h.at))
  const count = headings.old.filter(h => inside(h.at)).length
  const goal = (p: string, heading: string): Goal => {
    if (p !== path || !heading) return [p, heading]
    if (heading.startsWith('^')) {
      const id = new RegExp(`(?:^|\\s)\\^${heading.slice(1).replace(/[^\w-]/g, '')}[ \\t]*\\r?$`, 'm')
      return id.test(old.slice(part.from, part.to)) ? [to, heading] : [p, heading]
    }
    const i = headingIndex(headings.old, heading)
    if (i < 0) return [p, heading]
    if (i >= moved && i < moved + count && moved >= 0) return [to, i === moved && headings.old[i]!.at === part.from ? '' : headingFor(headings.now, i - moved, heading)]
    return [p, headingFor(headings.rest, moved >= 0 && i > moved ? i - count : i, heading)]
  }
  const all = [...notes.values()]
  const names = [...files]
  const [was, now] = [indexOf(all, names), indexOf([...all, { path: to, text: '' }], names)]
  const texts = linkers(notes, new Set([path]), was, now, goal)
  texts.set(path, relinked(rest, path, path, was, now, goal).replace(link, () => `[[${now.notes.linkText(to, path)}]]`))
  return { text: relinked(text, path, to, was, now, goal), texts }
}

// ---- Merge ----

export interface Merged {
  /** The first note with all of them in it, and those with links to the others. */
  texts: Map<string, string>
  /** Flashcards before and after. It can be more, as text becomes a card if there is a deck. */
  cards: [before: number, after: number]
}

const single = (v: unknown) => (Array.isArray(v) ? v.join(', ') : String(v))

/** Puts the notes below each other, all into the first one. */
export function mergeNotes(notes: Notes, files: Iterable<string>, paths: string[], s: CardSettings | null): Merged {
  const [path, ...others] = paths as [string, ...string[]]
  const nl = eol(notes.get(path)!.text)
  const starts: number[] = []

  const together = (textOf: (path: string) => string) => {
    let out = textOf(path)
    starts.length = 0
    const taken = new Set<string>()
    const remember = (text: string) => { const f = footnotes(text); for (const id of [...f.used, ...f.defined.keys()]) taken.add(id) }
    remember(out)
    const bodies: string[] = []
    let count = outlineOf(out).length
    const close = (text: string) => { const open = fences(text).at(-1)?.open; return text.trimEnd() + (open ? nl + open : '') }
    for (const p of others) {
      const full = withEol(textOf(p).replace(/^\uFEFF/, ''), nl)
      const { head, body: raw } = splitFrontmatter(full)
      const body = close(renameFootnotes(raw.replace(/^(?:[ \t]*\r?\n)+/, ''), taken))
      remember(body)
      const [mine, theirs] = [readProperties(out), readProperties(full)]
      const kept: string[] = []
      if (!mine || !theirs) { if (head.trim()) kept.push('```yaml' + nl + head.trim().split(nl).slice(1, -1).join(nl) + nl + '```') } else {
        const line: string[] = []
        const decks = s ? deckTags(p, full, s).note : []
        for (const x of theirs) {
          if (/^sr-(due|interval|ease)$/i.test(x.key) || (x.value === null && x.kind !== 'complex')) continue
          const same = mine.find(y => y.key.toLowerCase() === x.key.toLowerCase() || (/^tags?$/i.test(x.key) && /^tags?$/i.test(y.key)) || (/^alias(es)?$/i.test(x.key) && /^alias(es)?$/i.test(y.key)))
          if (x.kind === 'complex' || same?.kind === 'complex') { kept.push('```yaml' + nl + head.trim().split(nl).slice(1, -1).join(nl) + nl + '```'); line.length = 0; break }
          const list = /^(tags?|alias(es)?)$/i.test(x.key)
          if (list) {
            const items = (v: unknown) => (Array.isArray(v) ? v.map(String) : String(v ?? '').split(/^tags?$/i.test(x.key) ? /[,\s]+/ : ',')).map(i => i.trim()).filter(Boolean)
            // Those of decks stand above its cards instead, so that only these are in them.
            const add = items(x.value).filter(i => !decks.includes('#' + i.replace(/^#/, '')) && !items(same?.value).some(j => j.toLowerCase() === i.toLowerCase()))
            if (add.length) out = setProperty(out, same?.key ?? x.key, [...items(same?.value), ...add])
          } else if (!same || same.value === null) out = setProperty(out, same?.key ?? x.key, x.value)
          else if (single(same.value) !== single(x.value)) line.push(`${x.key}: ${single(x.value).replace(/\s+/g, ' ')}`)
        }
        if (line.length) kept.unshift(line.join(' · '))
      }
      if (s) {
        const first = parseNote(p, full, s)[0]
        const d = deckTags(p, full, s)
        if (first && !d.lines.some(l => l.at < first.from)) { const list = d.note.length ? d.note : d.lines[0]?.tags ?? []; if (list.length) kept.push(list.join(' ')) }
      }
      const headings = outlineOf(body)
      const own = headings[0]?.at === 0 && headings[0].level === 1 && sameTitle(headings[0].title, nameOf(p))
      const firstLine = own ? body.split(nl)[0]! : '# ' + nameOf(p)
      const rest = own ? body.slice(firstLine.length).replace(/^(?:\r?\n)+/, '') : body
      bodies.push([firstLine, ...kept, ...(rest.trim() ? [rest] : [])].join(nl + nl))
      starts.push(count)
      count += headings.length + (own ? 0 : 1)
    }
    return [close(out), ...bodies].filter(x => x.trim()).join(nl + nl) + nl
  }

  const headings = outlineOf(together(p => notes.get(p)!.text))
  const own = new Map(paths.map(p => [p, outlineOf(notes.get(p)!.text)]))
  const first = [...starts]
  const goal = (p: string, heading: string): Goal => {
    const n = paths.indexOf(p)
    if (n < 0 || heading.startsWith('^')) return [n < 0 ? p : path, heading]
    if (n === 0 && !heading) return [path, '']
    const start = n ? first[n - 1]! : 0
    if (!heading) return [path, nameFor(headings, start)]
    const list = own.get(p)!
    const i = headingIndex(list, heading)
    if (i < 0) return [path, n ? nameFor(headings, start) : heading]
    // Without a heading of its own name it got one more.
    const next = n < others.length ? first[n]! : headings.length
    return [path, headingFor(headings, start + i + (n && next - start > list.length ? 1 : 0), heading)]
  }
  const gone = new Set(others)
  const all = [...notes.values()]
  const names = [...files]
  const was = indexOf(all, names)
  // Other names of those that go are names of the first one from now on.
  const now = indexOf(all.filter(n => !gone.has(n.path)).map(n => (n.path === path ? { path, text: together(p => notes.get(p)!.text) } : n)), names)
  const texts = linkers(notes, new Set(paths), was, now, goal)
  const text = together(p => relinked(notes.get(p)!.text, p, path, was, now, goal))
  texts.set(path, text)
  const cards = (p: string, x: string) => (s ? parseNote(p, x, s).length : 0)
  return { texts, cards: [paths.reduce((n, p) => n + cards(p, notes.get(p)!.text), 0), cards(path, text)] }
}
