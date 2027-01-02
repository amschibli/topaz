import { locale, t } from './i18n.ts'
import { CalendarX, SquareTerminal, CalendarPlus, ClipboardCheck, FileText, GraduationCap, Hourglass, ListChecks, NotebookPen, Pin, Settings } from 'lucide-react'
import { lazy, Suspense, type ComponentProps } from 'react'
import { QuickNote } from './QuickNote.tsx'
import { folderOf, nameOf } from './links.ts'
import { useReviewCounts } from './cards/log.ts'
import { goalOf } from './learn/goal.ts'
import { GoalBar } from './learn/GoalBar.tsx'
import { LessonsToday } from './learn/LessonsToday.tsx'
import type { Planning } from './calendar/CalendarDialogs.tsx'
import { stepsOf } from './runs/runs.ts'
import { isOn, isShown, type Part } from './settings/areas.ts'
import { useActive } from './settings/store.ts'
import { TaskRow } from './tasks/Tasks.tsx'
import { byPerson, namesText } from './tasks/people.ts'
import type { Groups, Task } from './tasks/tasks.ts'
import type { Occurrence } from './calendar/events.ts'
import { expiryName, expiryText, type Expiry } from './expiry.ts'
import type { Vault } from './vault.ts'

const DayOverview = lazy(() => import('./calendar/DayOverview.tsx').then(m => ({ default: m.DayOverview })))
const DAY = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' })

interface Props {
  dbName: string
  vault: Vault
  onLesson: (o: Occurrence) => void
  /** Lessons of today that are over. */
  lessons: ComponentProps<typeof LessonsToday>
  onPlan: (what: Planning) => void
  onReview: () => void
  /** Opens the settings of the daily goal. */
  onGoal: () => void
  onSettings: () => void
  tasks: Groups
  due: number
  /** Cards that are due or new. Null while that is not known. */
  left: number | null
  /** Whether there are flashcards at all. */
  hasCards: boolean
  /** Minutes of the focus timer today. */
  focus: number
  day: string
  pins: string[]
  recent: string[]
  /** Runs of runbooks that are not finished. */
  runs: { path: string; text: string }[]
  capture: ComponentProps<typeof QuickNote>
  /** Notes that nobody has looked at for long. */
  checks: number
  /** Null if there is no code in the notes. */
  onSnippets: (() => void) | null
  /** What runs out soon or already did. */
  expiring: Expiry[]
  onOpen: (path: string) => void
  onTick: (t: Task) => void
  onOpenTask: (t: Task) => void
  onToday: () => void
}

