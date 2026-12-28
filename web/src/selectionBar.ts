import { StateEffect, StateField, type Extension } from '@codemirror/state'
import { EditorView, showTooltip, type Tooltip } from '@codemirror/view'
import { bold, code, highlight, italic, link } from './commands.ts'
import { t } from './i18n.ts'
import { SPLIT_START } from './reshape.ts'
import { forText, OWN_START } from './own/ownTools.ts'

const BUTTONS: { label: string; look: string; title: string; run: (view: EditorView) => unknown }[] = [
  { label: 'B', look: 'bold', title: t`Bold`, run: bold },
  { label: 'I', look: 'italic', title: t`Italic`, run: italic },
  { label: 'ab', look: 'md-highlight', title: t`Highlight`, run: highlight },
  { label: '</>', look: 'code', title: t`Code`, run: code },
  { label: '[[ ]]', look: '', title: t`Link to note`, run: link },
]
const show = StateEffect.define<boolean>()

function draw(view: EditorView) {
  const dom = document.createElement('div')
  dom.className = 'selection-bar'
  dom.setAttribute('role', 'toolbar')
  dom.setAttribute('aria-label', t`Selected text`)
  // The selection would be gone if a button took the focus.
  dom.onpointerdown = dom.onmousedown = e => e.preventDefault()
  const own = { label: t`Tools`, look: '', title: t`Own tools`, run: () => window.dispatchEvent(new Event(OWN_START)) }
  const split = { label: t`New note`, look: '', title: t`Make this a note of its own`, run: () => window.dispatchEvent(new Event(SPLIT_START)) }
  for (const b of [...BUTTONS, split, ...(forText().length ? [own] : [])]) {
    const el = dom.appendChild(document.createElement('button'))
    el.type = 'button'
    el.title = b.title
    el.setAttribute('aria-label', b.title)
    el.appendChild(Object.assign(document.createElement('span'), { className: b.look, textContent: b.label }))
    el.onclick = () => { view.focus(); b.run(view) }
  }
  return { dom }
}
const bar = StateField.define<Tooltip | null>({
  create: () => null,
  update(now, tr) {
    for (const e of tr.effects) if (e.is(show)) return e.value ? { pos: tr.state.selection.main.from, above: true, create: draw } : null
    return tr.docChanged || tr.selection ? null : now
  },
  provide: f => showTooltip.from(f),
})

/** A few buttons above text that was selected with the mouse. Touch screens have theirs above the keyboard. */
export const selectionBar: Extension = [bar, EditorView.domEventObservers({
  pointerup(e, view) {
    if (e.pointerType !== 'mouse' || e.button !== 0) return
    // The editor learns of the selection a moment later.
    setTimeout(() => {
      const { main } = view.state.selection
      if (view.dom.isConnected && view.hasFocus && !main.empty && view.state.field(bar, false) === null && view.state.sliceDoc(main.from, main.to).trim()) view.dispatch({ effects: show.of(true) })
    }, 20)
  },
  keydown(e, view) { if (e.key === 'Escape' && view.state.field(bar, false)) view.dispatch({ effects: show.of(false) }) },
  blur(_e, view) { setTimeout(() => { if (view.dom.isConnected && !view.hasFocus && view.state.field(bar, false)) view.dispatch({ effects: show.of(false) }) }) },
})]
