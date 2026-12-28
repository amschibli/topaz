import { useEffect, useRef, useState, type FormEvent } from 'react'
import { appendCards, cardText } from '../cards/convert.ts'
import type { CardSettings } from '../cards/settings.ts'
import { t } from '../i18n.ts'

interface Props {
  path: string
  front: string
  settings: CardSettings
  text: () => string
  onChange: (text: string) => void
  onClose: () => void
}
/** Asks for a question and its answer, and writes them into the note as a flashcard. */
export function NewCardDialog({ path, front: start, settings, text, onChange, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const question = useRef<HTMLTextAreaElement>(null)
  const answer = useRef<HTMLTextAreaElement>(null)
  const [front, setFront] = useState(start)
  const [back, setBack] = useState('')
  const [made, setMade] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => { ref.current!.showModal(); (start ? answer : question).current!.focus() }, [])
  const ready = !!front.trim() && !!back.trim()
  const add = () => {
    if (!ready) return false
    const card = cardText('basic', front, back, [], settings)
    if (!card) { setError(t`This cannot be a flashcard. Try it with simpler text.`); return false }
    try { onChange(appendCards(path, text(), [card], settings)) } catch (e) { setError(e instanceof Error ? e.message : t`Something went wrong`); return false }
    setError('')
    return true
  }
  const submit = (e: FormEvent) => { e.preventDefault(); if (add()) ref.current!.close() }
  const next = () => {
    if (!add()) return
    setMade(n => n + 1)
    setFront('')
    setBack('')
    question.current!.focus()
  }
  return (
    <dialog ref={ref} className="new-card" aria-labelledby="new-card-title" onClose={onClose}>
      <form onSubmit={submit}>
        <h2 id="new-card-title">{t`Create flashcard`}</h2>
        <label>{t`Question`}<textarea ref={question} rows={2} value={front} onChange={e => setFront(e.target.value)} /></label>
        <label>{t`Answer`}<textarea ref={answer} rows={3} value={back} onChange={e => setBack(e.target.value)} /></label>
        <p className={error ? 'error' : 'muted'} role={error ? 'alert' : 'status'}>{error || (made > 0 ? (made === 1 ? t`1 card is in the note.` : t`${made} cards are in the note.`) : t`The card goes to the end of this note. Topaz asks you again at the right time.`)}</p>
        <div className="actions">
          <button type="button" onClick={() => ref.current!.close()}>{made ? t`Close` : t`Cancel`}</button>
          <button type="button" disabled={!ready} onClick={next}>{t`Create and add another`}</button>
          <button className="primary" disabled={!ready}>{t`Create`}</button>
        </div>
      </form>
    </dialog>
  )
}
