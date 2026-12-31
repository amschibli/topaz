import { BookOpen, FileClock, GalleryVerticalEnd, GraduationCap, ListTodo, NotebookPen, Sparkles, Timer } from 'lucide-react'
import { lazy, Suspense, useMemo, useState, useSyncExternalStore, type ComponentProps, type FormEvent } from 'react'
import { deckTree, questionsOf, type Deck } from '../cards/deck.ts'
import { drawExam, setExam } from '../cards/exam.ts'
import { useReviewCounts } from '../cards/log.ts'
import type { CardConfig } from '../cards/useCardSettings.ts'
import { WeakTopics } from '../cards/WeakTopics.tsx'
import { addDays } from '../cards/schedule.ts'
import { cardsText, locale, t } from '../i18n.ts'
import { folderOf, nameOf } from '../links.ts'
import { settings as preferences, useSettings } from '../settings/store.ts'
import type { Vault } from '../vault.ts'
import type { Occurrence } from '../calendar/events.ts'
import type { Notice } from '../workspace/desk.ts'
import type { VaultSettings } from '../vaultSettings.ts'
import { remindFocus } from '../reminders/push.ts'
import { readFocus, startFocus, useFocus } from './focus.ts'
import { lastDays, learnedLine } from './journal.ts'
import { LessonsToday } from './LessonsToday.tsx'
import { dueNotes } from './notes.ts'
import { paperOf } from './paper.ts'
import { progressOf, unsureCards, type Plan } from './plans.ts'
import { DAYS } from './week.ts'
import { problemOf } from '../problem.ts'

const WeekPlan = lazy(() => import('./WeekPlan.tsx').then(m => ({ default: m.WeekPlan })))
const MissingLessons = lazy(() => import('./MissingLessons.tsx').then(m => ({ default: m.MissingLessons })))
const ExamIdeas = lazy(() => import('./ExamIdeas.tsx').then(m => ({ default: m.ExamIdeas })))
const DATE = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const LETTER = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' })

interface Props {
  vault: Vault
  dbName: string
  config: CardConfig
  settings: VaultSettings | null
  day: string
  onOpen: (path: string) => void
  /** Adds a line to today's note. */
  onNote: (line: string) => Promise<void>
  onLookBack: (paths: string[]) => void
  /** Lets the AI write a page about these cards. */
  onSummary: (topic: string, deck: string | null) => void
  /** Opens the settings of the daily goal. */
  onGoal: () => void
  lessons: ComponentProps<typeof LessonsToday>
  onReview: () => void
  /** Opens or makes the note of a lesson. */
  onLesson: (o: Occurrence) => void
  onNotice: (n: Notice) => void
  /** Compares the notes for an exam with its learning goals. */
  onObjectives: (topic: string, deck: string | null) => void
}

