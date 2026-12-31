import { cardsText, t } from '../i18n.ts'
import { FileText, Keyboard, Mic, Pause, Pencil, Sparkles, Undo2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Html } from '../Html.tsx'
import { nameOf } from '../links.ts'
import { goalOf, secondsFor } from '../learn/goal.ts'
import { ChangedText } from './OutdatedCards.tsx'
import { keepAsRight, useOutdated } from './useOutdated.ts'
import { GoalBar } from '../learn/GoalBar.tsx'
import { settings as preferences, useSettings } from '../settings/store.ts'
import type { Vault } from '../vault.ts'
import { AskAi } from './AskAi.tsx'
import { answer, deckTree, idOf, inDeck, pauseCard, questionsOf, reviewQueue, takeBack, turnFor, type Item, type Undo } from './deck.ts'
import { fieldsOf, withEdited } from './edit.ts'
import { EditCard } from './EditCard.tsx'
import type { Question } from './parse.ts'
import { linksFor } from '../embeds.ts'
import { examShares } from '../learn/plans.ts'
import { countReview, syncReviews, useReviewCounts } from './log.ts'
import { render } from './markdown.ts'
import { compareAnswer, expectedAnswer, type Comparison, type Piece } from './typed.ts'
import { waitText, type Rating } from './schedule.ts'
import { canListen } from '../voice.ts'
import type { CardConfig } from './useCardSettings.ts'

const RATINGS: [Rating, string][] = [['again', t`Again`], ['hard', t`Hard`], ['good', t`Good`], ['easy', t`Easy`]]

const checkText = (typed: string) => t`My answer: ${typed.trim()}`

const VERDICTS: Record<Comparison['verdict'], string> = { right: t`Right`, part: t`One of the answers`, different: t`Not quite the same`, none: t`Your answer` }
export function TypedAnswer({ result: r }: { result: Comparison }) {
  const show = (list: Piece[], wrong: 'extra' | 'left-out') => list.map((p, i) => (p.ok ? p.text : <span key={i} className={wrong}>{p.text}</span>))
  return (
    <div className={`typed ${r.verdict}`} role="status">
      <strong>{VERDICTS[r.verdict]}</strong>
      <p>{show(r.typed, 'extra')}</p>
      {r.verdict === 'different' && <p>{show(r.expected, 'left-out')}</p>}
    </div>
  )
}

interface Props {
  vault: Vault
  dbName: string
  config: CardConfig
  deck: string
  day: string
  onOpen: (path: string, at: { from: number; to: number }) => void
  onAiSettings: () => void
  /** The chat about a card was opened or closed. */
  onAsking: (on: boolean) => void
}

