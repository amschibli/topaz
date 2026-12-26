import { t } from './i18n.ts'
import { syntaxTree } from '@codemirror/language'
import { searchPanelOpen } from '@codemirror/search'
import { StateEffect, StateField, Text, Transaction, type EditorState, type Range } from '@codemirror/state'
import { formatDate } from '../../shared/dates.ts'
import { settings } from './settings/store.ts'
import { nextTask } from './tasks/repeat.ts'
import { ticked } from './tasks/tasks.ts'
import { linkHost } from './wikilinks.ts'
import { calloutOf } from './callouts.ts'
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view'

class Bullet extends WidgetType {
  override eq() { return true }
  toDOM() {
    const s = document.createElement('span')
    s.className = 'md-bullet'
    s.textContent = '•'
    return s
  }
}
class Rule extends WidgetType {
  override eq() { return true }
  toDOM() {
    const s = document.createElement('span')
    s.className = 'md-rule'
    return s
  }
}
class Checkbox extends WidgetType {
  checked: boolean
  constructor(checked: boolean) { super(); this.checked = checked }
  override eq(o: Checkbox) { return o.checked === this.checked }
  toDOM(view: EditorView) {
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.className = 'md-task'
    box.checked = this.checked
    box.setAttribute('aria-label', t`Task done`)
    box.addEventListener('mousedown', e => e.preventDefault())
    box.addEventListener('click', e => {
      e.preventDefault()
      const pos = view.posAtDOM(box)
      const line = view.state.doc.lineAt(pos)
      if (view.state.facet(linkHost)?.tick?.(line.text, line.number - 1)) return
      // A repeating task goes on with the next one above it, as on the page with all tasks.
      const day = formatDate(new Date(), 'YYYY-MM-DD')
      const next = this.checked ? null : nextTask(line.text, day)
      if (next !== null) return view.dispatch({ changes: { from: line.from, to: line.to, insert: Text.of([next, ticked(line.text, day, settings.get().doneDate)]) }, userEvent: 'input' })
      view.dispatch({ changes: { from: pos + 1, to: pos + 2, insert: this.checked ? ' ' : 'x' } })
    })
    return box
  }
  override ignoreEvent() { return true }
}

/** A step of a runbook that was skipped or had a problem. */
class StepMark extends WidgetType {
  failed: boolean
  constructor(failed: boolean) { super(); this.failed = failed }
  override eq(o: StepMark) { return o.failed === this.failed }
  toDOM() { return stepMark(this.failed) }
}
export function stepMark(failed: boolean): HTMLElement {
  const s = document.createElement('span')
  s.className = `step-mark ${failed ? 'failed' : 'skipped'}`
  s.textContent = failed ? '!' : '–'
  s.setAttribute('role', 'img')
  s.setAttribute('aria-label', failed ? t`with a problem` : t`skipped`)
  return s
}

class Label extends WidgetType {
  text: string
  constructor(text: string) { super(); this.text = text }
  override eq(o: Label) { return o.text === this.text }
  toDOM() {
    const s = document.createElement('span')
    s.textContent = this.text
    return s
  }
}

const hide = Decoration.replace({})
const line = (cls: string) => Decoration.line({ class: cls })
/** Syntax characters that disappear unless the cursor is on their line. */
const HIDDEN = new Set(['EmphasisMark', 'StrikethroughMark', 'HeaderMark', 'QuoteMark'])

/** Send when a note is opened again. */
export const justOpened = StateEffect.define<null>()
/**
 * True until someone moves the cursor or writes. A note that was just opened has the cursor on its first line although nobody put
 * it there, so a picture on that line stays a picture.
 */
export const untouched = StateField.define<boolean>({
  create: () => true,
  update: (v, tr) => tr.effects.some(e => e.is(justOpened)) || (v && !tr.isUserEvent('select') && !(tr.docChanged && !tr.annotation(Transaction.remote)) && !(tr.selection && !tr.newSelection.main.empty)),
})
export const isUntouched = (state: EditorState) => state.field(untouched, false) ?? false

/** Whether the line with the cursor shows its source. A match of the search must be visible, too. */
export const showsSource = (view: EditorView) => view.hasFocus || searchPanelOpen(view.state)

/** End of the YAML block at the top of a note, or 0. */
export function frontmatterEnd(state: EditorState): number {
  if (state.doc.line(1).text.trimEnd() !== '---') return 0
  for (let n = 2; n <= Math.min(state.doc.lines, 200); n++) {
    const l = state.doc.line(n)
    if (l.text.trimEnd() === '---') return l.to
  }
  return 0
}