/** What to learn today, exams ahead, and what the last days brought. */
export function Learn({ vault, dbName, config, settings, day, onOpen, onNote, onLookBack, onSummary, onGoal, lessons, onReview, onLesson, onNotice, onObjectives }: Props) {
  const wanted = useSettings()
  const { plans } = wanted
  useSyncExternalStore(vault.subscribe, () => `${vault.textVersion} ${vault.listVersion}`)
  const counts = useReviewCounts(dbName)
  const { settings: s, problem } = config
  const questions = useMemo(() => (s && !problem ? questionsOf(vault, s) : []), [vault, vault.textVersion, vault.listVersion, s, problem])
  const root = deckTree(questions, day)
  // Those of the next days too, for the week.
  const reading = useMemo(() => (s && !problem ? dueNotes(vault.notes.values(), s, addDays(day, DAYS - 1), settings?.templates.folder) : [])
    .map(n => ({ ...n, words: vault.notes.get(n.path)!.text.split(/\s+/).length })), [vault, vault.textVersion, vault.listVersion, s, problem, settings, day])
  const again = reading.filter(n => !n.due || n.due <= day)
  const days = useMemo(() => (settings ? lastDays(vault.notes, settings.daily, 366) : []), [vault, vault.textVersion, vault.listVersion, settings, day])
  const week = days.slice(-7)
  const active = (d: typeof days[number]) => d.minutes > 0 || d.learned.length > 0 || (counts[d.day]?.[0] ?? 0) > 0
  let streak = 0
  // Today is not over yet, so it cannot break the row.
  for (let i = days.length - 1; i >= 0; i--) { if (active(days[i]!)) streak++; else if (i < days.length - 1) break }
  const topics = new Map<string, number>()
  for (const [topic, n] of week.flatMap(d => d.topics)) topics.set(topic, (topics.get(topic) ?? 0) + n)
  const learned = week.flatMap(d => d.learned.map(text => ({ text, path: d.path! }))).reverse()

  return (
    <div className="home learn">
      <div className="home-page">
        <header><h1>{t`Learn`}</h1>{root.due > 0 && <button onClick={() => { location.hash = '#review/' }}><GalleryVerticalEnd />{t`Review ${cardsText(root.due)}`}</button>}</header>
        {problem && <p className="error" role="alert">{problem}</p>}
        <Suspense><WeekPlan dbName={dbName} questions={questions} notes={reading} counts={counts} day={day} onSettings={onGoal} onWork={w => {
          if (w.kind === 'note') onOpen(w.to)
          else if (w.kind === 'test') practise(dbName, questions, w.to)
          else location.hash = '#review/' + encodeURIComponent(w.to)
        }} /></Suspense>
        <div className="home-columns">
          <div>
            <LessonsToday {...lessons} />
            <Suspense><MissingLessons vault={vault} dbName={dbName} onLesson={onLesson} onNotice={onNotice} /></Suspense>
            <Exams onSummary={onSummary} onObjectives={onObjectives} plans={plans} questions={questions} root={root} day={day} dbName={dbName} />
            {s && !problem && <WeakTopics questions={questions} settings={s} dbName={dbName} most={3} />}
            <section>
              <h2><BookOpen />{t`Notes to read again`}</h2>
              {again.length ? <ul className="note-links">{again.slice(0, 8).map(n => <li key={n.path}><button onClick={() => onOpen(n.path)}><BookOpen /><span>{nameOf(n.path)}</span><small>{n.due ? folderOf(n.path) : t`new`}</small></button></li>)}</ul>
                : <p className="muted">{t`Nothing today. Give a note the tag ${s?.tagsToReview[0] ?? '#review'} to see it here again after growing breaks.`}</p>}
              {again.length > 8 && <p className="muted">{t`${again.length - 8} more`}</p>}
            </section>
          </div>
          <div>
            <FocusStart dbName={dbName} topics={[...new Set([...plans.map(p => p.name), ...topics.keys()])].filter(Boolean)} />
            <Learned onNote={onNote} />
            <section>
              <h2>{t`The last seven days`}</h2>
              <ol className="week">{week.map(d => {
                const cards = counts[d.day]?.[0] ?? 0
                const about = [cards && cardsText(cards), d.minutes && t`${d.minutes} min focus`, d.learned.length && t`${d.learned.length} learned`].filter(Boolean).join(', ') || t`nothing`
                return <li key={d.day} className={active(d) ? 'studied' : ''} title={about}><span aria-hidden="true">{LETTER.format(Date.parse(d.day))}</span><span className="visually-hidden">{DATE.format(Date.parse(d.day))}: {about}</span></li>
              })}</ol>
              <dl className="facts-row">
                <div><dt>{t`Days in a row`}</dt><dd>{streak}</dd></div>
                <div><dt>{t`Cards answered`}</dt><dd>{week.reduce((n, d) => n + (counts[d.day]?.[0] ?? 0), 0)}</dd></div>
                <div><dt>{t`Minutes of focus`}</dt><dd>{week.reduce((n, d) => n + d.minutes, 0)}</dd></div>
              </dl>
              {topics.size > 0 && <p className="muted">{[...topics].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([topic, n]) => `${topic || t`Without a topic`}: ${n} min`).join(' · ')}</p>}
              {learned.length > 0 && <ul className="learned">{learned.slice(0, 6).map((l, i) => <li key={i}><button onClick={() => onOpen(l.path)}>{l.text}</button></li>)}</ul>}
              <button className="look-back" disabled={!week.some(d => d.path)} onClick={() => onLookBack(week.flatMap(d => d.path ?? []))}><Sparkles />{t`Look back with the AI`}</button>
              <button className="look-back" onClick={onReview}><NotebookPen />{t`Weekly review as a note`}</button>
            </section>
          </div>
        </div>
      </div>
    </div>
  )
}

