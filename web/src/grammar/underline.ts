/** Underlines in the editor what the grammar server finds, and offers what to write instead. */
import { StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state'
import { Decoration, EditorView, showTooltip, ViewPlugin, type Command, type DecorationSet, type Tooltip, type ViewUpdate } from '@codemirror/view'
import { api, ApiError } from '../api.ts'
import { onForget } from '../forget.ts'
import { language, t } from '../i18n.ts'
import { readProperties } from '../properties.ts'
import type { Settings } from '../settings/schema.ts'
import { settings } from '../settings/store.ts'
import { batchesOf, blocksOf, sortOut, wanted, type Problem } from './text.ts'

interface Found extends Problem { word: string; block: string }
/** What was found in a block of text, for each language. Also used by other notes, and when a note is opened again. */
const known = new Map<string, Problem[]>()
const KEEP = 3000
/** Passed over until the app starts again. */
const ignored = new Set<string>()
onForget(() => { known.clear(); ignored.clear(); broken = '' })
/** Said once, not with every word. */
let broken = ''
/** Sent to the window with what is wrong. */
export const GRAMMAR_PROBLEM = 'topaz-grammar-problem'

const setFound = StateEffect.define<Found[]>()
const showAt = StateEffect.define<number | null>()
const look = { spelling: Decoration.mark({ class: 'grammar spelling' }), grammar: Decoration.mark({ class: 'grammar' }), style: Decoration.mark({ class: 'grammar style' }) }
interface Shown { list: Found[]; marks: DecorationSet; at: number | null }
const draw = (list: Found[]) => Decoration.set(list.map(p => look[p.kind].range(p.from, p.to)), true)

const field = StateField.define<Shown>({
  create: () => ({ list: [], marks: Decoration.none, at: null }),
  update(s, tr) {
    let { list, at } = s
    if (tr.docChanged) {
      // What was changed is no longer the same problem.
      list = list.flatMap(p => {
        if (tr.changes.touchesRange(p.from, p.to)) return []
        return [{ ...p, from: tr.changes.mapPos(p.from, 1), to: tr.changes.mapPos(p.to, -1) }]
      })
      at = null
    }
    for (const e of tr.effects) {
      if (e.is(setFound)) { const open = at === null ? null : list[at]; list = e.value; at = open ? list.findIndex(p => p.from === open.from && p.rule === open.rule) : null; if (at === -1) at = null }
      else if (e.is(showAt)) at = e.value
    }
    if (tr.selection && at !== null && !tr.effects.some(e => e.is(showAt))) at = null
    return list === s.list && at === s.at ? s : { list, marks: list === s.list ? s.marks : draw(list), at }
  },
  provide: f => [EditorView.decorations.from(f, s => s.marks), showTooltip.from(f, s => (s.at === null || !s.list[s.at] ? null : tipFor(s.list[s.at]!)))],
})

const tips = new WeakMap<Found, Tooltip>()
function tipFor(p: Found): Tooltip {
  let tip = tips.get(p)
  if (!tip) tips.set(p, (tip = { pos: p.from, end: p.to, above: false, create: view => ({ dom: box(view, p) }) }))
  return tip
}
function box(view: EditorView, p: Found): HTMLElement {
  const dom = document.createElement('div')
  dom.className = 'grammar-tip'
  dom.setAttribute('role', 'dialog')
  dom.setAttribute('aria-label', t`Grammar and style`)
  dom.append(Object.assign(document.createElement('p'), { textContent: p.message }))
  const row = (cls: string) => dom.appendChild(Object.assign(document.createElement('div'), { className: cls }))
  const button = (into: HTMLElement, text: string, run: () => void) => { const b = into.appendChild(Object.assign(document.createElement('button'), { type: 'button', textContent: text })); b.onclick = () => { run(); view.focus() } }
  const replace = (text: string) => { const now = view.state.field(field).list.find(x => x === p); if (now) view.dispatch({ changes: { from: p.from, to: p.to, insert: text }, selection: { anchor: p.from + text.length }, userEvent: 'input.grammar' }) }
  if (p.instead.length) { const r = row('grammar-instead'); for (const text of p.instead.slice(0, 6)) button(r, text.trim() ? text : text === '' ? t`Delete` : '␣', () => replace(text)) }
  const r = row('grammar-more')
  if (p.kind === 'spelling') button(r, t`Add to dictionary`, () => { settings.set('grammarWords', [...new Set([...settings.get().grammarWords, p.word])].slice(-2000)); refresh(view) })
  else button(r, t`Never check this rule`, () => { settings.set('grammarOff', [...new Set([...settings.get().grammarOff, p.rule])].slice(-200)); refresh(view) })
  button(r, t`Ignore`, () => { ignored.add(keyOf(p)); refresh(view) })
  // On a phone, a tap on it would close the keyboard.
  dom.onmousedown = e => e.preventDefault()
  return dom
}
const keyOf = (p: Found) => `${p.rule} ${p.word} ${p.block}`
const refresh = (view: EditorView) => view.dispatch({ effects: [showAt.of(null), setFound.of(collect(view.state))] })

/** The language of a note is in its properties, or else found out by the server. */
const LANGS: Record<string, string> = { de: '', en: '', german: 'de', deutsch: 'de', english: 'en', englisch: 'en' }
export function languageOf(text: string, s: Settings): string {
  const v = readProperties(text)?.find(p => /^(?:lang|language|sprache)$/i.test(p.key))?.value
  if (typeof v !== 'string' || !/^[a-z]{2,10}(-[A-Za-z]{2})?$/i.test(v.trim())) return 'auto'
  const code = LANGS[v.trim().toLowerCase()] || v.trim()
  return code.toLowerCase() === 'de' ? s.grammarGerman : code.toLowerCase() === 'en' ? s.grammarEnglish : code
}
/** The language that a note was found to be in, so that a short new sentence in it is not taken for another one. */
const languages = new WeakMap<EditorView, { code: string; of: number }>()

/** Everything that is known about the text as it is now. */
function collect(state: EditorState): Found[] {
  const s = settings.get()
  const [words, off] = [new Set(s.grammarWords), new Set(s.grammarOff)]
  return blocksOf(state.doc.toString()).flatMap(b => (known.get(keyFor(b.text, s)) ?? []).flatMap(p => {
    const word = b.text.slice(p.from, p.to)
    const found: Found = { ...p, from: b.from + p.from, to: b.from + p.to, word, block: b.text }
    return wanted(p, word, b, words, off) && !ignored.has(keyOf(found)) ? [found] : []
  })).sort((a, b) => a.from - b.from || a.to - b.to)
}
const keyFor = (text: string, s: Settings) => `${s.grammarPicky} ${s.grammarGerman} ${s.grammarEnglish} ${text}`

const checker = ViewPlugin.fromClass(class {
  view: EditorView
  timer: ReturnType<typeof setTimeout> | undefined
  running = false
  gone = false
  constructor(view: EditorView) { this.view = view; this.later(400) }
  update(u: ViewUpdate) { if (u.docChanged) this.later(1100) }
  destroy() { this.gone = true; clearTimeout(this.timer) }
  later(ms: number) { clearTimeout(this.timer); this.timer = setTimeout(() => void this.check(), ms) }

  async check() {
    if (this.running || this.gone) return
    const s = settings.get()
    const text = this.view.state.doc.toString()
    const missing = [...new Set(blocksOf(text).map(b => b.text))].filter(b => !known.has(keyFor(b, s)))
    this.show()
    if (!missing.length) return
    this.running = true
    let failed = false
    try {
      for (const batch of batchesOf(missing)) {
        const found = languages.get(this.view)
        let code = languageOf(text, s)
        const size = batch.blocks.reduce((n, b) => n + b.length, 0)
        if (code === 'auto' && found && (size < 300 || size < found.of)) code = found.code
        const r = await api.checkGrammar({ pieces: batch.pieces, language: code, variants: [s.grammarGerman, s.grammarEnglish], picky: s.grammarPicky, mother: language === 'de' ? 'de-CH' : 'en-GB' })
        if (this.gone) return
        if (code === 'auto' && size > 60) languages.set(this.view, { code: r.language, of: size })
        sortOut(batch, r.problems).forEach((list, i) => known.set(keyFor(batch.blocks[i]!, s), list))
        while (known.size > KEEP) known.delete(known.keys().next().value!)
        broken = ''
        this.show()
      }
      // Too long to be checked. They are not asked for again.
      for (const b of missing) if (!known.has(keyFor(b, s))) known.set(keyFor(b, s), [])
    } catch (e) {
      failed = true
      const message = e instanceof ApiError && e.status !== 0 ? e.message : ''
      if (message && message !== broken) { broken = message; window.dispatchEvent(new CustomEvent(GRAMMAR_PROBLEM, { detail: message })) }
    } finally { this.running = false }
    if (this.gone) return
    // It was changed in the meantime, or there was no connection.
    if (failed) this.later(30_000)
    else if (this.view.state.doc.toString() !== text) this.later(600)
  }
  show() {
    const next = collect(this.view.state)
    const now = this.view.state.field(field).list
    if (next.length !== now.length || next.some((p, i) => p.from !== now[i]!.from || p.to !== now[i]!.to || p.rule !== now[i]!.rule)) this.view.dispatch({ effects: setFound.of(next) })
  }
})

/** Goes to the next problem after the cursor, and starts again at the end. False if there is none. */
export const nextProblem: Command = view => {
  const s = view.state.field(field, false)
  if (!s?.list.length) return false
  const from = s.at !== null ? s.list[s.at]!.from + 1 : view.state.selection.main.head
  const i = Math.max(0, s.list.findIndex(p => p.from >= from))
  const p = s.list[i]!
  view.dispatch({ selection: { anchor: p.from }, effects: [showAt.of(i), EditorView.scrollIntoView(p.from, { y: 'center' })] })
  view.focus()
  return true
}

export const grammar: Extension = [field, checker, EditorView.domEventHandlers({
  click(e, view) {
    if (!(e.target as HTMLElement).closest('.grammar')) return false
    const pos = view.posAtCoords({ x: e.clientX, y: e.clientY })
    const i = pos === null ? -1 : view.state.field(field).list.findIndex(p => pos >= p.from && pos <= p.to)
    if (i < 0 || !view.state.selection.main.empty) return false
    view.dispatch({ effects: showAt.of(i) })
    return false
  },
  keydown(e, view) {
    if (e.key !== 'Escape' || view.state.field(field).at === null) return false
    view.dispatch({ effects: showAt.of(null) })
    return true
  },
})]
