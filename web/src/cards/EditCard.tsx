import { useEffect, useRef, useState } from 'react'
import { t } from '../i18n.ts'
import { nameOf } from '../links.ts'
import type { Vault } from '../vault.ts'
import { editCard, fieldsOf } from './edit.ts'
import type { Question } from './parse.ts'
import type { CardSettings } from './settings.ts'

/** Corrects a card without leaving the round. */
export function EditCard({ vault, q, settings, onClose, onDone }: { vault: Vault; q: Question; settings: CardSettings; onClose: () => void; onDone: (now: Question, was: (number | null)[]) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [fields, setFields] = useState(() => fieldsOf(q)!)
  const [error, setError] = useState('')
  useEffect(() => { ref.current?.showModal() }, [])
  function save() {
    try {
      const before = vault.notes.get(q.path)?.text
      const done = before === undefined ? null : editCard(before, q, fields, settings)
      if (!done) throw new Error(t`This card was changed in the meantime. Close this window and try again.`)
      vault.update(q.path, () => done.text)
      onDone(done.q, done.was)
      onClose()
    } catch (e) { setError(e instanceof Error ? e.message : t`Something went wrong`) }
  }
  const area = (label: string, value: string, change: (v: string) => void, focus = false) => (
    <label>{label}<textarea rows={Math.min(8, Math.max(2, value.split('\n').length + 1))} value={value} autoFocus={focus} onChange={e => change(e.target.value)}
      onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save() } }} /></label>
  )
  return (
    <dialog ref={ref} className="wide edit-card" onClose={onClose}>
      <form onSubmit={e => { e.preventDefault(); save() }}>
        <h2>{t`Edit the card`}</h2>
        {'text' in fields ? <>{area(t`Text of the card`, fields.text, text => setFields({ text }), true)}<p className="muted">{t`Gaps are written as they stand in the note, for example ==gap==.`}</p></>
          : <>{area(t`Question`, fields.front, front => setFields({ ...fields, front }), true)}{area(t`Answer`, fields.back, back => setFields({ ...fields, back }))}</>}
        <p className="muted">{t`This changes the note “${nameOf(q.path)}”. When the card comes back stays the same.`}</p>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions"><button type="button" onClick={onClose}>{t`Cancel`}</button><button className="primary" title={t`Ctrl+Enter`}>{t`Save`}</button></div>
      </form>
    </dialog>
  )
}
