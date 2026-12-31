import { t } from './i18n.ts'
import { Facet, StateEffect, StateField, type EditorState, type Range, type Transaction } from '@codemirror/state'
import { Decoration, EditorView, keymap, WidgetType, type DecorationSet } from '@codemirror/view'
import { findMathSpans } from './cards/math.ts'
import { searchPanelOpen } from '@codemirror/search'
import { findTables } from './table.ts'
import { boxLines, boxLinesOf, showBoxes } from './cards/boxLines.ts'
import { cardsOf } from './simple/cards.ts'
import { followInside, linkHost } from './wikilinks.ts'
import { frontmatterEnd, isUntouched, justOpened } from './livePreview.ts'
import { readProperties } from './properties.ts'
import { showBase } from './bases/showBase.ts'
import { showQuery } from './queries.ts'
import { enrich, showDiagram, showMath } from './rich.ts'

/** Whether the YAML at the top shows as one compact line. */
export const compactProperties = Facet.define<boolean, boolean>({ combine: v => v[0] ?? false })

function propertyLine(code: string): HTMLElement {
  const el = document.createElement('div')
  el.className = 'property-line'
  el.title = t`Properties. Choose them to edit the text, or open the details`
  const list = readProperties(code + '\n')
  for (const p of list ?? []) {
    const box = document.createElement('span')
    const key = document.createElement('span')
    key.textContent = p.key
    const value = p.kind === 'complex' ? '…' : Array.isArray(p.value) ? p.value.join(', ') : p.value === true ? t`yes` : p.value === false ? t`no` : String(p.value ?? '')
    box.append(key, value.length > 80 ? value.slice(0, 80) + '…' : value)
    el.append(box)
  }
  if (!list?.length) el.textContent = t`Properties`
  return el
}

/** A flashcard with its question above its answer. */
function showCard(code: string, html: (text: string) => string): HTMLElement {
  const { front, back, both } = JSON.parse(code) as { front: string; back: string; both: boolean }
  // Around it, because the editor has to know its margin.
  const box = document.createElement('div')
  box.className = 'note-card'
  const card = document.createElement('div')
  card.setAttribute('role', 'group')
  card.setAttribute('aria-label', t`Flashcard`)
  card.title = t`Flashcard. Choose it to change the text`
  for (const text of [front, back]) {
    const side = document.createElement('div')
    side.className = 'md'
    side.innerHTML = html(text)
    card.append(side)
  }
  if (both) card.append(Object.assign(document.createElement('small'), { textContent: t`Is asked in both directions` }))
  box.append(card)
  return box
}

/** Formulas and diagrams in the editor. They turn into their source when the cursor is in them. */
interface Rich { from: number; to: number; kind: 'math' | 'display' | 'diagram' | 'properties' | 'table' | 'query' | 'base' | 'card' | 'boxes'; code: string; block: boolean }

class RichWidget extends WidgetType {
  rich: Rich
  #size: ResizeObserver | null = null
  constructor(rich: Rich) { super(); this.rich = rich }
  override eq(o: RichWidget) { return o.rich.code === this.rich.code && o.rich.kind === this.rich.kind && o.rich.block === this.rich.block }
  toDOM(view: EditorView) {
    const { kind, code, block } = this.rich
    if (kind === 'properties') return propertyLine(code)
    if (kind === 'boxes') {
      const { target, words } = JSON.parse(code) as { target: string; words: string[] }
      const edit = view.state.facet(linkHost)?.boxes
      return showBoxes(words, edit ? () => edit(target) : null)
    }
    if (kind === 'table' || kind === 'card') {
      const html = (text: string) => view.state.facet(linkHost)?.html(text) ?? ''
      const box = kind === 'card' ? showCard(code, html) : document.createElement('div')
      if (kind === 'table') {
        box.className = 'md table-block'
        box.innerHTML = html(code)
      }
      void enrich(box, false)
      followInside(box)
      for (const img of box.querySelectorAll('img')) img.addEventListener('load', () => view.requestMeasure())
      return box
    }
    if (kind === 'query' || kind === 'base') {
      // Around it, because its own size and margin have to be known to the editor.
      const box = document.createElement('div')
      const list = document.createElement('div')
      box.append(list)
      ;(kind === 'base' ? showBase : showQuery)(list, code, view.dom.closest<HTMLElement>('[data-note]')?.dataset.note)
      followInside(box)
      if (typeof ResizeObserver !== 'undefined') { this.#size = new ResizeObserver(() => view.requestMeasure()); this.#size.observe(box) }
      return box
    }
    const el = document.createElement(block ? 'div' : 'span')
    el.className = kind === 'diagram' ? 'diagram' : block ? 'math-block' : 'math'
    const done = kind === 'diagram' ? showDiagram(el, code) : showMath(el, code, kind === 'display')
    // The size is only known now.
    void done?.then(() => view.requestMeasure())
    return el
  }
  override destroy() { this.#size?.disconnect(); this.#size = null }
  // The button needs its click.
  override ignoreEvent(e: Event) { return this.rich.kind === 'boxes' && (e.target as Element).closest?.('button') != null }
}

export function findRich(state: EditorState): Rich[] {
  // Not sliceDoc: with CRLF line ends its positions would not fit.
  const text = state.doc.toString()
  const fm = frontmatterEnd(state)
  const out: Rich[] = []
  if (fm && state.facet(compactProperties)) out.push({ from: 0, to: fm, kind: 'properties', code: text.slice(0, fm), block: true })
  if (text.includes('$')) {
    for (const { start, end } of findMathSpans(' '.repeat(fm) + text.slice(fm))) {
      const display = text.startsWith('$$', start)
      const code = display ? text.slice(start + 2, end - 2) : text.slice(start + 1, end - 1)
      if (!code.trim()) continue
      const [first, last] = [state.doc.lineAt(start), state.doc.lineAt(end)]
      const block = display && first.from === start && last.to === end
      if (first.number !== last.number && !block) continue
      out.push({ from: start, to: end, kind: display ? 'display' : 'math', code, block })
    }
  }
  if (/^[ \t]*\|?[ \t]*:?-+:?[ \t]*\|/m.test(text) && state.facet(linkHost)) {
    for (const t of findTables(text.split('\n'))) {
      const [from, to] = [state.doc.line(t.first + 1).from, state.doc.line(t.last + 1).to]
      if (from >= fm) out.push({ from, to, kind: 'table', code: text.slice(from, to), block: true })
    }
  }
  if (/^(?:```|~~~).*(?:mermaid|query|base)/im.test(text)) {
    for (const m of text.matchAll(/^(`{3,}|~{3,})[ \t]*(mermaid|query|base)[ \t]*\n([\s\S]*?)\n\1[ \t]*$/gim)) {
      if (m[3]!.trim()) out.push({ from: m.index, to: m.index + m[0].length, kind: ({ query: 'query', base: 'base' } as const)[m[2]!.toLowerCase()] ?? 'diagram', code: m[3]!, block: true })
    }
  }
  for (const c of cardsOf(state)) if (c.sides) out.push({ from: c.from, to: c.to, kind: 'card', code: JSON.stringify(c.sides), block: true })
  for (const b of boxLinesOf(state)) out.push({ from: b.from, to: b.to, kind: 'boxes', code: JSON.stringify({ target: b.target, words: b.words }), block: true })
  // Of two that start together, the longer one contains the other.
  return out.sort((a, b) => a.from - b.from || b.to - a.to)
}

