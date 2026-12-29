import { useEffect, useRef, useState, type FormEvent } from 'react'
import { allFolders } from '../files.ts'
import { t } from '../i18n.ts'
import { folderOf } from '../links.ts'
import type { Vault } from '../vault.ts'
import { errorText } from './desk.ts'

/** The note with this path, whatever its capitals. */
const taken = (vault: Pick<Vault, 'notes'>, path: string) => [...vault.notes.keys()].find(p => p.toLowerCase() === `${path}.md`.toLowerCase())
/** "New note", or with a number if there is one already. */
export function freeName(vault: Pick<Vault, 'notes'>, folder: string, name: string): string {
  const at = (n: string) => (folder ? folder + '/' : '') + n
  if (!taken(vault, at(name))) return name
  for (let i = 2; ; i++) if (!taken(vault, at(`${name} ${i}`))) return `${name} ${i}`
}

/**
 * Asks for the name of a new note and its folder. Without a name it gets one, so that writing can begin at once.
 * `value` is a suggested path, which ends with "/" if only the folder is known.
 */
export function NewNote({ vault, value, onCreate, onOpen, onClose }: { vault: Vault; value: string; onCreate: (name: string) => void; onOpen: (path: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(value.slice(value.lastIndexOf('/') + 1))
  const [chosen, setChosen] = useState(folderOf(value))
  const [error, setError] = useState('')
  useEffect(() => { ref.current?.showModal(); input.current!.focus(); input.current!.select() }, [])
  // Whoever types the folder, too, means the whole path. "/Name" is in no folder.
  const whole = /\/./.test(name.trim())
  const typed = name.trim().replace(/^\/+|\/+$/g, '')
  const folder = whole ? folderOf(typed) : chosen
  const fallback = freeName(vault, chosen, t`New note`)
  const path = whole ? typed : [folder, typed || fallback].filter(Boolean).join('/')
  const there = taken(vault, path.replace(/\.md$/i, ''))
  const folders = [...new Set([...allFolders(vault), folder].filter(Boolean))].sort((a, b) => a.localeCompare(b))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    try { onCreate(path); onClose() } catch (err) { setError(errorText(err)) }
  }
  return (
    <dialog ref={ref} onClose={onClose}>
      <form onSubmit={submit}>
        <h2>{t`New note`}</h2>
        <label>{t`Name`}<input ref={input} name="value" value={name} placeholder={fallback} onChange={e => { setName(e.target.value); setError('') }} autoComplete="off" /></label>
        {folders.length > 0 && (
          <label>{t`Folder`}
            <select value={folder} disabled={whole} onChange={e => { setChosen(e.target.value); setError('') }}>
              <option value="">{t`No folder`}</option>
              {folders.map(f => <option key={f} value={f}>{f}</option>)}
            </select>
          </label>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" onClick={onClose}>{t`Cancel`}</button>
          {error && there && <button type="button" onClick={() => { onClose(); onOpen(there) }}>{t`Open`}</button>}
          <button className="primary">{t`Create`}</button>
        </div>
      </form>
    </dialog>
  )
}
