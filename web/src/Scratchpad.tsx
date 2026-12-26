import { FilePlus2, FileInput, ListPlus, Maximize2, X } from 'lucide-react'
import type { EditorView } from '@codemirror/view'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { editing, loadEditor } from './editing.ts'
import { t } from './i18n.ts'
import { later, PageLoads } from './later.tsx'
import { partAt, without, type Part } from './scratch.ts'
import type { Vault } from './vault.ts'
import type { LinkHost } from './wikilinks.ts'

const Pane = later(async () => (await loadEditor()).Pane, <PageLoads />)

/** `message` says where the text is now. */
type Send = (text: string, done: (message: string) => void) => void
interface Props {
  vault: Vault
  dbName: string
  path: string
  linksOf: (path: string) => LinkHost
  /** Each of them calls `done` once the text has arrived somewhere else, which takes it out here. */
  onTask: Send
  onNote: Send
  onMove: Send
  /** Shows it like any other note. */
  onLarge: () => void
  onClose: () => void
}

/** One page for what has no place yet. It lies above whatever is open. */
export function Scratchpad({ vault, dbName, path, linksOf, onTask, onNote, onMove, onLarge, onClose }: Props) {
  const view = useRef<EditorView | null>(null)
  const text = useSyncExternalStore(vault.subscribe, () => vault.notes.get(path)?.text ?? '')
  const onView = useCallback((_path: string, v: EditorView | null) => {
    view.current = v
    if (!v) return
    v.dispatch({ selection: { anchor: v.state.doc.length }, scrollIntoView: true })
    v.focus()
  }, [])
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const back = document.activeElement
    return () => { if (back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true }) }
  }, [])
  const send = (to: Send) => {
    const v = view.current
    if (!v) return
    const { getText, replaceText, toTextPos } = editing()!
    const { from, to: end } = v.state.selection.main
    const all = getText(v.state)
    const part: Part | null = partAt(all, toTextPos(v.state, from), toTextPos(v.state, end))
    if (!part) return v.focus()
    to(part.text, message => {
      setSaid(message)
      if (view.current !== v) return
      const now = getText(v.state)
      // While a name was chosen, another device may have written something.
      const at = now === all ? part.from : now.indexOf(all.slice(part.from, part.to))
      if (at >= 0) replaceText(v, without(now, { ...part, from: at, to: at + part.to - part.from }), true)
      v.focus()
    })
  }
  const empty = !text.trim()
  const [said, setSaid] = useState('')
  return (
    <section className="scratchpad" role="dialog" aria-label={t`Scratchpad`}
      onKeyDown={e => { if (e.key === 'Escape' && !e.defaultPrevented) { e.stopPropagation(); close.current() } }}>
      <header>
        <h2>{t`Scratchpad`}</h2>
        <button className="icon" aria-label={t`Open the scratchpad as a note`} title={t`Open the scratchpad as a note`} onClick={onLarge}><Maximize2 /></button>
        <button className="icon" aria-label={t`Close the scratchpad`} title={t`Close the scratchpad`} onClick={onClose}><X /></button>
      </header>
      <Pane vault={vault} dbName={dbName} path={path} reading={false} board={false} active={false} half={false} linksOf={linksOf} onView={onView} reader={null} onActivate={() => {}} onClose={onClose} onEdit={() => {}} />
      {/* On a phone it covers the place where such messages are shown. */}
      {said && <p className="phone-only muted" role="status">{said}</p>}
      <footer role="toolbar" aria-label={t`Selected text, or the block with the cursor`} onPointerDown={e => e.preventDefault()}>
        <button disabled={empty} title={t`The selected text, or the block with the cursor`} onClick={() => send(onTask)}><ListPlus />{t`As a task`}</button>
        <button disabled={empty} title={t`The selected text, or the block with the cursor`} onClick={() => send(onNote)}><FilePlus2 />{t`As a note`}</button>
        <button disabled={empty} title={t`The selected text, or the block with the cursor`} onClick={() => send(onMove)}><FileInput />{t`Into a note…`}</button>
      </footer>
    </section>
  )
}