interface Value { rich: Rich[]; focused: boolean; deco: DecorationSet }
const setFocus = StateEffect.define<boolean>()

function build(state: EditorState, rich: Rich[], focused: boolean): Value {
  const deco: Range<Decoration>[] = []
  focused ||= searchPanelOpen(state)
  let covered = -1
  for (const r of rich) {
    // A formula inside a finished table belongs to the table.
    if (r.from < covered) continue
    // Their text is only of use to somebody who searches in it.
    if ((r.kind === 'boxes' ? searchPanelOpen(state) : focused && !isUntouched(state)) && state.selection.ranges.some(s => s.from <= r.to && s.to >= r.from)) continue
    if (r.block) covered = r.to
    deco.push(Decoration.replace({ widget: new RichWidget(r), block: r.block }).range(r.from, r.to))
  }
  return { rich, focused, deco: Decoration.set(deco) }
}

const field = StateField.define<Value>({
  create: state => build(state, findRich(state), false),
  update(v, tr: Transaction) {
    let { focused } = v
    for (const e of tr.effects) if (e.is(setFocus)) focused = e.value
    const switched = tr.startState.facet(compactProperties) !== tr.state.facet(compactProperties) || searchPanelOpen(tr.startState) !== searchPanelOpen(tr.state)
      || cardsOf(tr.startState) !== cardsOf(tr.state)
    if (!tr.docChanged && !tr.selection && !switched && focused === v.focused && !tr.effects.some(e => e.is(justOpened))) return v
    const rich = tr.docChanged || switched ? findRich(tr.state) : v.rich
    return rich.length ? build(tr.state, rich, focused) : { rich, focused, deco: Decoration.none }
  },
  provide: f => [EditorView.decorations.from(f, v => v.deco), EditorView.atomicRanges.of(view => {
    const v = view.state.field(f, false)
    return v?.rich.some(r => r.kind === 'boxes') ? v.deco.update({ filter: (_a, _b, d) => (d.spec.widget as RichWidget).rich.kind === 'boxes' }) : Decoration.none
  })],
})

/** Arrow keys would jump over a formula or diagram. This stops in it, so it can be edited without a mouse. */
const step = (forward: boolean) => (view: EditorView) => {
  const { main } = view.state.selection
  if (!main.empty) return false
  const to = view.moveVertically(main, forward).head
  const blocks = view.state.field(field).rich.filter(r => r.block && r.kind !== 'boxes' && (forward ? r.from > main.head && r.from <= to + 1 : r.to < main.head && r.to >= to - 1))
  const next = forward ? blocks[0] : blocks.at(-1)
  if (!next) return false
  view.dispatch({ selection: { anchor: forward ? next.from : next.to }, scrollIntoView: true, userEvent: 'select' })
  return true
}

export const richBlocks = [
  boxLines,
  field,
  EditorView.focusChangeEffect.of((_, focused) => setFocus.of(focused)),
  // After a quick change between reading and writing, the news that the focus is gone can arrive after it is back.
  // Then a click on a formula, table or diagram would no longer lead to its text.
  EditorView.updateListener.of(({ view }) => {
    const wrong = () => view.state.field(field, false)?.focused === !view.hasFocus
    if (wrong()) setTimeout(() => { if (view.dom.isConnected && wrong()) view.dispatch({ effects: setFocus.of(view.hasFocus) }) }, 20)
  }),
  keymap.of([{ key: 'ArrowDown', run: step(true) }, { key: 'ArrowUp', run: step(false) }]),
]
