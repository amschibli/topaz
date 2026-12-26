import { t } from './i18n.ts'
import { X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { diffLines } from './ai/diff.ts'
import { api, type DeletedNote, type Version } from './api.ts'
import { folderOf, nameOf } from './links.ts'
import type { Vault } from './vault.ts'
import { when } from './when.ts'

const errorText = (e: unknown) => (e instanceof Error ? e.message : t`Something went wrong`)
const plain = (s: string) => s.replaceAll('\r\n', '\n')

/** Earlier versions of a note, compared with the note as it is now. */
export function History({ vault, path, onRestore, onClose }: { vault: Vault; path: string; onRestore: (text: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [list, setList] = useState<Version[] | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [texts, setTexts] = useState<Record<number, string>>({})
  const [error, setError] = useState('')
  const now = vault.notes.get(path)?.text ?? ''
  useEffect(() => {
    ref.current?.showModal()
    api.versions(path).then(l => { setList(l); setSelected(l[0]?.id ?? null) }, e => setError(errorText(e)))
  }, [path])
  useEffect(() => {
    if (selected === null || texts[selected] !== undefined) return
    api.version(selected).then(v => { setTexts(t => ({ ...t, [selected]: v.content })); setError('') }, e => setError(errorText(e)))
  }, [selected, texts])
  const old = selected === null ? undefined : texts[selected]
  const diff = useMemo(() => (old === undefined ? null : diffLines(plain(old), plain(now))), [old, now])
  return (
    <dialog ref={ref} className="history" aria-label={t`Version history`} onClose={onClose}>
      <header><h2>{t`Versions of “${nameOf(path)}”`}</h2><button className="icon" aria-label={t`Close`} onClick={onClose}><X /></button></header>
      {error && <p className="error" role="alert">{error}</p>}
      {!list && !error && <p className="muted" role="status">{t`Loading…`}</p>}
      {list && !list.length && <p className="muted">{t`There are no earlier versions yet. Topaz keeps one before you change a note, at most every ten minutes. Changes made in other apps are not recorded.`}</p>}
      {!!list?.length && (
        <div className="history-body">
          <ul>{list.map(v => <li key={v.id}><button aria-current={v.id === selected ? 'true' : undefined} onClick={() => setSelected(v.id)}>{t`Until ${when(v.at)}`}</button></li>)}</ul>
          <div className="change">
            {diff && (diff.length ? (
              <>
                <p className="muted">{t`Red lines were in this version. Green lines are in the note now.`}</p>
                <pre tabIndex={0} aria-label={t`Differences to the note now`}>{diff.map((l, i) => <span key={i} className={l.kind}>{l.kind === 'gap' ? '⋯' : `${l.kind === 'old' ? '−' : l.kind === 'new' ? '+' : ' '} ${l.text}`}{'\n'}</span>)}</pre>
                <div className="actions"><button className="primary" onClick={() => { onClose(); onRestore(old!) }}>{t`Restore this version`}</button></div>
              </>
            ) : <p className="muted">{t`The note is the same as this version.`}</p>)}
          </div>
        </div>
      )}
    </dialog>
  )
}

/** Notes that were deleted in Topaz. */
export function DeletedNotes({ vault, onRestore, onClose }: { vault: Vault; onRestore: (path: string, text: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [list, setList] = useState<DeletedNote[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    ref.current?.showModal()
    api.deletedNotes().then(l => setList(l.filter(d => !vault.notes.has(d.path))), e => setError(errorText(e)))
  }, [vault])
  const restore = async (d: DeletedNote) => {
    try { const { content } = await api.version(d.id); onRestore(d.path, content); onClose() } catch (e) { setError(errorText(e)) }
  }
  return (
    <dialog ref={ref} className="history deleted-notes" aria-label={t`Deleted notes`} onClose={onClose}>
      <header><h2>{t`Deleted notes`}</h2><button className="icon" aria-label={t`Close`} onClick={onClose}><X /></button></header>
      {error && <p className="error" role="alert">{error}</p>}
      {!list && !error && <p className="muted" role="status">{t`Loading…`}</p>}
      {list && !list.length && <p className="muted">{t`Nothing here. Notes deleted in other apps are in the trash of Nextcloud.`}</p>}
      <ul>{list?.map(d => <li key={d.id}><span><strong>{nameOf(d.path)}</strong> <small className="muted">{[folderOf(d.path), t`Deleted ${when(d.at)}`].filter(Boolean).join(' · ')}</small></span><button onClick={() => void restore(d)}>{t`Restore`}</button></li>)}</ul>
    </dialog>
  )
}
