import { t } from './i18n.ts'
import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete'
import { byName, type Mark } from './fuzzy.ts'
import { syntaxTree } from '@codemirror/language'
import { searchPanelOpen } from '@codemirror/search'
import { Facet, StateEffect, type Range } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { jumpToFootnote } from './footnotes.ts'
import type { InkStore } from './ink/store.ts'
import { enrich } from './rich.ts'
import { inCode } from './code.ts'
import { frontmatterEnd, isUntouched, justOpened, showsSource } from './livePreview.ts'
import { findWikilinks, folderOf, isAttachment, mediaKind, nameOf } from './links.ts'
import type { Question } from './cards/parse.ts'
import { TAG } from './meta.ts'

export interface LinkHost {
  resolve(target: string): string | null
  /** Address of an image or other file, or null if there is none. */
  file(target: string): string | null
  /** All notes, or all files, with the shortest link text for each. */
  suggestions(files: boolean): { path: string; link: string; alias?: string }[]
  /** Markdown as finished HTML, with the links and images of this note. */
  html(text: string): string
  /** An embedded note as HTML, or null. */
  embed(target: string, heading: string): { title: string; html: string } | null
  follow(target: string, heading: string, how?: 'here' | 'tab' | 'beside'): void
  searchTag(tag: string): void
  /** Uploads files and puts them where the cursor is. */
  attach(files: File[]): void
  /** Lets the user choose a template or a file. */
  insert?(what: 'template' | 'file' | 'table' | 'record' | 'drawing'): void
  /** Ticks a line of a run, which also goes into its log. False for any other note. */
  tick?(raw: string, line: number): boolean
  /** What is written by hand on the page. */
  ink?: { store: InkStore; note: string }
  /** The flashcards in the text of this note, for the simple mode. */
  cards?(text: string): Question[]
  /** Opens the boxes over a picture of this note, to change them. */
  boxes?(target: string): void
  /** Keeps what is collapsed for the next time. */
  folded?(keys: string[]): void
}
export const linkHost = Facet.define<LinkHost, LinkHost | null>({ combine: v => v[0] ?? null })
/** Send after notes were added or renamed, to update which links lead somewhere. */
export const refreshLinks = StateEffect.define<null>()

const hide = Decoration.replace({})

class Media extends WidgetType {
  url: string
  name: string
  width: number
  constructor(url: string, name: string, width: number) { super(); this.url = url; this.name = name; this.width = width }
  override eq(o: Media) { return o.url === this.url && o.width === this.width && o.name === this.name }
  toDOM(view: EditorView) {
    const box = document.createElement('span')
    box.className = 'md-media'
    const kind = mediaKind(this.name)!
    const el = document.createElement(kind === 'image' ? 'img' : kind)
    if (el instanceof HTMLImageElement) el.alt = this.name.split('/').at(-1)!
    else { el.controls = true; el.preload = 'metadata' }
    if (this.width) el.style.width = this.width + 'px'
    const measure = () => view.requestMeasure()
    el.addEventListener(kind === 'image' ? 'load' : 'loadedmetadata', measure)
    el.addEventListener('error', () => {
      box.textContent = navigator.onLine ? t`“${this.name}” cannot be shown` : t`“${this.name}” is not on this device yet`
      box.classList.add('muted')
      measure()
    })
    el.src = this.url
    box.append(el)
    return box
  }
  // Clicking an image shows its text, but a player needs its clicks.
  override ignoreEvent() { return mediaKind(this.name) !== 'image' }
}
/** Links in finished HTML inside the editor. */
export function followInside(box: HTMLElement, own: (a: HTMLAnchorElement) => boolean = () => false) {
  box.addEventListener('mousedown', e => {
    const el = e.target as HTMLElement
    const a = el.closest('a')
    if ((!a && !el.closest('summary')) || e.button !== 0) return
    // Otherwise the cursor would move into the text of the embed.
    e.preventDefault()
    e.stopPropagation()
    if (!a || own(a) || jumpToFootnote(a)) return
    const href = a.getAttribute('href')
    if (href?.startsWith('#/')) location.hash = href
    else if (href && /^(https?|mailto):/i.test(href)) window.open(href, '_blank', 'noopener,noreferrer')
  })
  box.addEventListener('click', e => { if ((e.target as HTMLElement).closest('a')) e.preventDefault() })
}

