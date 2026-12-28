import { X } from 'lucide-react'
import { EditorView } from '@codemirror/view'
import type { EditorState, StateEffect } from '@codemirror/state'
import { useEffect, useLayoutEffect, useRef, type ReactNode, type Ref } from 'react'
import type { CardSettings } from './cards/settings.ts'
import { Crash } from './Crash.tsx'
import { applyOptions, createState, getText, replaceText } from './editor.ts'
import { foldsKept, keepFolds, restoreFolds } from './fold.ts'
import { t } from './i18n.ts'
import { lineSeparatorOf } from './lines.ts'
import { justOpened } from './livePreview.ts'
import { nameOf } from './links.ts'
import { Reading, type Reader } from './Reading.tsx'
import { settings } from './settings/store.ts'
import { Board } from './tasks/Board.tsx'
import type { Vault } from './vault.ts'
import { refreshLinks, type LinkHost } from './wikilinks.ts'

/** The state of editors that were closed: cursor, undo, what is collapsed and how far down it was. */
interface Kept { state: EditorState; scroll: StateEffect<unknown>; at: { view: EditorView | null } }
const kept = new WeakMap<Vault, Map<string, Kept>>()
const KEEP = 20
const memoryOf = (vault: Vault) => { let m = kept.get(vault); if (!m) kept.set(vault, (m = new Map())); return m }

interface Props {
  vault: Vault
  dbName: string
  path: string
  reading: boolean
  board: boolean
  /** Whether the commands and the details are about this note. */
  active: boolean
  /** Whether it shares the window with another one, so that it needs a name. */
  half: boolean
  /** What links in this note lead to. The function must stay the same. */
  linksOf: (path: string) => LinkHost
  /** How flashcards are written. They are read again when it changes. */
  cards?: CardSettings | null
  onView: (path: string, view: EditorView | null) => void
  reader: Ref<Reader>
  onActivate: () => void
  onClose: () => void
  onEdit: (change: (text: string) => string) => void
}

/** One note, to write, to read or as a board. */
export function Pane({ vault, dbName, path, reading, board, active, half, linksOf, cards, onView, reader, onActivate, onClose, onEdit }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const editor = useRef<EditorView | null>(null)
  // Not useEffect: when that is cleaned up, the page has lost its place already.
  useLayoutEffect(() => {
    const memory = memoryOf(vault)
    const old = memory.get(path)
    memory.delete(path)
    const at = old?.at ?? { view: null }
    const links: LinkHost = { ...linksOf(path), folded: keys => keepFolds(dbName, path, keys) }
    const state = (text: string) => createState(text, () => vault.edit(path, getText(at.view!.state)), () => void vault.sync(false), links, settings.get())
    const text = vault.notes.get(path)!.text
    const view = new EditorView({ parent: host.current! })
    at.view = view
    if (old && old.state.lineBreak === lineSeparatorOf(text)) {
      view.setState(old.state)
      applyOptions(view, settings.get())
      view.dispatch({ effects: [old.scroll, refreshLinks.of(null), justOpened.of(null)] })
      if (getText(view.state) !== text) replaceText(view, text)
    } else {
      view.setState(state(text))
      restoreFolds(view, foldsKept(dbName, path))
    }
    editor.current = view
    onView(path, view)
    const stopTexts = vault.watchTexts((changed, text) => {
      if (changed !== path || getText(view.state) === text) return
      if (lineSeparatorOf(text) !== view.state.lineBreak) view.setState(state(text))
      else replaceText(view, text)
    })
    const stopOptions = settings.subscribe(() => applyOptions(view, settings.get()))
    return () => {
      memory.set(path, { state: view.state, scroll: view.scrollSnapshot(), at })
      if (memory.size > KEEP) memory.delete(memory.keys().next().value!)
      stopTexts()
      stopOptions()
      onView(path, null)
      at.view = null
      editor.current = null
      view.destroy()
    }
  }, [vault, dbName, path, linksOf, onView])
  useEffect(() => { editor.current?.dispatch({ effects: refreshLinks.of(null) }) }, [vault.listVersion, vault.links, cards])

  return (
    <section className={`pane ${board ? 'as-board' : reading ? 'as-reading' : ''} ${active ? 'active' : ''}`} aria-label={half ? nameOf(path) : undefined} data-note={path}
      onFocusCapture={active ? undefined : onActivate} onPointerDownCapture={active ? undefined : onActivate}>
      {half && <PaneHead name={nameOf(path)} onClose={onClose} />}
      <div className="editor" ref={host} />
      <Crash on={path}>
        {reading && !board && <Reading ref={reader} vault={vault} path={path} />}
        {board && <Board vault={vault} path={path} onEdit={onEdit} />}
      </Crash>
    </section>
  )
}

export function PaneHead({ name, onClose, children }: { name: string; onClose: () => void; children?: ReactNode }) {
  return (
    <header className="pane-head">
      <span>{name}</span>
      {children}
      <button className="icon" aria-label={t`Close this half: ${name}`} title={t`Close this half`} onClick={onClose}><X /></button>
    </header>
  )
}