const NO_TASKS: Groups = { overdue: [], today: [], later: [], none: [], waiting: [] }
/** What matters today, and a place to note something quickly. */
export function Home(p: Props) {
  const prefs = useActive()
  const [cards, learn] = [isOn(prefs, 'cards'), isOn(prefs, 'learn')]
  const shown = (part: Part) => isShown(prefs, part)
  const tasks = shown('tasks')
  const count = useReviewCounts(p.dbName)[p.day]
  // Without a single flashcard there is nothing to reach.
  const goal = prefs.goalKind === 'cards' && !p.hasCards ? null : goalOf(prefs, count, p.focus, p.left ?? 1)
  const due = cards && p.due > 0 && shown('due')
  const now = [...p.tasks.overdue, ...p.tasks.today]
  const owed = byPerson(p.tasks.waiting.filter(x => x.due && x.due <= p.day))
  const notes = (list: string[]) => (
    <ul className="note-links">{list.map(path => <li key={path}><button onClick={() => p.onOpen(path)}><FileText /><span>{nameOf(path)}</span><small>{folderOf(path)}</small></button></li>)}</ul>
  )
  return (
    <div className="home">
      <div className="home-page">
        <header>
          <h1>{DAY.format(new Date())}</h1>
          {/* On a PC it is at the left. */}
          <button className="icon phone-only" onClick={p.onSettings} aria-label={t`Settings`}><Settings /></button>
          <button onClick={p.onToday}><CalendarPlus />{t`Today's note`}</button>
        </header>
        {shown('quick') && <QuickNote {...p.capture} />}
        <div className="home-columns">
          <div>
            {shown('day') && (shown('calendar') || tasks) && <Suspense><DayOverview dbName={p.dbName} vault={p.vault} tasks={tasks ? p.tasks : NO_TASKS} onLesson={p.onLesson} onTick={p.onTick} onOpenTask={p.onOpenTask} onPlan={p.onPlan} /></Suspense>}
            {learn && <LessonsToday {...p.lessons} />}
            {prefs.reviewDay !== 'off' && new Date().getDay() === { friday: 5, saturday: 6, sunday: 0 }[prefs.reviewDay] && <button className="learn-link" onClick={p.onReview}><NotebookPen />{t`Look back on your week`}</button>}
            {(goal || due) && <div className="due-today">
              {due && (
              <section className="due-cards"><p><strong>{p.due}</strong> {p.due === 1 ? t`flashcard is due` : t`flashcards are due`}</p><button className="primary" onClick={() => { location.hash = '#review/' }}>{t`Review`}</button></section>
            )}
              {goal && <GoalBar goal={goal} onSettings={p.onGoal} />}
            </div>}
            {learn && <button className="learn-link" onClick={() => { location.hash = '#learn' }}><GraduationCap />{t`Learn: exams, focus timer and more`}</button>}
            {p.onSnippets && <button className="learn-link" onClick={p.onSnippets}><SquareTerminal />{t`Find a command or code`}</button>}
            {p.checks > 0 && <button className="learn-link" onClick={() => { location.hash = '#cleanup' }}><ClipboardCheck />{p.checks === 1 ? t`1 note has not been checked for long` : t`${p.checks} notes have not been checked for long`}</button>}
            {p.expiring.length > 0 && (
              <section>
                <h2><CalendarX />{t`Runs out soon`}</h2>
                <ul className="note-links expiring">{p.expiring.slice(0, 5).map(e => <li key={`${e.path} ${e.day} ${e.label}`} className={e.day < p.day ? 'over' : ''}><button onClick={() => p.onOpen(e.path)}><span>{expiryName(e)}</span> <small>{expiryText(e.day, p.day)}</small></button></li>)}</ul>
                {p.expiring.length > 5 && <button className="link" onClick={() => { location.hash = '#cleanup' }}>{t`${p.expiring.length - 5} more`}</button>}
              </section>
            )}
            {isOn(prefs, 'runbooks') && p.runs.length > 0 && (
              <section>
                <h2><ListChecks />{t`Runbooks in progress`}</h2>
                <ul className="note-links">{p.runs.map(r => { const steps = stepsOf(r.text); return <li key={r.path}><button onClick={() => p.onOpen(r.path)}><ListChecks /><span>{nameOf(r.path)}</span><small>{t`${steps.filter(s => s.state !== 'open').length} of ${steps.length} steps`}</small></button></li> })}</ul>
              </section>
            )}
            {tasks && shown('homeTasks') && <section>
              <h2>{t`Tasks for today`}</h2>
              {now.length ? <ul className="tasks">{now.slice(0, 8).map(t => <TaskRow key={`${t.path}/${t.line}`} task={t} onTick={p.onTick} onOpen={p.onOpenTask} showDate={t.due !== p.tasks.today[0]?.due} />)}</ul> : <p className="muted">{t`Nothing due.`}</p>}
              {owed.length > 0 && <button className="learn-link" onClick={() => { location.hash = '#tasks' }}><Hourglass />{t`Due from others: ${namesText(owed.map(o => o.name))}`}</button>}
              {now.length > 8 && <button className="link" onClick={() => { location.hash = '#tasks' }}>{t`${now.length - 8} more`}</button>}
            </section>}
          </div>
          <div>
            {p.pins.length > 0 && shown('pins') && <section><h2><Pin />{t`Pinned`}</h2>{notes(p.pins)}</section>}
            {shown('recent') && <section><h2>{t`Recent notes`}</h2>{p.recent.length ? notes(p.recent.slice(0, 8)) : <p className="muted">{t`Notes you open show up here.`}</p>}</section>}
          </div>
        </div>
      </div>
    </div>
  )
}