class NoteEmbed extends WidgetType {
  title: string
  html: string
  open: () => void
  #size: ResizeObserver | null = null
  constructor(title: string, html: string, open: () => void) { super(); this.title = title; this.html = html; this.open = open }
  override eq(o: NoteEmbed) { return o.title === this.title && o.html === this.html }
  toDOM(view: EditorView) {
    const box = document.createElement('div')
    box.className = 'note-embed'
    const title = document.createElement('a')
    title.className = 'embed-title'
    title.textContent = this.title
    const body = document.createElement('div')
    body.className = 'md'
    body.innerHTML = this.html
    void enrich(body, true)
    box.append(title, body)
    followInside(box, a => { if (a !== title) return false; this.open(); return true })
    // Images and formulas arrive later.
    this.#size = new ResizeObserver(() => view.requestMeasure())
    this.#size.observe(box)
    return box
  }
  override destroy() { this.#size?.disconnect() }
  override ignoreEvent() { return false }
}
function decorateLinks(view: EditorView): DecorationSet {
  const { state } = view
  const host = state.facet(linkHost)
  const out: Range<Decoration>[] = []
  const fm = frontmatterEnd(state)
  const fresh = isUntouched(state)
  for (const { from, to } of view.visibleRanges) {
    const start = state.doc.lineAt(from).from
    // Not sliceDoc: with CRLF line ends its positions would not fit.
    const visible = state.doc.sliceString(start, to)
    const isActive = (pos: number) => {
      const line = state.doc.lineAt(pos)
      return showsSource(view) && state.selection.ranges.some(r => r.from <= line.to && r.to >= line.from)
    }
    let whole: string | undefined
    for (const m of visible.matchAll(/\[\^([^\]\s]+)\](:?)/g)) {
      const a = start + m.index
      const b = a + m[0].length
      if (a < fm || inCode(state, a)) continue
      if (m[2] && state.doc.lineAt(a).from === a) { out.push(Decoration.mark({ class: 'md-footnote-mark' }).range(a, b)); continue }
      whole ??= state.doc.toString()
      const at = whole.indexOf(`\n[^${m[1]}]:`)
      if (at < 0) continue
      const end = whole.indexOf('\n', at + 1)
      out.push(Decoration.mark({ class: 'md-footnote', attributes: { title: whole.slice(at + m[1]!.length + 5, end < 0 ? undefined : end).trim() } }).range(a + 2, a + 2 + m[1]!.length))
      if (!isActive(a)) out.push(hide.range(a, a + 2), hide.range(a + 2 + m[1]!.length, a + 3 + m[1]!.length))
    }
    for (const m of visible.matchAll(TAG)) {
      const a = start + m.index
      if (a >= fm && !inCode(state, a)) out.push(Decoration.mark({ class: 'md-tag', attributes: { 'data-tag': m[1]! } }).range(a, a + m[0].length))
    }
    for (const m of visible.matchAll(/==(?=[^\s=])([^=\n]*[^\s=])==(?!=)/g)) {
      const a = start + m.index
      const b = a + m[0].length
      if (a < fm || inCode(state, a)) continue
      out.push(Decoration.mark({ class: 'md-highlight' }).range(a + 2, b - 2))
      if (!isActive(a)) out.push(hide.range(a, a + 2), hide.range(b - 2, b))
    }
    for (const m of visible.matchAll(/!\[([^\]\n]*)\]\(<?([^()<>\n]+?)>?(?:\s+"[^"\n]*")?\)/g)) {
      const a = start + m.index
      if (a < fm || inCode(state, a) || (isActive(a) && !fresh)) continue
      const width = /(?:^|\|)(\d+)(?:x\d+)?$/.exec(m[1]!)?.[1]
      let target = m[2]!
      try { target = decodeURIComponent(target) } catch { /* a plain % sign */ }
      const url = /^[a-z][a-z0-9+.-]*:/i.test(target) || !mediaKind(target) ? null : host?.file(target)
      if (url) out.push(Decoration.replace({ widget: new Media(url, target, Number(width ?? 0)) }).range(a, a + m[0].length))
    }
    for (const l of findWikilinks(visible)) {
      const a = start + l.from
      const b = start + l.to
      // The visible part may begin inside a code block, so ask the syntax tree as well.
      if (inCode(state, a)) continue
      const active = isActive(a)
      const text = state.sliceDoc(a, b)
      const url = isAttachment(l.target) ? host?.file(l.target) ?? null : null
      if (url && text.startsWith('!') && mediaKind(l.target)) {
        if (!active || fresh) out.push(Decoration.replace({ widget: new Media(url, l.target, Number(/^(\d+)(x\d+)?$/.exec(l.alias)?.[1] ?? 0)) }).range(a, b))
        continue
      }
      const line = state.doc.lineAt(a)
      if ((!active || fresh) && text.startsWith('!') && !isAttachment(l.target) && line.text.trim() === text) {
        const found = host?.embed(l.target, l.heading)
        if (found) {
          out.push(Decoration.replace({ widget: new NoteEmbed(found.title, found.html, () => host!.follow(l.target, l.heading)) }).range(a, b))
          continue
        }
      }
      const missing = isAttachment(l.target) ? !url : host?.resolve(l.target) == null
      const pipe = l.alias ? text.indexOf('|') : -1
      const showFrom = a + (pipe >= 0 ? pipe + 1 : text.indexOf('[[') + 2)
      out.push(Decoration.mark({
        class: 'md-link md-wikilink' + (missing ? ' md-missing' : ''),
        attributes: { 'data-target': l.target, 'data-heading': l.heading },
      }).range(showFrom, b - 2))
      if (!active) out.push(hide.range(a, showFrom), hide.range(b - 2, b))
    }
  }
  return Decoration.set(out, true)
}

const plugin = ViewPlugin.fromClass(class {
  decorations: DecorationSet
  constructor(view: EditorView) { this.decorations = decorateLinks(view) }
  update(u: ViewUpdate) {
    if (u.docChanged || u.viewportChanged || u.selectionSet || u.focusChanged || syntaxTree(u.startState) !== syntaxTree(u.state) || searchPanelOpen(u.startState) !== searchPanelOpen(u.state)
      || u.transactions.some(t => t.effects.some(e => e.is(refreshLinks) || e.is(justOpened)))) this.decorations = decorateLinks(u.view)
  }
}, { decorations: v => v.decorations })

const files = EditorView.domEventHandlers({
  paste(e, view) {
    const data = e.clipboardData
    const host = view.state.facet(linkHost)
    // Office programs put a picture next to copied text. The text is what is wanted then.
    if (!host || !data?.files.length || data.types.includes('text/plain')) return false
    e.preventDefault()
    host.attach([...data.files])
    return true
  },
  drop(e, view) {
    const host = view.state.facet(linkHost)
    if (!host || !e.dataTransfer?.files.length) return false
    e.preventDefault()
    const pos = view.posAtCoords({ x: e.clientX, y: e.clientY })
    if (pos !== null) view.dispatch({ selection: { anchor: pos } })
    host.attach([...e.dataTransfer.files])
    return true
  },
})

/** A click follows a link, except on the line being edited, where it needs Ctrl or Cmd. */
const clicks = EditorView.domEventHandlers({
  mousedown(e, view) {
    const el = (e.target as HTMLElement).closest<HTMLElement>('.md-link, .md-tag')
    if (!el || e.button > 1 || e.shiftKey) return false
    if (e.button === 1) {
      if (el.dataset.target === undefined) return false
      e.preventDefault()
      view.state.facet(linkHost)?.follow(el.dataset.target, el.dataset.heading!, 'tab')
      return true
    }
    const line = view.state.doc.lineAt(view.posAtDOM(el))
    const head = view.state.selection.main.head
    if (view.hasFocus && head >= line.from && head <= line.to && !e.ctrlKey && !e.metaKey) return false
    e.preventDefault()
    const host = view.state.facet(linkHost)
    const url = el.dataset.href
    if (el.dataset.tag !== undefined) host?.searchTag(el.dataset.tag)
    else if (url === undefined) host?.follow(el.dataset.target!, el.dataset.heading!)
    else if (/^(https?|mailto):/i.test(url)) window.open(url, '_blank', 'noopener,noreferrer')
    else if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) {
      const [path, heading = ''] = url.replace(/^<|>$/g, '').split('#') as [string, string?]
      try { host?.follow(decodeURIComponent(path), decodeURIComponent(heading)) } catch { /* broken % escape */ }
    }
    return true
  },
})

