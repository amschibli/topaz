import { useEffect, useRef, useState } from 'react'
import { aiStyle } from '../ai/useAi.ts'
import { forAi } from '../ai/hide.ts'
import { api, ApiError } from '../api.ts'
import { t } from '../i18n.ts'
import { nameOf } from '../links.ts'
import type { Vault } from '../vault.ts'
import { noteFor } from './AskAi.tsx'
import type { Item } from './deck.ts'
import { DraftList, type Draft } from './DraftCards.tsx'
import { askAbout, replaceQuestion } from './improve.ts'
import type { CardSettings } from './settings.ts'

interface Props {
  vault: Vault; item: Item; settings: CardSettings
  onClose: () => void; onAiSettings: () => void
  /** With the text of the note before and after. */
  onDone: (cards: number, before: string, after: string) => void
}

/** A clearer card, or several smaller ones, in place of a difficult one. Nothing changes before the user has looked at them. */
export function ImproveCard({ vault, item, settings, onClose, onAiSettings, onDone }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const [drafts, setDrafts] = useState<Draft[] | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [noAi, setNoAi] = useState(false)
  // The list behind this may be drawn again while the AI is thinking.
  const [{ q, index }] = useState(item)
  const [card] = useState(() => askAbout({ q, index }))
  useEffect(() => { ref.current?.showModal() }, [])
  useEffect(() => {
    const stop = new AbortController()
    const { note } = noteFor(vault.notes.get(q.path)?.text ?? '', q.from)
    const hide = (c: { front: string; back: string }) => ({ front: forAi(c.front), back: forAi(c.back) })
    api.improveCard({ ...hide(card), others: card.others.map(hide), note, title: nameOf(q.path) }, aiStyle(), stop.signal).then(
      r => { setReason(r.reason); setDrafts(r.cards.map(c => ({ ...c, use: true }))) },
      e => {
        if (stop.signal.aborted) return
        setNoAi(e instanceof ApiError && e.status === 409)
        setError(e instanceof Error ? e.message : t`Something went wrong`)
      })
    return () => stop.abort()
    // Asks once per dialog.
  }, [])
  const chosen = drafts?.filter(d => d.use) ?? []
  function replace() {
    const before = vault.notes.get(q.path)?.text
    try {
      const after = before === undefined ? null : replaceQuestion(before, q, chosen, settings)
      if (after === null) throw new Error(t`This card was changed in the meantime. Close this window and try again.`)
      vault.update(q.path, () => after)
      onDone(chosen.length, before!, after)
      onClose()
    } catch (e) { setError(e instanceof Error ? e.message : t`Something went wrong`) }
  }
  return (
    <dialog ref={ref} className="wide" onClose={onClose}>
      <form onSubmit={e => { e.preventDefault(); replace() }}>
        <h2>{t`Improve a card`}</h2>
        <div className="old-card" role="group" aria-label={t`The old card`}><strong>{card.front}</strong><span>{card.back}</span></div>
        {drafts === null ? !error && <p className="muted" role="status">{t`The AI is looking for a better way to ask…`}</p> : (
          <>
            {reason && <p>{reason}</p>}
            <DraftList drafts={drafts} onChange={(i, c) => setDrafts(d => d!.map((x, n) => (n === i ? { ...x, ...c } : x)))} />
            <p className="muted">
              {q.type === 'cloze' ? t`The sentence stays in the note, without its blanks. The new cards come below it.` : t`The new cards take the place of the old one in the note.`}
              {q.cards.length > 1 && ' ' + t`All ${q.cards.length} cards of this text are replaced.`} {t`You learn them from the beginning.`}
            </p>
          </>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" onClick={onClose}>{t`Cancel`}</button>
          {noAi ? <button type="button" className="primary" onClick={() => { onClose(); onAiSettings() }}>{t`Set up AI`}</button>
            : <button className="primary" disabled={!chosen.length}>{t`Replace the card`}</button>}
        </div>
      </form>
    </dialog>
  )
}
