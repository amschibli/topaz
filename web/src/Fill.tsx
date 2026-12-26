import { useEffect, useRef, useState } from 'react'
import { fillCode, placeholdersOf, toClipboard } from './clipboard.ts'
import { t } from './i18n.ts'
import { readProperties } from './properties.ts'

/** What was typed for each note. Only in memory, because it may be a password. */
const typed = new Map<string, Record<string, string>>()

/** Values from the properties of a note, for placeholders with the same name. */
export function propertyValues(text: string): Record<string, string> {
  return Object.fromEntries((readProperties(text) ?? []).filter(p => p.kind !== 'complex' && !Array.isArray(p.value) && p.value !== null && p.value !== '')
    .map(p => [p.key.toLowerCase(), String(p.value)]))
}

/** Asks for the values of the placeholders in a command, then copies it. */
export function Fill({ code, path, text, onDone }: { code: string; path: string; text: string; onDone: (copied: boolean) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const names = placeholdersOf(code)
  const [values, setValues] = useState<Record<string, string>>(() => {
    const known = { ...propertyValues(text), ...typed.get(path) }
    return Object.fromEntries(names.map(n => [n.name.toLowerCase(), known[n.name.toLowerCase()] ?? n.preset]))
  })
  const [error, setError] = useState('')
  const [firstEmpty] = useState(() => Math.max(0, names.findIndex(n => !values[n.name.toLowerCase()])))
  const copied = useRef(false)
  useEffect(() => { ref.current?.showModal() }, [])
  async function copy(result: string) {
    try { await toClipboard(result) } catch (e) { return setError(e instanceof Error ? e.message : t`Something went wrong`) }
    copied.current = true
    ref.current?.close()
  }
  return (
    <dialog ref={ref} className="wide" onClose={() => onDone(copied.current)}>
      <form onSubmit={e => { e.preventDefault(); typed.set(path, { ...typed.get(path), ...values }); void copy(fillCode(code, values)) }}>
        <h2>{t`Fill in and copy`}</h2>
        {names.map(({ name }, i) => (
          <label key={name}>{name}<input value={values[name.toLowerCase()]} required autoFocus={i === firstEmpty} autoComplete="off" autoCapitalize="none" spellCheck={false}
            onChange={e => setValues(v => ({ ...v, [name.toLowerCase()]: e.target.value }))} /></label>
        ))}
        <pre className="fill-preview" tabIndex={0} aria-label={t`Preview`}>{fillCode(code, values)}</pre>
        <small className="muted">{t`Values come from the properties of the note. What you type here is kept until you close Topaz and is never stored.`}</small>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" onClick={() => ref.current?.close()}>{t`Cancel`}</button>
          <button type="button" onClick={() => void copy(code)}>{t`Copy unchanged`}</button>
          <button className="primary">{t`Copy`}</button>
        </div>
      </form>
    </dialog>
  )
}
