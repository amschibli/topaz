import { t } from '../i18n.ts'
import { useEffect, useRef, useState } from 'react'
import { forAi } from '../ai/hide.ts'
import { aiStyle } from '../ai/useAi.ts'
import { api, ApiError } from '../api.ts'
import { nameOf } from '../links.ts'
import type { Vault } from '../vault.ts'
import { withoutSchedules } from './AskAi.tsx'
import { appendCards, cardText } from './convert.ts'
import { parseNote } from './parse.ts'
import type { CardConfig } from './useCardSettings.ts'

export interface Draft { front: string; back: string; use: boolean; source?: number | null }
/** Text from a PDF, with the link that leads back to it. */
export interface Passage { text: string; page: number; /** The page as people call it. */ where: string; link: string }
interface Props { vault: Vault; path: string; /** Instead of the note, which then only gets the cards. */ passages?: Passage[]; config: CardConfig; onClose: () => void; onAiSettings: () => void; onAdded: (n: number) => void }

/** Suggested cards, to change and to choose from. */
export function DraftList({ drafts, onChange, note }: { drafts: Draft[]; onChange: (i: number, c: Partial<Draft>) => void; note?: (d: Draft) => string | undefined }) {
  return (
    <ul className="drafts">
      {drafts.map((d, i) => (
        <li key={i} className={d.use ? '' : 'off'}>
          <input type="checkbox" checked={d.use} onChange={e => onChange(i, { use: e.target.checked })} aria-label={t`Use card ${i + 1}`} />
          <div>
            <textarea value={d.front} rows={1} aria-label={t`Question ${i + 1}`} onChange={e => onChange(i, { front: e.target.value })} />
            <textarea value={d.back} rows={1} aria-label={t`Answer ${i + 1}`} onChange={e => onChange(i, { back: e.target.value })} />
            {note?.(d) && <small className="muted">{note(d)}</small>}
          </div>
        </li>
      ))}
    </ul>
  )
}

/** Flashcards suggested by the AI. Nothing is saved before the user has looked at them. */
export function DraftCards({ vault, path, passages, config, onClose, onAiSettings, onAdded }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const [drafts, setDrafts] = useState<Draft[] | null>(null)
  const [error, setError] = useState('')
  const [noAi, setNoAi] = useState(false)
  const s = config.settings
  const blocked = config.problem ?? (s ? '' : t`The flashcard settings of your vault are not loaded yet. Try again in a moment.`)

  useEffect(() => { ref.current?.showModal() }, [])
  useEffect(() => {
    if (blocked || !s) return
    const stop = new AbortController()
    const text = vault.notes.get(path)?.text ?? ''
    if (!passages && !text.trim()) { setError(t`This note is empty.`); return }
    api.draftCards(passages ? { passages: passages.map(p => forAi(p.text)) } : { note: withoutSchedules(forAi(text)) }, parseNote(path, text, s).map(q => forAi(q.key)), aiStyle(), stop.signal).then(
      r => setDrafts(r.cards.map(c => ({ ...c, use: true }))),
      e => {
        if (stop.signal.aborted) return
        setNoAi(e instanceof ApiError && e.status === 409)
        setError(e instanceof Error ? e.message : t`Something went wrong`)
      })
    return () => stop.abort()
    // Asks once per dialog, not again whenever the note changes.
  }, [])

  const change = (i: number, c: Partial<Draft>) => setDrafts(d => d!.map((x, n) => (n === i ? { ...x, ...c } : x)))
  const chosen = drafts?.filter(d => d.use) ?? []
  const from = (d: Draft) => passages?.[(d.source ?? 0) - 1]
  function add() {
    const texts = chosen.map(d => { const link = from(d)?.link; return cardText('basic', d.front, d.back.trim() + (link ? (d.back.trim().includes('\n') ? '\n' : ' ') + link : ''), [], s!) })
    const bad = texts.indexOf(null)
    if (bad >= 0) return setError(t`This card cannot be saved as a flashcard: “${chosen[bad]!.front || t`without a question`}”. Change or deselect it.`)
    try {
      const text = appendCards(path, vault.notes.get(path)?.text ?? '', texts as string[], s!)
      if (vault.notes.has(path)) vault.update(path, () => text)
      else vault.create(path, text)
      onAdded(texts.length)
      onClose()
    } catch (e) { setError(e instanceof Error ? e.message : t`Something went wrong`) }
  }

  return (
    <dialog ref={ref} className="wide" onClose={onClose}>
      <form onSubmit={e => { e.preventDefault(); add() }}>
        <h2>{t`Flashcards for “${nameOf(path)}”`}</h2>
        {blocked ? <p className="error" role="alert">{blocked}</p>
          : drafts === null ? !error && <p className="muted" role="status">{passages ? t`The AI is reading the text…` : t`The AI is reading the note…`}</p>
          : drafts.length === 0 ? <p>{passages ? t`The AI found nothing new worth a flashcard in this text.` : t`The AI found nothing new worth a flashcard in this note.`}</p>
          : (
            <DraftList drafts={drafts} onChange={change} note={d => from(d)?.where} />
          )}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" onClick={onClose}>{t`Cancel`}</button>
          {noAi ? <button type="button" className="primary" onClick={onAiSettings}>{t`Set up AI`}</button>
            : <button className="primary" disabled={!chosen.length}>{chosen.length ? t`Add ${chosen.length} to note` : t`Add to note`}</button>}
        </div>
      </form>
    </dialog>
  )
}
