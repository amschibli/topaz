import { cardsText, t } from '../i18n.ts'
import { Check, FileText, Keyboard, Sparkles, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { linksFor } from '../embeds.ts'
import { Html } from '../Html.tsx'
import { nameOf } from '../links.ts'
import { settings as preferences, useSettings } from '../settings/store.ts'
import type { Vault } from '../vault.ts'
import { AskAi } from './AskAi.tsx'
import { cardOf, deckTree, idOf, questionsOf, type Deck, type Item } from './deck.ts'
import { cardLine, drawExam, examOf, setExam, type Exam as Round } from './exam.ts'
import { render } from './markdown.ts'
import type { Question as CardQuestion } from './parse.ts'
import { TypedAnswer } from './Review.tsx'
import { compareAnswer, expectedAnswer } from './typed.ts'
import type { CardConfig } from './useCardSettings.ts'

interface Props {
  vault: Vault
  dbName: string
  config: CardConfig
  day: string
  onOpen: (path: string, at: { from: number; to: number }) => void
  onAiSettings: () => void
  onAsking: (on: boolean) => void
}

export function Exam(p: Props) {
  const { settings, problem } = p.config
  if (!settings || problem) return <div className="cards"><p className={problem ? 'error' : 'muted'} role="status">{problem ?? t`Loading…`}</p></div>
  return <Rounds {...p} questions={questionsOf(p.vault, settings)} />
}

function Rounds({ questions, ...p }: Props & { questions: CardQuestion[] }) {
  const [round, setRound] = useState(() => examOf(p.dbName, questions))
  const change = (e: Round | null) => { setExam(p.dbName, e); setRound(e) }
  if (!round) return <Start {...p} onStart={items => change({ items, at: 0, wrong: [] })} />
  const item = round.items[round.at]
  if (!item) return <Result round={round} onOpen={p.onOpen} onAgain={() => change({ items: round.wrong, at: 0, wrong: [] })} onNew={() => change(null)} />
  return <Question key={round.at} {...p} item={item} round={round} onEnd={() => change({ ...round, items: round.items.slice(0, round.at) })}
    onAnswer={right => change({ ...round, at: round.at + 1, wrong: right ? round.wrong : [...round.wrong, item] })} />
}

function Start({ vault, config, day, onStart }: Props & { onStart: (items: Item[]) => void }) {
  const [deck, setDeck] = useState('')
  const [count, setCount] = useState('20')
  const [learned, setLearned] = useState(false)
  const questions = questionsOf(vault, config.settings!)
  const root = deckTree(questions, day)
  const available = drawExam(questions, deck, Infinity, learned).length
  const list = (d: Deck): Deck[] => [d, ...d.children.flatMap(list)]
  return (
    <div className="cards">
      <form className="done exam-start" onSubmit={e => { e.preventDefault(); onStart(drawExam(questions, deck, count === 'all' ? Infinity : Number(count), learned)) }}>
        <h2>{t`Exam`}</h2>
        <p>{t`Random cards, whether they are due or not. Your answers do not change when you see a card again.`}</p>
        <label>{t`Deck`}<select value={deck} onChange={e => setDeck(e.target.value)}>{list(root).map(d => <option key={d.path} value={d.path}>{d.path ? d.path.replaceAll('/', ' / ') : t`All decks`}</option>)}</select></label>
        <label>{t`Number of cards`}<select value={count} onChange={e => setCount(e.target.value)}>{['10', '20', '50', '100', 'all'].map(n => <option key={n} value={n}>{n === 'all' ? t`All` : n}</option>)}</select></label>
        <label className="check"><input type="checkbox" checked={learned} onChange={e => setLearned(e.target.checked)} />{t`Only cards I have already studied`}</label>
        <p className="muted" role="status">{available === 1 ? t`1 card to choose from.` : t`${available} cards to choose from.`}</p>
        <div className="deck-actions"><button className="primary" disabled={!available}>{t`Start`}</button><button type="button" onClick={() => { location.hash = '#cards' }}>{t`Cancel`}</button></div>
      </form>
    </div>
  )
}

function Question({ vault, item, round, onOpen, onAiSettings, onAsking, onAnswer, onEnd }: Props & { item: Item; round: Round; onAnswer: (right: boolean) => void; onEnd: () => void }) {
  const [shown, setShown] = useState(false)
  const [typed, setTyped] = useState('')
  const [asking, setAsking] = useState(false)
  const { typeAnswers } = useSettings()
  const toggleTyping = () => preferences.set('typeAnswers', !preferences.get().typeAnswers)
  const { q } = item
  const card = cardOf(item)
  const links = linksFor(vault, q.path)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || el.closest('input, textarea, select, dialog, .cm-editor')) return
      if ((e.key === ' ' || e.key === 'Enter') && !shown && !el.closest('button, a, summary')) setShown(true)
      else if (shown && (e.key === '1' || e.key === '2')) onAnswer(e.key === '2')
      else if (shown && e.key === 'a') setAsking(true)
      else if (e.key === 't') toggleTyping()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  return (
    <div className="cards review">
      <div className="study">
        <div className="study-bar muted">
          <button onClick={() => onOpen(q.path, { from: q.from, to: q.to })} title={t`Open the note at this card`}><FileText />{nameOf(q.path)}</button>
          <span role="status">{t`${round.at + 1} of ${round.items.length}`}</span>
          <button className="icon" aria-label={t`Type the answers`} aria-pressed={typeAnswers} title={t`Type the answers (T)`} onClick={toggleTyping}><Keyboard /></button>
          <button onClick={onEnd}>{t`End`}</button>
        </div>
        <div className="flashcard">
          {!(q.type === 'cloze' && shown) && <Html className="md question" html={render(card.front, links)} />}
          {shown && <Html className="md answer" html={render(card.back, links)} />}
        </div>
        {shown && typed.trim() && <TypedAnswer result={compareAnswer(typed, expectedAnswer(card))} />}
        <div className="answers">
          {shown ? (
            <>
              {!asking && <div className="ask-row"><button className="ask" title="A" onClick={() => setAsking(true)}><Sparkles />{typed.trim() ? t`Check my answer` : t`Ask AI`}</button></div>}
              <div className="ratings two">
                <button className="again" title="1" onClick={() => onAnswer(false)}><X />{t`Wrong`}</button>
                <button className="good" title="2" onClick={() => onAnswer(true)}><Check />{t`Right`}</button>
              </div>
            </>
          ) : (
            <form className="type-answer" onSubmit={e => { e.preventDefault(); setShown(true) }}>
              {typeAnswers && (
                <textarea rows={2} value={typed} autoFocus={matchMedia('(pointer: fine)').matches} aria-label={t`Your answer`} placeholder={t`Your answer`} autoCapitalize="none" autoCorrect="off" spellCheck={false}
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
      {asking && <AskAi q={q} card={card} text={vault.notes.get(q.path)?.text ?? ''} first={typed.trim() ? t`My answer: ${typed.trim()}` : undefined} onClose={() => setAsking(false)} onAiSettings={onAiSettings} onShown={onAsking} />}
    </div>
  )
}

function Result({ round, onOpen, onAgain, onNew }: { round: Round; onOpen: Props['onOpen']; onAgain: () => void; onNew: () => void }) {
  const total = round.items.length
  const right = total - round.wrong.length
  return (
    <div className="cards">
      <div className="done">
        <h2>{total ? t`${Math.round((right / total) * 100)}% right` : t`No card was answered`}</h2>
        {total > 0 && <p>{t`${right} of ${cardsText(total)}.`}</p>}
        <div className="deck-actions">
          {round.wrong.length > 0 && <button className="primary" onClick={onAgain}>{t`Repeat the wrong ones`}</button>}
          <button onClick={onNew}>{t`New exam`}</button>
          <button onClick={() => { location.hash = '#cards' }}>{t`All decks`}</button>
        </div>
        {round.wrong.length > 0 && <><h3>{t`Wrong`}</h3><CardList items={round.wrong} onOpen={onOpen} /></>}
      </div>
    </div>
  )
}

export function CardList({ items, onOpen, extra }: { items: Item[]; onOpen: Props['onOpen']; /** Next to each card. */ extra?: (item: Item) => ReactNode }) {
  return (
    <ul className="card-list">
      {items.map(i => <li key={idOf(i)}><button onClick={() => onOpen(i.q.path, { from: i.q.from, to: i.q.to })}><span>{cardLine(cardOf(i))}</span><small className="muted">{nameOf(i.q.path)}</small></button>{extra?.(i)}</li>)}
    </ul>
  )
}
