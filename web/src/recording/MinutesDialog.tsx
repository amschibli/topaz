import { useEffect, useRef, useState } from 'react'
import { forAi } from '../ai/hide.ts'
import { aiStyle } from '../ai/useAi.ts'
import { api, ApiError, type Minutes } from '../api.ts'
import { t } from '../i18n.ts'
import { nameOf } from '../links.ts'
import { readProperties, splitFrontmatter } from '../properties.ts'
import type { Vault } from '../vault.ts'

interface Item { use: boolean; text: string; who?: string; due?: string }
type Kind = keyof Minutes
const KINDS: [Kind, string][] = [['summary', t`Summary`], ['decisions', t`Decisions`], ['tasks', t`Tasks`]]

interface Props {
  vault: Vault
  path: string
  today: string
  /** Recordings that are not written out yet. */
  silent: string[]
  onWriteOut: (files: string[]) => void
  onInsert: (m: Minutes) => void
  onAiSettings: () => void
  onClose: () => void
}

/** Lets the AI suggest what came out of a meeting. The user reads, changes and chooses, and only then it goes into the note. */
export function MinutesDialog({ vault, path, today, silent, onWriteOut, onInsert, onAiSettings, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const [items, setItems] = useState<Record<Kind, Item[]> | null>(null)
  const [busy, setBusy] = useState<AbortController | null>(null)
  const [error, setError] = useState('')
  const [noAi, setNoAi] = useState(false)
  useEffect(() => { ref.current!.showModal() }, [])
  useEffect(() => () => busy?.abort(), [busy])
  const text = vault.notes.get(path)?.text ?? ''
  const empty = splitFrontmatter(text).body.replace(/^#.*$/gm, '').replace(/[^\p{L}\p{N}]+/gu, '').length < 30

  async function ask() {
    const stop = new AbortController()
    setBusy(stop)
    setError('')
    try {
      const date = readProperties(text)?.find(p => p.key.toLowerCase() === 'date')?.value
      const day = /^\d{4}-\d\d-\d\d/.exec(String(date ?? ''))?.[0] ?? /^\d{4}-\d\d-\d\d(?= )/.exec(nameOf(path))?.[0] ?? today
      const m = await api.minutes(nameOf(path), day, forAi(text), aiStyle(), stop.signal)
      if (!m.summary.length && !m.decisions.length && !m.tasks.length) return setError(t`The AI found nothing for the minutes in this note.`)
      const use = (x: string): Item => ({ use: true, text: x })
      setItems({ summary: m.summary.map(use), decisions: m.decisions.map(use), tasks: m.tasks.map(x => ({ use: true, ...x })) })
    } catch (e) {
      if (stop.signal.aborted) return
      setNoAi(e instanceof ApiError && e.status === 409)
      setError(e instanceof Error ? e.message : t`Something went wrong`)
    } finally { setBusy(null) }
  }
  const change = (kind: Kind, i: number, c: Partial<Item>) => setItems(old => ({ ...old!, [kind]: old![kind].map((x, j) => (i === j ? { ...x, ...c } : x)) }))
  const chosen = (kind: Kind) => (items?.[kind] ?? []).filter(x => x.use && x.text.trim()).map(x => ({ ...x, text: x.text.replace(/\s+/g, ' ').trim() }))
  const count = KINDS.reduce((n, [k]) => n + chosen(k).length, 0)
  const insert = () => {
    onInsert({ summary: chosen('summary').map(x => x.text), decisions: chosen('decisions').map(x => x.text), tasks: chosen('tasks').map(x => ({ text: x.text, who: x.who!.trim(), due: x.due! })) })
    onClose()
  }
  const leave = () => { if (!items || confirm(t`Discard these minutes?`)) onClose() }

  return (
    <dialog ref={ref} className="minutes wide" onCancel={e => { if (e.target !== ref.current) return; e.preventDefault(); leave() }} onClose={e => { if (e.target === ref.current) onClose() }}>
      <form onSubmit={e => { e.preventDefault(); if (items) insert(); else void ask() }}>
        <h2>{t`Minutes with the AI`}</h2>
        {!items ? (
          <>
            <p>{t`The AI reads “${nameOf(path)}” with everything you wrote and the transcript of the recording, and suggests a summary, decisions and tasks. You choose what goes into the note.`}</p>
            {silent.length > 0 && <p>{t`The recording is not written out yet, so the AI does not know what was said.`} <button type="button" className="link" onClick={() => onWriteOut(silent)}>{t`Write out the recording first`}</button></p>}
            {empty && !silent.length && <p className="muted">{t`There is hardly any text in this note yet.`}</p>}
            {busy && <p className="muted" role="status">{t`The AI is writing. That can take a minute…`}</p>}
          </>
        ) : KINDS.map(([kind, name]) => (
          <fieldset key={kind}><legend>{name}</legend>
            {!items[kind].length && <p className="muted">{t`Nothing found.`}</p>}
            {items[kind].map((x, i) => (
              <div key={i} className={x.use ? 'point' : 'point off'}>
                <input type="checkbox" checked={x.use} aria-label={t`Use: ${x.text}`} onChange={e => change(kind, i, { use: e.target.checked })} />
                <textarea rows={1} value={x.text} aria-label={`${name} ${i + 1}`} onChange={e => change(kind, i, { text: e.target.value })} />
                {kind === 'tasks' && <span className="for">
                  <input value={x.who} aria-label={t`Who`} placeholder={t`Who`} autoComplete="off" onChange={e => change(kind, i, { who: e.target.value })} />
                  <input type="date" value={x.due} aria-label={t`Due`} onChange={e => change(kind, i, { due: e.target.value })} />
                </span>}
              </div>
            ))}
          </fieldset>
        ))}
        {items && <small className="muted">{t`An AI can be wrong, above all with names and numbers. Compare it with what was said.`}</small>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" onClick={leave}>{t`Cancel`}</button>
          {noAi ? <button type="button" className="primary" onClick={onAiSettings}>{t`Set up AI`}</button>
            : items ? <button className="primary" disabled={!count}>{t`Insert into the note`}</button>
            : <button className="primary" disabled={!!busy || (empty && !silent.length)}>{t`Suggest minutes`}</button>}
        </div>
      </form>
    </dialog>
  )
}
