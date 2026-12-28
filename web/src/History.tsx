import { t } from './i18n.ts'
import { Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { diffLines } from './ai/diff.ts'
import { api, type DeletedFile, type DeletedNote, type Version } from './api.ts'
import { folderOf, nameOf } from './links.ts'
import { fileSize } from './settings/OfflineFiles.tsx'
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

type Gone = { at: number; path: string } & ({ kind: 'note'; note: DeletedNote } | { kind: 'file'; file: DeletedFile })
/** Notes and files that were deleted in Topaz. */
export function Deleted({ vault, onRestore, onRestored, onClose }: { vault: Vault; onRestore: (path: string, text: string) => void; /** A file is back on the server. */ onRestored: (path: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [list, setList] = useState<Gone[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    ref.current?.showModal()
    void (async () => {
      // What was deleted a moment ago is only on the way.
      await vault.sync(false).catch(() => {})
      const [notes, files] = await Promise.all([api.deletedNotes(), api.deletedFiles()])
      setList([
        ...notes.filter(d => !vault.notes.has(d.path)).map((note): Gone => ({ kind: 'note', note, at: note.at, path: note.path })),
        ...files.map((file): Gone => ({ kind: 'file', file, at: file.at, path: file.path })),
      ].sort((a, b) => b.at - a.at))
    })().catch(e => setError(errorText(e)))
  }, [vault])
  const run = async (fn: () => Promise<void>) => { setBusy(true); setError(''); try { await fn() } catch (e) { setError(errorText(e)) } finally { setBusy(false) } }
  const restore = (d: Gone) => run(async () => {
    if (d.kind === 'note') { const { content } = await api.version(d.note.id); onRestore(d.path, content) } else { const { path } = await api.restoreFile(d.file.id); await vault.sync(); onRestored(path) }
    onClose()
  })
  const clear = (id: number, path: string) => confirm(t`Delete “${nameOf(path)}” for good? Nobody can bring it back then.`) && void run(async () => {
    await api.clearDeletedFile(id)
    setList(l => l!.filter(d => d.kind !== 'file' || d.file.id !== id))
  })
  return (
    <dialog ref={ref} className="history deleted-notes" aria-label={t`Deleted notes and files`} onClose={onClose}>
      <header><h2>{t`Deleted notes and files`}</h2><button className="icon" aria-label={t`Close`} onClick={onClose}><X /></button></header>
      <p className="muted">{t`Files stay here for 30 days, and notes as long as their old versions. What was deleted in other apps is not listed.`}</p>
      {error && <p className="error" role="alert">{error}</p>}
      {!list && !error && <p className="muted" role="status">{t`Loading…`}</p>}
      {list && !list.length && <p className="muted">{t`Nothing here.`}</p>}
      <ul>{list?.map(d => (
        <li key={d.kind === 'note' ? `n${d.note.id}` : `f${d.file.id}`}>
          <span><strong>{nameOf(d.path)}</strong> <small className="muted">{[folderOf(d.path), t`Deleted ${when(d.at)}`, d.kind === 'file' && fileSize(d.file.size)].filter(Boolean).join(' · ')}</small></span>
          <button disabled={busy} onClick={() => void restore(d)}>{t`Restore`}</button>
          {d.kind === 'file' && <button className="icon" disabled={busy} aria-label={t`Delete “${nameOf(d.path)}” for good`} title={t`Delete for good`} onClick={() => clear(d.file.id, d.path)}><Trash2 /></button>}
        </li>
      ))}</ul>
    </dialog>
  )
}