function practise(dbName: string, questions: ReturnType<typeof questionsOf>, deck: string) {
  setExam(dbName, { items: drawExam(questions, deck, 20, false), at: 0, wrong: [] })
  location.hash = '#exam'
}

function Exams({ onSummary, onObjectives, plans, questions, root, day, dbName }: { onSummary: Props['onSummary']; onObjectives: Props['onObjectives']; plans: Plan[]; questions: ReturnType<typeof questionsOf>; root: Deck; day: string; dbName: string }) {
  const [form, setForm] = useState<Plan | null>(null)
  const decks = useMemo(() => { const list: string[] = []; const walk = (d: Deck) => { for (const c of d.children) { list.push(c.path); walk(c) } }; walk(root); return list }, [root])
  const save = (e: FormEvent) => {
    e.preventDefault()
    preferences.set('plans', [...plans, { ...form!, name: form!.name.trim() }].sort((a, b) => a.date.localeCompare(b.date)))
    setForm(null)
  }
  const card = (p: Plan) => <Exam onSummary={() => onSummary(p.name, p.deck)} onObjectives={() => onObjectives(p.name, p.deck)} key={p.date + p.name + p.deck} plan={p} questions={questions} day={day} dbName={dbName} onRemove={() => { if (confirm(t`Remove the exam “${p.name}”? Your flashcards stay.`)) preferences.set('plans', plans.filter(x => x !== p)) }} />
  const past = plans.filter(p => p.date < day)
  return (
    <section>
      <h2><GraduationCap />{t`Exams`}</h2>
      {!plans.length && !form && <p className="muted">{t`Enter an exam and its flashcards. Topaz then tells you how many new cards to learn each day.`}</p>}
      {plans.filter(p => p.date >= day).map(card)}
      {form ? (
        <form className="exam-form" onSubmit={save}>
          <label>{t`Name`}<input value={form.name} required maxLength={100} autoFocus autoComplete="off" onChange={e => setForm({ ...form, name: e.target.value })} /></label>
          <label>{t`Date`}<input type="date" value={form.date} required min={day} onChange={e => setForm({ ...form, date: e.target.value })} /></label>
          <label>{t`Flashcards`}<select value={form.deck} onChange={e => setForm({ ...form, deck: e.target.value })}>
            <option value="">{t`All flashcards`}</option>{decks.map(d => <option key={d} value={d}>{d.replaceAll('/', ' / ')}</option>)}
          </select></label>
          <div className="deck-actions"><button className="primary">{t`Save`}</button><button type="button" onClick={() => setForm(null)}>{t`Cancel`}</button></div>
        </form>
      ) : (
        <>
          <div className="deck-actions"><button disabled={plans.length >= 20} onClick={() => setForm({ name: '', date: '', deck: '' })}>{t`Add exam`}</button><button className="with-icon" onClick={() => onSummary('', null)}><Sparkles />{t`Write a summary…`}</button><button className="with-icon" onClick={() => onObjectives('', null)}><ListTodo />{t`Check learning goals…`}</button><button className="with-icon" onClick={() => { location.hash = '#old-exam' }}><FileClock />{paperOf(dbName) ? t`Continue the old exam` : t`Practise an old exam…`}</button></div>
          <Suspense><ExamIdeas dbName={dbName} plans={plans} onPick={(name, date) => setForm({ name, date, deck: '' })} /></Suspense>
        </>
      )}
      {past.length > 0 && <details className="past-exams"><summary>{t`Past exams`} ({past.length})</summary>{past.map(card)}</details>}
    </section>
  )
}