export function decorate(state: EditorState, ranges: readonly { from: number; to: number }[], focused = true): DecorationSet {
  const out: Range<Decoration>[] = []
  const doc = state.doc
  const isActive = (from: number, to: number) => focused && state.selection.ranges.some(r =>
    doc.lineAt(r.from).number <= doc.lineAt(to).number && doc.lineAt(r.to).number >= doc.lineAt(from).number)
  const eachLine = (from: number, to: number, cls: string) => {
    for (let n = doc.lineAt(from).number; n <= doc.lineAt(to).number; n++) out.push(line(cls).range(doc.line(n).from))
  }

  const fm = frontmatterEnd(state)
  if (fm) eachLine(0, fm, 'md-frontmatter')

  for (const { from, to } of ranges) {
    syntaxTree(state).iterate({
      from: Math.max(from, fm ? fm + 1 : 0), to,
      enter(node) {
        const { name } = node
        if (node.from < fm) return
        const active = isActive(node.from, node.to)
        const heading = /^(?:ATX|Setext)Heading(\d)$/.exec(name)
        if (heading) eachLine(node.from, node.to, `md-h md-h${heading[1]}`)
        else if (name === 'Blockquote') {
          const first = doc.lineAt(node.from)
          const start = node.from + /^>?\s?/.exec(doc.sliceString(node.from, first.to))![0].length
          const callout = calloutOf(doc.sliceString(start, first.to))
          eachLine(node.from, node.to, callout ? `md-quote md-callout callout-${callout.kind}` : 'md-quote')
          if (callout) {
            out.push(line('md-callout-title').range(first.from))
            if (!isActive(first.from, first.to)) out.push(Decoration.replace(start + callout.mark < first.to ? {} : { widget: new Label(callout.title) }).range(start, start + callout.mark))
          }
        } else if (name === 'Table') eachLine(node.from, node.to, 'md-table')
        else if (name === 'FencedCode' || name === 'CodeBlock') {
          eachLine(node.from, node.to, 'md-codeblock')
          // What is inside belongs to another language, which may even be Markdown.
          return false
        }
        else if (name === 'InlineCode') {
          out.push(Decoration.mark({ class: 'md-code' }).range(node.from, node.to))
          if (!active) for (const m of node.node.getChildren('CodeMark')) out.push(hide.range(m.from, m.to))
        } else if (name === 'HorizontalRule') {
          if (!active) out.push(Decoration.replace({ widget: new Rule() }).range(node.from, node.to))
        } else if (name === 'Link') {
          const marks = node.node.getChildren('LinkMark')
          // Only [text](url). Reference links and [[wikilinks]] keep their text.
          const url = node.node.getChild('URL')
          if (url && marks.length >= 2) {
            const [open, close] = marks as [typeof marks[0], typeof marks[0]]
            if (close!.from > open!.to) out.push(Decoration.mark({ class: 'md-link', attributes: { 'data-href': doc.sliceString(url.from, url.to) } }).range(open!.to, close!.from))
            // Replacing a line break is not allowed here, so links spanning lines stay as they are.
            if (!active && doc.lineAt(node.from).number === doc.lineAt(node.to).number) {
              out.push(hide.range(open!.from, open!.to), hide.range(close!.from, node.to))
            }
          }
        } else if (name === 'ListMark') {
          const isTask = node.node.parent?.getChild('Task')
          const step = /^ \[([-!])\](?= )/.exec(doc.sliceString(node.to, node.to + 5))
          if (step) {
            if (step[1] === '-') out.push(line('md-done').range(doc.lineAt(node.from).from))
            if (!active) out.push(Decoration.replace({ widget: new StepMark(step[1] === '!') }).range(/^[-*+]$/.test(doc.sliceString(node.from, node.to)) ? node.from : node.to + 1, node.to + 4))
          } else if (!active && /^[-*+]$/.test(doc.sliceString(node.from, node.to))) {
            if (isTask) out.push(hide.range(node.from, Math.min(node.to + 1, isTask.from)))
            else out.push(Decoration.replace({ widget: new Bullet() }).range(node.from, node.to))
          }
        } else if (name === 'TaskMarker') {
          const checked = /x/i.test(doc.sliceString(node.from, node.to))
          if (checked) out.push(line('md-done').range(doc.lineAt(node.from).from))
          if (!active) out.push(Decoration.replace({ widget: new Checkbox(checked) }).range(node.from, node.to))
        } else if (HIDDEN.has(name) && !active && node.to > node.from) {
          // Setext underlines are a whole line and stay visible.
          if (name === 'HeaderMark' && node.node.parent?.name.startsWith('Setext')) return
          const space = (name === 'HeaderMark' || name === 'QuoteMark') && doc.sliceString(node.to, node.to + 1) === ' ' ? 1 : 0
          out.push(hide.range(node.from, node.to + space))
        }
      },
    })
  }
  return Decoration.set(out, true)
}

export const livePreview = ViewPlugin.fromClass(class {
  decorations: DecorationSet
  constructor(view: EditorView) { this.decorations = decorate(view.state, view.visibleRanges, showsSource(view)) }
  update(u: ViewUpdate) {
    if (u.docChanged || u.viewportChanged || u.selectionSet || u.focusChanged || searchPanelOpen(u.startState) !== searchPanelOpen(u.state) || syntaxTree(u.startState) !== syntaxTree(u.state)) {
      this.decorations = decorate(u.state, u.view.visibleRanges, showsSource(u.view))
    }
  }
}, { decorations: v => v.decorations })