export function completeLink(ctx: CompletionContext): CompletionResult | null {
  const typed = ctx.matchBefore(/!?\[\[[^[\]\n|#]*$/)
  const host = ctx.state.facet(linkHost)
  if (!typed || !host) return null
  const embed = typed.text.startsWith('!')
  const query = typed.text.slice(embed ? 3 : 2)
  const marks = new Map<Completion, Mark[]>()
  const options = byName(host.suggestions(embed), query, s => s.alias ?? nameOf(s.path)).map(({ item: { path, link, alias }, marks: m }) => {
    const option: Completion = {
      label: alias ?? nameOf(path),
      detail: alias ? nameOf(path) : folderOf(path),
      apply: (view, _c, from, to) => {
        const closed = view.state.sliceDoc(to, to + 2) === ']]'
        view.dispatch({ changes: { from, to, insert: closed ? link : link + ']]' }, selection: { anchor: from + link.length + 2 }, userEvent: 'input.complete' })
      },
    }
    marks.set(option, m)
    return option
  })
  if (!query.trim()) options.sort((a, b) => a.label.localeCompare(b.label))
  return {
    from: typed.from + (embed ? 3 : 2),
    // The names are filtered here and not by the editor, which knows neither typing mistakes nor "ubung" for "Übung".
    filter: false,
    getMatch: option => marks.get(option)?.flat() ?? [],
    options,
  }
}

export const linkLook = [plugin, clicks]
export const linkTools = files
