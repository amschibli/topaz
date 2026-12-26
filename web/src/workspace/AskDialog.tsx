import { useEffect, useRef, useState, type FormEvent } from 'react'
import { t } from '../i18n.ts'
import { errorText, type Ask } from './desk.ts'

export function AskDialog({ ask, onClose }: { ask: Ask; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    ref.current?.showModal()
    const n = input.current!
    n.focus()
    n.setSelectionRange(ask.free ? 0 : n.value.lastIndexOf('/') + 1, n.value.length)
  }, [])
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const typed = input.current!.value.trim()
    const value = ask.free ? typed : typed.replace(/^\/+|\/+$/g, '')
    if (!value && !ask.free) return
    setBusy(true)
    try { await ask.run(value); onClose() } catch (err) { setError(errorText(err)) } finally { setBusy(false) }
  }
  return (
    <dialog ref={ref} onClose={onClose}>
      <form onSubmit={submit}>
        <h2>{ask.title}</h2>
        <label>{ask.label}<input ref={input} name="value" defaultValue={ask.value} autoComplete="off" /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" onClick={onClose}>{t`Cancel`}</button>
          <button className="primary" disabled={busy}>{ask.submit}</button>
        </div>
      </form>
    </dialog>
  )
}
