import { notesText, t } from '../i18n.ts'
import { editing } from '../editing.ts'
import { readDrawing } from '../drawing/drawing.ts'
import { embeddedFiles, nameOf } from '../links.ts'
import { copyPath, copyText, mergeNotes, partOf, splitNote, withFiles, type Part } from '../reshape.ts'
import { outlineOf } from '../outline.ts'
import { close } from '../tabs.ts'
import { isBoard } from '../tasks/board.ts'
import { pathFromHash } from './address.ts'
import { errorText, type Desk } from './desk.ts'

export interface Splitting { path: string; /** What was selected. */ part: Part | null }

/** Copying notes, making a part of one a note of its own, and putting several into one. All of it can be undone. */
export function reshaping({ vault, cardSettings, view, tabs, setTabs, setNotice, open, closeNote, changeNote }: Desk,
  { setSplitting, setMerging }: { setSplitting: (of: Splitting) => void; setMerging: (paths: string[]) => void }) {
  const undoable = (text: string, undo: () => void) => setNotice({ text, action: { label: t`Undo`, run: () => { try { undo() } catch (e) { setNotice({ text: errorText(e) }) } } } })
  const now = (path: string) => vault.notes.get(path)?.text
  /** Only then it is known where the cards are. */
  const ready = () => { if (!cardSettings.settings) setNotice({ text: t`The settings of your vault are still loading. Try again in a moment` }); return cardSettings.settings }
  const change = (texts: ReadonlyMap<string, string>) => {
    const old = new Map([...texts.keys()].map(p => [p, now(p)!]))
    for (const [path, text] of texts) changeNote(path, () => text)
    return () => { for (const [path, text] of old) if (now(path) === texts.get(path)) changeNote(path, () => text) }
  }
  const forget = (paths: string[], next: string) => {
    vault.remove(paths)
    const here = pathFromHash()
    setTabs(o => paths.reduce(close, o))
    if (here && paths.includes(here)) { if (vault.notes.has(next)) open(next); else closeNote(true) }
  }
  const changedSince = () => setNotice({ text: t`Nothing was undone, because the notes have changed since then.` })

  const duplicate = async (path: string) => {
    const old = now(path)
    if (old === undefined) return
    try {
      let text = copyText(old)
      // A drawing can be changed, and then it would change in both notes.
      const drawings = new Map<string, string>()
      let shared = false
      for (const file of new Set(embeddedFiles(text, path, vault.files.keys()).values())) {
        if (!/\.svg$/i.test(file)) continue
        try {
          const res = await fetch(vault.fileUrl(file))
          if (!res.ok) throw new Error()
          const svg = await res.text()
          if (readDrawing(svg)) drawings.set(file, await vault.addFile(file, new File([svg], nameOf(file), { type: 'image/svg+xml' })))
        } catch { shared = true }
      }
      if (drawings.size) text = withFiles(text, path, vault.files.keys(), drawings)
      const taken = new Set([...vault.notes.keys()].map(p => p.toLowerCase()))
      const to = copyPath(path, (name, n) => (n > 1 ? t`${name} (copy ${n})` : t`${name} (copy)`), p => taken.has(p.toLowerCase()))
      vault.create(to, text)
      open(to)
      undoable(t`This is the copy, “${nameOf(to)}”.` + (shared ? ' ' + t`Its drawings are the same files as before, because they could not be loaded.` : ''), () => {
        if (now(to) !== text) return changedSince()
        forget([to, ...drawings.values()], path)
      })
    } catch (e) { setNotice({ text: errorText(e) }) }
  }

  const askSplit = (path: string) => {
    const s = ready()
    const text = now(path)
    if (!s || text === undefined) return
    const [v, e] = [view.current, editing()]
    let part: Part | null = null
    if (v && e && pathFromHash() === path) {
      const { from, to } = v.state.selection.main
      if (from < to && e.getText(v.state) === text) part = partOf(path, text, e.toTextPos(v.state, from), e.toTextPos(v.state, to), s)
    }
    if (!part && !outlineOf(text).length) return setNotice({ text: t`Select a part of the text first. If the note has headings, you can also choose one of them.` })
    setSplitting({ path, part })
  }
  /** Throws if the name cannot be used. */
  const split = (path: string, was: string, part: Part, to: string) => {
    if (now(path) !== was) throw new Error(t`The note has just changed. Close this window and try again.`)
    const { text, texts } = splitNote(vault.notes, vault.files.keys(), path, part, to, cardSettings.settings ?? null)
    vault.create(to, text)
    const back = change(texts)
    const others = texts.size - 1
    undoable(t`“${nameOf(to)}” is a note of its own now.` + (others ? ' ' + t`Links were changed in ${notesText(others)}.` : ''), () => {
      if (now(to) !== text || now(path) !== texts.get(path)) return changedSince()
      back()
      forget([to], path)
    })
  }

  const askMerge = (paths: string[]) => {
    const notes = paths.filter(p => { const text = now(p); return text !== undefined && !isBoard(text) })
    if (!notes.length) return setNotice({ text: t`Only notes can be merged, no files and no Kanban boards.` })
    if (ready()) setMerging(notes)
  }
  const merge = (paths: string[]) => {
    const [first, ...others] = paths as [string, ...string[]]
    const old = paths.map(p => now(p))
    if (old.some(x => x === undefined)) throw new Error(t`This note no longer exists`)
    const { texts } = mergeNotes(vault.notes, vault.files.keys(), paths, cardSettings.settings ?? null)
    const back = change(texts)
    const before = tabs.current
    forget(others, first)
    open(first)
    const linked = texts.size - 1
    undoable(t`${notesText(paths.length)} are now one, “${nameOf(first)}”.` + (linked ? ' ' + t`Links were changed in ${notesText(linked)}.` : ''), () => {
      if (now(first) !== texts.get(first)) return changedSince()
      others.forEach((p, i) => vault.create(p, old[i + 1]!))
      back()
      setTabs(() => ({ ...before, active: tabs.current.active }))
    })
  }
  return { duplicate, askSplit, split, askMerge, merge }
}
