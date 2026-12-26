import { syntaxTree } from '@codemirror/language'
import type { Range } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { codeAt, copyButton } from './code.ts'

class Copy extends WidgetType {
  override eq() { return true }
  toDOM(view: EditorView) {
    const b: HTMLButtonElement = copyButton(() => codeAt(view.state, view.posAtDOM(b)))
    return b
  }
  override ignoreEvent() { return true }
}
const button = Decoration.widget({ widget: new Copy(), side: 1 })
const fence = Decoration.line({ class: 'md-fence' })

function decorate(view: EditorView): DecorationSet {
  const out: Range<Decoration>[] = []
  const { doc } = view.state
  for (const { from, to } of view.visibleRanges) syntaxTree(view.state).iterate({ from, to, enter(n) {
    if (n.name !== 'FencedCode') return
    const first = doc.lineAt(n.from)
    if (n.node.getChild('CodeText')) out.push(fence.range(first.from), button.range(first.to))
    return false
  } })
  return Decoration.set(out, true)
}

/** A button to copy each code block. */
export const codeTools = ViewPlugin.fromClass(class {
  decorations: DecorationSet
  constructor(view: EditorView) { this.decorations = decorate(view) }
  update(u: ViewUpdate) { if (u.docChanged || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = decorate(u.view) }
}, { decorations: v => v.decorations })
