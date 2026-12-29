import { useEffect, useState, useSyncExternalStore } from 'react'
import { t } from '../i18n.ts'
import { folderOf, nameOf } from '../links.ts'
import { splitFrontmatter } from '../properties.ts'
import { nameFrom } from '../reshape.ts'
import type { Vault } from '../vault.ts'
import { freeName } from './NewNote.tsx'

/** Notes that nobody has given a name, in both languages of Topaz. */
const UNNAMED = /^(?:New note|Neue Notiz)(?: \d+)?$/
/** A table, a picture, code or a formula says nothing as a name. */
const NO_NAME = /^\s*(?:```|~~~|\||!\[|\$\$|<)/

/** A name for a note without one, from its first line. Null if it has a name, or if the first line is no good. */
export function nameFor(vault: Pick<Vault, 'notes'>, path: string): string | null {
  const note = vault.notes.get(path)
  if (!note || !UNNAMED.test(nameOf(path))) return null
  const { body } = splitFrontmatter(note.text)
  if (NO_NAME.test(body.split('\n').find(l => l.trim()) ?? '')) return null
  const name = nameFrom(note.text)
  return !/[\p{L}\p{N}]/u.test(name) || UNNAMED.test(name) ? null : freeName(vault, folderOf(path), name)
}
/** Whether somebody has gone on after the first line. Before that, it may still grow. */
const wentOn = (text: string) => /\S[^\n]*\n/.test(splitFrontmatter(text).body)

/** Notes whose name is fine as it is, until Topaz is opened again. */
const fine = new Set<string>()

/** Suggests a name for a note that was begun without one. */
export function NameNotice({ vault, path, onRename }: { vault: Vault; path: string; onRename: (name: string) => void }) {
  const version = useSyncExternalStore(vault.subscribe, () => vault.textVersion)
  const [name, setName] = useState<string | null>(null)
  const [, redraw] = useState(0)
  useEffect(() => {
    if (fine.has(path) || !UNNAMED.test(nameOf(path))) return setName(null)
    // It comes in a pause, so that nothing moves while someone is writing.
    const timer = setTimeout(() => setName(nameFor(vault, path)), wentOn(vault.notes.get(path)?.text ?? '') ? 1000 : 4000)
    return () => clearTimeout(timer)
  }, [vault, path, version])
  if (!name || fine.has(path)) return null
  return (
    <div className="notice name-notice" role="status">
      <span>{t`Call this note “${name}”?`}</span>
      {/* The first line may have changed since. */}
      <button onClick={() => onRename(nameFor(vault, path) ?? name)}>{t`Rename`}</button>
      <button onClick={() => { fine.add(path); redraw(n => n + 1) }}>{t`No`}</button>
    </div>
  )
}
