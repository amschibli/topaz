import { codeFolding, foldEffect, foldedRanges, foldState, unfoldAll, unfoldEffect } from '@codemirror/language'
import type { EditorState, Range, StateEffect, Text } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType, type Command, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { t } from './i18n.ts'
import { frontmatterLines } from './meta.ts'

/** Something that can be collapsed: the first line stays, and what is from its end to `to` goes. */
export interface Fold {
  /** Counts from 0. */
  line: number
  last: number
  kind: 'heading' | 'list' | 'code' | 'callout'
  /** Of a heading. */
  level: number
  /** Closed when the note opens, as "> [!note]-" asks for. */
  closed?: boolean
}
const ITEM = /^([ \t]*)(?:[-*+]|\d+[.)])[ \t]+/
const widthOf = (indent: string) => [...indent].reduce((n, c) => (c === '\t' ? n + 4 - (n % 4) : n + 1), 0)

/** Headings with what is below them, items with items inside, lists after a line of text, long code and callouts. */
export function findFolds(lines: string[]): Fold[] {
  const out: Fold[] = []
  const open: Fold[] = []
  const filled = (from: number, to: number) => { while (to > from && !lines[to]!.trim()) to--; return to }
  const close = (level: number, before: number) => {
    while (open.length && open.at(-1)!.level >= level) { const f = open.pop()!; f.last = filled(f.line, before) }
  }
  for (let i = frontmatterLines(lines.slice(0, 200).map(l => l.trimEnd())); i < lines.length; i++) {
    const line = lines[i]!
    const fence = /^[ \t]*(`{3,}|~{3,})/.exec(line)?.[1]
    if (fence) {
      let end = i + 1
      while (end < lines.length && !(lines[end]!.trim().startsWith(fence) && !lines[end]!.trim().replaceAll(fence[0]!, ''))) end++
      const last = Math.min(end, lines.length - 1)
      if (last - i > 3) out.push({ line: i, last, kind: 'code', level: 0 })
      i = last
      continue
    }
    const heading = /^(#{1,6})[ \t]+\S/.exec(line)
    if (heading) {
      close(heading[1]!.length, i - 1)
      const f: Fold = { line: i, last: i, kind: 'heading', level: heading[1]!.length }
      open.push(f)
      out.push(f)
      continue
    }
    const callout = /^>\s*\[![^\]]+\]([+-]?)/.exec(line)
    if (callout && !lines[i - 1]?.startsWith('>')) {
      let last = i
      while (lines[last + 1]?.startsWith('>')) last++
      if (last > i) out.push({ line: i, last, kind: 'callout', level: 0, closed: callout[1] === '-' })
      continue
    }
    const item = ITEM.exec(line)
    if (item) {
      const indent = widthOf(item[1]!)
      let last = i
      for (let n = i + 1; n < lines.length; n++) {
        if (!lines[n]!.trim()) continue
        if (widthOf(/^[ \t]*/.exec(lines[n]!)![0]) <= indent) break
        last = n
      }
      if (last > i) out.push({ line: i, last, kind: 'list', level: 0 })
      continue
    }
    // "To check:" and then a list.
    if (/^[^\s>|]/.test(line)) {
      const first = lines[i + 1]?.trim() ? i + 1 : i + 2
      if (!ITEM.test(lines[first] ?? '')) continue
      let last = first
      for (let n = first + 1; n < lines.length && (ITEM.test(lines[n]!) || /^[ \t]+\S/.test(lines[n]!) || (!lines[n]!.trim() && ITEM.test(lines[n + 1] ?? ''))); n++) last = n
      if (last - first >= 2) out.push({ line: i, last, kind: 'list', level: 0 })
    }
  }
  close(0, lines.length - 1)
  return out.filter(f => f.last > f.line)
}

const known = new WeakMap<Text, Fold[]>()
function foldsOf(doc: Text): Fold[] {
  let list = known.get(doc)
  if (!list) known.set(doc, (list = findFolds(doc.toString().split('\n'))))
  return list
}
const rangeOf = (doc: Text, f: Fold) => ({ from: doc.line(f.line + 1).to, to: doc.line(f.last + 1).to })
/** Whether this fold is closed. */
function isClosed(state: EditorState, from: number): { from: number; to: number } | null {
  let found: { from: number; to: number } | null = null
  foldedRanges(state).between(from, from, (a, b) => { if (a === from) found = { from: a, to: b } })
  return found
}

function toggle(view: EditorView, f: Fold): boolean {
  const range = rangeOf(view.state.doc, f)
  const closed = isClosed(view.state, range.from)
  const { main } = view.state.selection
  view.dispatch({
    effects: closed ? unfoldEffect.of(closed) : foldEffect.of(range),
    // A cursor inside would open it again with the next key.
    ...(!closed && main.head > range.from && main.head <= range.to && { selection: { anchor: range.from } }),
  })
  return true
}
/** Collapses what the cursor is in, or opens it again. */
export const toggleFold: Command = view => {
  const { doc, selection } = view.state
  const line = doc.lineAt(selection.main.head).number - 1
  const f = foldsOf(doc).findLast(x => x.line <= line && x.last >= line)
  return f ? toggle(view, f) : false
}
/** Collapses everything, or opens everything if something is collapsed. The title of the note stays open. */
export const toggleAllFolds: Command = view => {
  const { state } = view
  if (foldedRanges(state).size) return unfoldAll(view)
  const folds = foldsOf(state.doc)
  const headings = folds.filter(f => f.kind === 'heading')
  const top = Math.min(...headings.map(h => h.level))
  const title = headings.filter(h => h.level === top).length === 1 && headings.length > 1 ? headings.find(h => h.level === top) : undefined
  const wanted = headings.length ? headings.filter(h => h !== title) : folds
  if (!wanted.length) return false
  const ranges = wanted.map(f => rangeOf(state.doc, f))
  const { head } = state.selection.main
  // A cursor inside of one of them would open it again.
  const inside = ranges.find(r => head > r.from && head <= r.to)
  view.dispatch({ effects: ranges.map(r => foldEffect.of(r)), ...(inside && { selection: { anchor: inside.from } }) })
  return true
}

/** The first lines of what is collapsed. They find their place again even if the note was changed elsewhere. */
export function foldKeys(state: EditorState): string[] {
  const out: string[] = []
  for (const i = foldedRanges(state).iter(); i.value; i.next()) out.push(state.doc.lineAt(i.from).text.trim())
  return out
}
/** Collapses what was collapsed last time. Without a memory, only what the note itself asks for. */
export function restoreFolds(view: EditorView, keys: string[] | null) {
  const { doc } = view.state
  const wanted = new Set(keys)
  const effects = foldsOf(doc).filter(f => (keys ? wanted.has(doc.line(f.line + 1).text.trim()) : f.closed)).map(f => foldEffect.of(rangeOf(doc, f)))
  if (effects.length) view.dispatch({ effects })
}

const CHEVRON = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'
class Mark extends WidgetType {
  closed: boolean
  constructor(closed: boolean) { super(); this.closed = closed }
  override eq(o: Mark) { return o.closed === this.closed }
  toDOM(view: EditorView) {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'fold-mark'
    b.tabIndex = -1
    b.innerHTML = CHEVRON
    b.setAttribute('aria-expanded', String(!this.closed))
    b.setAttribute('aria-label', this.closed ? t`Open this part` : t`Collapse this part`)
    // The cursor and the keyboard of a phone stay as they are.
    b.addEventListener('mousedown', e => e.preventDefault())
    b.addEventListener('click', e => {
      e.preventDefault()
      const line = view.state.doc.lineAt(view.posAtDOM(b)).number - 1
      const f = foldsOf(view.state.doc).find(x => x.line === line)
      if (f) toggle(view, f)
    })
    return b
  }
  override ignoreEvent() { return true }
}
const [opened, closed] = [false, true].map(c => Decoration.widget({ widget: new Mark(c), side: -1 }))
const [canFold, isFolded] = ['md-foldable', 'md-foldable md-folded'].map(c => Decoration.line({ class: c }))
function marks(view: EditorView): DecorationSet {
  const { state } = view
  const out: Range<Decoration>[] = []
  const { from, to } = view.viewport
  for (const f of foldsOf(state.doc)) {
    const line = state.doc.line(f.line + 1)
    if (line.from < from || line.from > to) continue
    const shut = isClosed(state, line.to)
    out.push((shut ? isFolded! : canFold!).range(line.from), (shut ? closed! : opened!).range(line.from))
  }
  return Decoration.set(out, true)
}
const changed = (u: ViewUpdate) => u.startState.field(foldState, false) !== u.state.field(foldState, false)

export const folding = (remember?: (keys: string[]) => void) => [
  codeFolding({
    preparePlaceholder: (state, { from, to }) => state.doc.lineAt(to).number - state.doc.lineAt(from).number,
    placeholderDOM: (_view, open, lines: number) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'fold-more'
      b.textContent = `… ${lines}`
      const name = lines === 1 ? t`Show 1 hidden line` : t`Show ${lines} hidden lines`
      b.title = name
      b.setAttribute('aria-label', name)
      b.addEventListener('mousedown', e => e.preventDefault())
      b.onclick = open
      return b
    },
  }),
  ViewPlugin.fromClass(class {
    decorations: DecorationSet
    constructor(view: EditorView) { this.decorations = marks(view) }
    update(u: ViewUpdate) { if (u.docChanged || u.viewportChanged || changed(u)) this.decorations = marks(u.view) }
  }, { decorations: v => v.decorations }),
  EditorView.updateListener.of(u => {
    if (remember && u.transactions.some(tr => tr.effects.some((e: StateEffect<unknown>) => e.is(foldEffect) || e.is(unfoldEffect)))) remember(foldKeys(u.state))
  }),
]

// ---- What stays collapsed on this device ----

const KEPT = 200
const read = (dbName: string): Record<string, string[]> => { try { return JSON.parse(localStorage.getItem('samidian-folds:' + dbName) ?? '{}') as Record<string, string[]> } catch { return {} } }
export const foldsKept = (dbName: string, path: string): string[] | null => { const list = read(dbName)[path]; return Array.isArray(list) ? list : null }
export function keepFolds(dbName: string, path: string, keys: string[]) {
  const { [path]: _, ...others } = read(dbName)
  try { localStorage.setItem('samidian-folds:' + dbName, JSON.stringify(Object.fromEntries([...Object.entries(others).slice(1 - KEPT), [path, keys]]))) } catch { /* no space; nothing gets lost */ }
}

// ---- The reading view ----

const levelOf = (el: Element) => Number(/^H([1-6])$/.exec(el.tagName)?.[1] ?? 0)
/** Adds the buttons to a finished note. `shut` holds the names of what is collapsed. */
export function foldReading(root: HTMLElement, shut: Set<string>) {
  const button = (el: HTMLElement) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'fold-mark'
    b.innerHTML = CHEVRON
    el.classList.add('md-foldable')
    el.prepend(b)
    return b
  }
  const show = () => {
    let hide = 0
    for (const el of root.children) {
      const level = levelOf(el)
      if (level && level <= hide) hide = 0
      el.classList.toggle('folded-away', hide > 0)
      const own = level > 0 && shut.has(nameOf(el))
      if (own && !hide) hide = level
      if (level) state(el, own)
    }
    for (const li of root.querySelectorAll<HTMLElement>('li.md-foldable')) state(li, shut.has(nameOf(li)))
  }
  const state = (el: Element, own: boolean) => {
    el.classList.toggle('md-folded', own)
    const b = el.querySelector(':scope > .fold-mark')
    b?.setAttribute('aria-expanded', String(!own))
    b?.setAttribute('aria-label', own ? t`Open this part` : t`Collapse this part`)
  }
  const names = new Map<Element, string>()
  const nameOf = (el: Element) => names.get(el) ?? ''
  const add = (el: HTMLElement, name: string) => {
    names.set(el, name)
    button(el).addEventListener('click', e => {
      e.stopPropagation()
      if (!shut.delete(name)) shut.add(name)
      show()
    })
  }
  const blocks = [...root.children]
  blocks.forEach((el, i) => { const next = blocks[i + 1]; if (levelOf(el) && next && !(levelOf(next) && levelOf(next) <= levelOf(el))) add(el as HTMLElement, `${el.tagName} ${el.textContent}`) })
  for (const li of root.querySelectorAll<HTMLElement>('li:not(.note-embed li)')) {
    if (li.querySelector(':scope > ul, :scope > ol')) add(li, `LI ${[...li.childNodes].filter(n => !/^[UO]L$/.test(n.nodeName)).map(n => n.textContent).join('').trim()}`)
  }
  show()
  /** Opens everything around a place, so that it can be seen. */
  return (el: Element) => {
    let top: Element = el
    while (top.parentElement && top.parentElement !== root) { shut.delete(nameOf(top)); top = top.parentElement }
    let level = 7
    for (let e = top.previousElementSibling; e; e = e.previousElementSibling) {
      const l = levelOf(e)
      if (l && l < (levelOf(top) || 7) && l < level) { shut.delete(nameOf(e)); level = l }
    }
    show()
  }
}