export function Review({ vault, dbName, config, deck, day, onOpen, onAiSettings, onAsking }: Props) {
  const { settings: s, problem } = config
  const [queue, setQueue] = useState<Item[] | null>(null)
  const [shown, setShown] = useState(false)
  const [asking, setAsking] = useState<{ first?: string; talk?: boolean } | null>(null)
  const [typed, setTyped] = useState('')
  const [editing, setEditing] = useState<Question | null>(null)
  const [history, setHistory] = useState<{ undo: Undo; queue: Item[]; again: boolean; paused?: boolean }[]>([])
  const [error, setError] = useState('')
  const { showIntervals, typeAnswers } = useSettings()
  const outdated = useOutdated(vault, problem ? null : s)
  const since = useRef(Date.now())
  const answered = useReviewCounts(dbName)[day]
  const reset = () => { since.current = Date.now(); setShown(false); setAsking(null); setTyped('') }
  const toggleTyping = () => preferences.set('typeAnswers', !preferences.get().typeAnswers)
  const loading = !s || (vault.state.kind === 'syncing' && !vault.notes.size)

  useEffect(() => {
    if (queue || loading || problem) return
    const { newCards, dueOrder, shuffleNew, plans, examStart } = preferences.get()
    const questions = questionsOf(vault, s!)
    const newLimit = newCards === 'all' ? Infinity : Number(newCards)
    setQueue(reviewQueue(questions, deck, day, s!, Math.random, { newLimit, exams: examShares(plans, questions, day, examStart), oldestFirst: dueOrder === 'oldest', shuffleNew }))
  }, [queue, loading, problem, vault, deck, day, s])

  // Cards that vanished or were answered elsewhere in the meantime are passed over.
  const { at, turn } = useMemo(() => {
    let i = 0
    let found = null
    if (queue && s) while (i < queue.length && !(found = turnFor(vault, queue[i]!, s, day))) i++
    return { at: i, turn: found }
  }, [vault, vault.textVersion, queue, s, day])
  const item = turn ? queue![at]! : null

  const rate = useCallback((r: Rating) => {
    if (!turn || !item || !s) return
    // The time counts from the answer on, and not from when the card was shown.
    const next = turnFor(vault, item, s, day)?.next[r] ?? turn.next[r]
    const undo = answer(vault, item, next, s)
    const seconds = secondsFor(since.current, Date.now())
    reset()
    if (!undo) return
    countReview(dbName, day, r === 'again', 1, seconds)
    setHistory(h => [...h, { undo, queue: queue!.slice(at), again: r === 'again' }])
    const rest = queue!.slice(at + 1).filter(x => !(s.burySiblingCards && x.q === item.q))
    // With FSRS, a new card comes several times on its first day.
    setQueue(next.due <= day ? [...rest, item] : rest)
  }, [vault, dbName, day, item, turn, queue, at, s])
  const pause = useCallback(() => {
    if (!item || !s) return
    const undo = pauseCard(vault, item, true, s)
    reset()
    if (undo) setHistory(h => [...h, { undo, queue: queue!.slice(at), again: false, paused: true }])
    setQueue(queue!.slice(at + 1))
  }, [vault, item, queue, at, s])
  const undo = useCallback(() => {
    const last = history.at(-1)
    if (!last || !s) return
    setHistory(history.slice(0, -1))
    reset()
    if (takeBack(vault, last.undo, s)) { setQueue(last.queue); setError(''); if (!last.paused) countReview(dbName, day, last.again, -1) }
    else setError(t`This card was changed in the meantime, so the answer cannot be taken back.`)
  }, [vault, dbName, day, history, s])
  // Sent together a little later, and when leaving.
  useEffect(() => {
    if (!history.length) return
    const timer = setTimeout(() => void syncReviews(dbName), 3000)
    return () => clearTimeout(timer)
  }, [history, dbName])
  useEffect(() => () => void syncReviews(dbName), [dbName])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || el.closest('input, textarea, dialog, .cm-editor')) return
      const rating = RATINGS[Number(e.key) - 1]
      if ((e.key === ' ' || e.key === 'Enter') && !shown && turn && !el.closest('button, a, summary')) setShown(true)
      else if (rating && shown && turn) rate(rating[0])
      else if (e.key === ' ' && shown && turn && !asking && !el.closest('button, a, summary')) rate('good')
      else if (e.key === 'u') undo()
      else if (e.key === 'p' && turn) pause()
      else if (e.key === 'e' && turn && fieldsOf(turn.q)) setEditing(turn.q)
      else if (e.key === 'a' && shown && turn) setAsking({})
      else if (e.key === 'v' && shown && turn) setAsking({ talk: true })
      else if (e.key === 'c' && shown && turn && typed.trim()) setAsking({ first: checkText(typed) })
      else if (e.key === 't' && turn) toggleTyping()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [shown, turn, rate, undo, pause, typed, asking])

  if (problem) return <div className="cards"><p className="error" role="alert">{problem}</p></div>
  if (loading || !queue) return <div className="cards"><p className="muted" role="status">{t`Loading…`}</p></div>

  // Minutes of the focus timer are in the daily note, so here only cards count.
  const done = history.filter(h => !h.paused).length
  const goal = preferences.get().goalKind === 'cards' && done ? goalOf(preferences.get(), answered, 0, 1) : null
  const undoButton = history.length > 0 && <button onClick={undo} title="U"><Undo2 />{t`Undo`}</button>
  if (!turn || !item) {
    const more = deckTree(questionsOf(vault, s).filter(q => inDeck(q, deck)), day).fresh
    return (
      <div className="cards">
        <div className="done">
          <h2>{done ? t`Done for today` : t`Nothing to review`}</h2>
          <p>{done ? t`You answered ${cardsText(done)}.` : t`All cards in this deck are scheduled for later.`}</p>
          {goal && <GoalBar goal={goal} />}
          {more > 0 && <p className="muted">{more === 1 ? t`1 new card is left for another time.` : t`${more} new cards are left for another time.`}</p>}
          {error && <p className="error" role="alert">{error}</p>}
          <div className="deck-actions">{more > 0 && <button onClick={() => { reset(); setQueue(null) }}>{t`Learn more`}</button>}<button className="primary" onClick={() => { location.hash = '#cards' }}>{t`All decks`}</button>{undoButton}</div>
        </div>
      </div>
    )
  }
  const { q, card, next } = turn
  const links = linksFor(vault, q.path)
  const cloze = q.type === 'cloze'
  const old = shown ? outdated.find(o => o.q.path === q.path && o.q.key === q.key && o.q.nth === q.nth) : undefined
  return (
    <div className="cards review">
      <div className="study">
        <div className="study-bar muted">
          <button onClick={() => onOpen(q.path, { from: q.from, to: q.to })} title={t`Open the note at this card`}>
            <FileText />{[nameOf(q.path), ...q.headings.filter(h => h !== nameOf(q.path))].join(' › ')}
          </button>
          <span role="status">{t`${queue.length - at} left`}</span>
          {fieldsOf(q) && <button className="icon" aria-label={t`Edit the card`} title={t`Edit the card (E)`} onClick={() => setEditing(q)}><Pencil /></button>}
          <button className="icon" aria-label={t`Pause this card`} title={t`Pause this card: it is not asked until you continue it (P)`} onClick={pause}><Pause /></button>
          <button className="icon" aria-label={t`Type the answers`} aria-pressed={typeAnswers} title={t`Type the answers (T)`} onClick={toggleTyping}><Keyboard /></button>
          {undoButton}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="flashcard" key={idOf(item)}>
          {!(cloze && shown) && <Html className="md question" html={render(card.front, links)} />}
          {shown && <Html className="md answer" html={render(card.back, links)} />}
        </div>
        {shown && typed.trim() && <TypedAnswer result={compareAnswer(typed, expectedAnswer(card))} />}
        {old && (
          <details className="outdated-hint">
            <summary>{t`The note has changed since this card was written.`}</summary>
            <ChangedText change={old} />
            <div className="deck-actions">
              <button onClick={() => onOpen(q.path, { from: q.from, to: q.to })}>{t`Change the card`}</button>
              <button onClick={() => keepAsRight(old)}>{t`Still right`}</button>
            </div>
          </details>
        )}
        <div className="answers">
          {shown ? (
            <>
              {!asking && (
                <div className="ask-row">
                  {typed.trim() && <button className="ask" onClick={() => setAsking({ first: checkText(typed) })} title="C"><Sparkles />{t`Check my answer`}</button>}
                  <button className="ask" onClick={() => setAsking({})} title="A">{!typed.trim() && <Sparkles />}{t`Ask AI`}</button>
                  {canListen() && <button className="ask" onClick={() => setAsking({ talk: true })} title="V"><Mic />{t`Talk`}</button>}
                </div>
              )}
              <div className="ratings">
                {RATINGS.map(([r, label], i) => (
                  <button key={r} className={r} onClick={() => rate(r)} title={r === 'good' ? `${i + 1}, ${t`Space`}` : String(i + 1)}>{label}{showIntervals && <small>{waitText(next[r])}</small>}</button>
                ))}
              </div>
            </>
          ) : (
            <form className="type-answer" onSubmit={e => { e.preventDefault(); setShown(true) }}>
              {typeAnswers && (
                <textarea key={idOf(item)} rows={2} value={typed} autoFocus={matchMedia('(pointer: fine)').matches} aria-label={t`Your answer`} placeholder={t`Your answer`} autoCapitalize="none" autoCorrect="off" spellCheck={false}
                  onChange={e => setTyped(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); setShown(true) } else if (e.key === 'Escape') e.currentTarget.blur()
                  }} />
              )}
              <button className="primary" title={typeAnswers ? 'Enter' : t`Space`}>{t`Show answer`}</button>
            </form>
          )}
        </div>
      </div>
      {editing && <EditCard vault={vault} q={editing} settings={s!} onClose={() => setEditing(null)} onDone={(now, was) => {
        setQueue(list => list && withEdited(list, editing, now, was))
        setHistory(list => list.map(h => ({ ...h, queue: withEdited(h.queue, editing, now, was) })))
      }} />}
      {asking && <AskAi key={idOf(item) + (asking.first ?? '') + (asking.talk ?? '')} first={asking.first} talkNow={asking.talk} q={q} card={card} text={vault.notes.get(q.path)?.text ?? ''} onClose={() => setAsking(null)} onAiSettings={onAiSettings} onShown={onAsking} />}
    </div>
  )
}
