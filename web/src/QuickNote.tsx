import { FileText, Mic, Paperclip, Signature, X } from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { forgetShared, takeShared, type Draft } from './capture.ts'
import { t } from './i18n.ts'
import { mediaKind, nameOf } from './links.ts'
import { fileSize } from './settings/OfflineFiles.tsx'
import { problemOf } from './problem.ts'

/** Kept here so that nothing gets lost when another page is opened. */
export class DraftStore {
  value: Draft = { text: '', files: [] }
  /** The device had no space for what was shared. */
  failed = false
  /** Some of it was too large, or too much. */
  left = false
  #listeners = new Set<() => void>()
  constructor() {
    void takeShared().then(s => { this.failed = s.failed; this.left = s.left; if (s.text || s.files.length || s.failed || s.left) this.set({ text: [this.value.text, s.text].filter(Boolean).join('\n'), files: [...this.value.files, ...s.files] }) })
  }
  subscribe = (fn: () => void) => { this.#listeners.add(fn); return () => { this.#listeners.delete(fn) } }
  set(d: Partial<Draft>) {
    this.value = { ...this.value, ...d }
    if (!this.value.text.trim() && !this.value.files.length) void forgetShared()
    for (const fn of this.#listeners) fn()
  }
}

function Thumb({ file, onRemove }: { file: File; onRemove: () => void }) {
  const [url, setUrl] = useState('')
  const image = mediaKind(file.name) === 'image'
  useEffect(() => {
    if (!image) return
    const u = URL.createObjectURL(file)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [file, image])
  return (
    <li>
      {image && url ? <img src={url} alt="" /> : <FileText />}
      <span>{file.name}<small>{fileSize(file.size)}</small></span>
      <button type="button" className="icon" aria-label={t`Remove “${file.name}”`} title={t`Remove`} onClick={onRemove}><X /></button>
    </li>
  )
}

interface Props {
  draft: DraftStore
  /** Where it goes if no other note is chosen, for example "today's note". */
  into: string
  /** Answers with the files that could not be saved. */
  onSave: (d: Draft, path: string | null) => Promise<{ left: File[]; problem: string }>
  onPickNote: (run: (path: string) => void) => void
  /** Starts a recording, into another note if one is chosen. */
  onRecord?: (path: string | null) => void
  /** Opens a sheet of paper, for another note if one is chosen. */
  onDraw?: (path: string | null) => void
}

/** A place to note something quickly, also with pictures and files. */
export function QuickNote({ draft, into, onSave, onPickNote, onRecord, onDraw }: Props) {
  const d = useSyncExternalStore(draft.subscribe, () => draft.value)
  const [target, setTarget] = useState<string | null>(null)
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const empty = !d.text.trim() && !d.files.length
  const place = target ? t`“${nameOf(target)}”` : into
  const add = (files: Iterable<File>) => { const all = [...files]; if (all.length) { draft.set({ files: [...draft.value.files, ...all] }); setMessage(null) } }
  async function save() {
    if (empty || busy) return
    setBusy(true)
    try {
      const { left, problem } = await onSave({ text: d.text.trim(), files: d.files }, target)
      draft.set({ text: '', files: left })
      setMessage(problem ? { text: problem, error: true } : { text: t`Saved in ${place}.` })
      if (!problem) setTarget(null)
    } catch (e) { setMessage({ text: problemOf(e), error: true }) } finally { setBusy(false) }
  }
  const failed = draft.failed ? t`This device has not enough space for what was shared.` : draft.left ? t`Not everything that was shared is here. A file may have up to 200 MB, and all together 1 GB.` : ''
  return (
    <form className="capture" onSubmit={e => { e.preventDefault(); void save() }}
      onDragOver={e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() }} onDrop={e => { if (e.dataTransfer.files.length) { e.preventDefault(); add(e.dataTransfer.files) } }}>
      <textarea rows={2} value={d.text} aria-label={t`Quick capture`} placeholder={t`Note something quickly`} onChange={e => { draft.set({ text: e.target.value }); setMessage(null) }}
        onPaste={e => { if (e.clipboardData.files.length) { e.preventDefault(); add(e.clipboardData.files) } }}
        onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void save() } }} />
      {d.files.length > 0 && <ul aria-label={t`Files to save`}>{d.files.map((f, i) => <Thumb key={`${f.name}/${i}/${f.lastModified}`} file={f} onRemove={() => draft.set({ files: d.files.filter(x => x !== f) })} />)}</ul>}
      <div>
        <span role="status" className={message?.error || failed ? 'error' : 'muted'}>{message?.text ?? (failed || (target ? t`Goes to “${nameOf(target)}”` : t`Goes to ${into}`))}</span>
        {!empty && <button type="button" onClick={() => (target ? setTarget(null) : onPickNote(p => { setTarget(p); setMessage(null) }))}>{target ? t`Not there` : t`Other note…`}</button>}
        {onDraw && <button type="button" className="icon by-hand" aria-label={t`Write by hand`} title={t`Write by hand`} onClick={() => onDraw(target)}><Signature /></button>}
        {onRecord && <button type="button" className="icon" aria-label={t`Record a voice note`} title={t`Record a voice note`} onClick={() => onRecord(target)}><Mic /></button>}
        <button type="button" className="icon" aria-label={t`Add pictures and files`} title={t`Add pictures and files`} onClick={() => picker.current?.click()}><Paperclip /></button>
        <button className="primary" disabled={empty || busy}>{t`Save`}</button>
      </div>
      <input ref={picker} type="file" multiple hidden aria-label={t`Files for the quick note`} onChange={e => { add(e.target.files ?? []); e.target.value = '' }} />
    </form>
  )
}