function Exam({ plan, questions, day, dbName, onSummary, onObjectives, onRemove }: { onSummary: () => void; onObjectives: () => void; plan: Plan; questions: ReturnType<typeof questionsOf>; day: string; dbName: string; onRemove: () => void }) {
  const p = progressOf(plan, questions, day, useSettings().examStart)
  const when = p.days < 0 ? t`is over` : p.days === 0 ? t`today` : p.days === 1 ? t`tomorrow` : t`in ${p.days} days`
  const parts = [['solid', t`Sits well`, p.solid], ['learning', t`Learning`, p.learning], ['fresh', t`New`, p.fresh]] as const
  const test = () => practise(dbName, questions, plan.deck)
  // Earlier, there is still time for them to come again by themselves.
  const unsure = p.days >= 0 && p.days <= 2 ? unsureCards(plan, questions, day) : []
  return (
    <article className="exam-plan" aria-label={plan.name}>
      <p><strong>{plan.name}</strong> <span className="muted">{when} · {DATE.format(Date.parse(plan.date))}</span></p>
      {p.total === 0 ? <p className="muted">{t`There are no flashcards in this deck yet.`}</p> : (
        <>
          <div className="parts" aria-hidden="true">{parts.map(([key, , n]) => n > 0 && <i key={key} className={key} style={{ flexGrow: n }} />)}</div>
          <p className="legend">{parts.map(([key, name, n]) => <span key={key}><i className={key} aria-hidden="true" />{name} {n}</span>)}</p>
          {p.days >= 0 && <p>{p.left > 0 || p.due > 0 ? t`Today: ${p.due} to repeat, ${p.left} new` : unsure.length ? t`Nothing is due today.` : t`Nothing to do today. You are on track.`}</p>}
          {unsure.length > 0 && <p>{unsure.length === 1 ? t`1 card is not sure yet and only comes again after the exam.` : t`${unsure.length} cards are not sure yet and only come again after the exam.`}</p>}
        </>
      )}
      <div className="deck-actions">
        {p.days >= 0 && p.due + p.fresh > 0 && <button className={p.due + p.left > 0 ? 'primary' : ''} onClick={() => { location.hash = '#review/' + encodeURIComponent(plan.deck) }}>{p.due + p.left > 0 ? t`Learn now` : t`Learn more`}</button>}
        {unsure.length > 0 && <button onClick={() => { setExam(dbName, { items: unsure, at: 0, wrong: [] }); location.hash = '#exam' }}>{t`Repeat unsure cards`}</button>}
        {p.days >= 0 && p.total > 0 && <button onClick={test}>{t`Practice exam`}</button>}
        {p.days >= 0 && p.total > 0 && <button onClick={onSummary}>{t`Summary…`}</button>}
        {p.days >= 0 && <button onClick={onObjectives}>{t`Learning goals…`}</button>}
        <button aria-label={t`Remove ${plan.name}`} onClick={onRemove}>{t`Remove`}</button>
      </div>
    </article>
  )
}

function FocusStart({ dbName, topics }: { dbName: string; topics: string[] }) {
  const running = useFocus(dbName)
  const [topic, setTopic] = useState('')
  const { focusMinutes } = useSettings()
  return (
    <section>
      <h2><Timer />{t`Focus timer`}</h2>
      {running ? <p className="muted">{t`The timer is running. The time goes into today’s note at the end.`}</p> : (
        <form className="focus-form" onSubmit={e => { e.preventDefault(); startFocus(dbName, topic, Number(focusMinutes)); remindFocus(readFocus(dbName)) }}>
          <input value={topic} list="focus-topics" maxLength={100} autoComplete="off" aria-label={t`Topic`} placeholder={t`What are you working on?`} onChange={e => setTopic(e.target.value)} />
          <datalist id="focus-topics">{topics.map(x => <option key={x} value={x} />)}</datalist>
          <select value={focusMinutes} aria-label={t`Length`} onChange={e => preferences.set('focusMinutes', e.target.value as typeof focusMinutes)}>{['15', '25', '45', '60', '90'].map(m => <option key={m} value={m}>{`${m} min`}</option>)}</select>
          <button className="primary">{t`Start`}</button>
        </form>
      )}
    </section>
  )
}

function Learned({ onNote }: { onNote: (line: string) => Promise<void> }) {
  const [text, setText] = useState('')
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  async function save() {
    if (!text.trim() || busy) return
    setBusy(true)
    try { await onNote(learnedLine(text)); setText(''); setMessage({ text: t`Saved in today’s note.` }) } catch (e) { setMessage({ text: problemOf(e), error: true }) } finally { setBusy(false) }
  }
  return (
    <section>
      <h2>{t`What did you learn today?`}</h2>
      <form className="capture" onSubmit={e => { e.preventDefault(); void save() }}>
        <textarea rows={2} value={text} aria-label={t`What did you learn today?`} placeholder={t`In your own words, that helps you remember it`} onChange={e => { setText(e.target.value); setMessage(null) }}
          onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void save() } }} />
        <div><span role="status" className={message?.error ? 'error' : 'muted'}>{message?.text}</span><button className="primary" disabled={!text.trim() || busy}>{t`Save`}</button></div>
      </form>
    </section>
  )
}
