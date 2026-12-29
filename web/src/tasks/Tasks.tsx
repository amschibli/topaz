import { CalendarClock, Flag, Hourglass } from 'lucide-react'
import { useMemo, useState } from 'react'
import { locale, t } from '../i18n.ts'
import { nameOf } from '../links.ts'
import { IssueList } from './IssueList.tsx'
import { useIssues, type Issue } from './issues.ts'
import { isOn } from '../settings/areas.ts'
import { settings, useSettings } from '../settings/store.ts'
import { byPerson, withoutPerson } from './people.ts'
import { plain } from './plain.ts'
import { arrange, GROUPINGS, ORDERS, type Grouping, type Groups, type Order, type Priority, type Task } from './tasks.ts'

export function TaskRow({ task, onTick, onOpen, onPriority, onPlan, showDate = true, showNote = true, alone = false }: { /** The person is named above it. */ alone?: boolean; onPlan?: (t: Task) => void; task: Task; onTick: (t: Task) => void; onOpen: (t: Task) => void; onPriority?: (t: Task, p: Priority) => void; showDate?: boolean; showNote?: boolean }) {
  return (
    <li className="task">
      <input type="checkbox" checked={task.done} disabled={task.done || task.foreign} aria-label={t`Done: ${plain(task.text)}`} onChange={() => onTick(task)}
        title={task.foreign ? t`Topaz does not know this rule for repeating. Tick it in Obsidian, so that the plugin Tasks creates the next one` : undefined} />
      <button onClick={() => onOpen(task)}>
        <span>{alone && task.who ? withoutPerson(task.text, task.who) : plain(task.text)}</span>
        <small className="muted">{[showDate && task.due && dateText(task.due), showNote && nameOf(task.path), task.foreign ? t`repeats, tick it in Obsidian` : task.repeats && t`repeats`].filter(Boolean).join(' · ')}</small>
      </button>
      {onPlan && <button className="icon" aria-label={t`Find time for ${plain(task.text)}`} title={t`Find time in the calendar`} onClick={() => onPlan(task)}><CalendarClock /></button>}
      {onPriority ? (
        <span className={`priority p${task.priority}`} title={PRIORITIES[task.priority]}>
          <Flag />
          <select value={task.priority} aria-label={t`Priority of ${plain(task.text)}`} onChange={e => onPriority(task, Number(e.target.value) as Priority)}>{PRIORITIES.map((p, i) => <option key={i} value={i}>{p}</option>)}</select>
        </span>
      ) : task.priority < 3 && <span className={`priority p${task.priority}`} title={PRIORITIES[task.priority]}><Flag aria-label={PRIORITIES[task.priority]} /></span>}
    </li>
  )
}

const DATE = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const YEAR = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
/** The year only if the day could be taken for one in another year. In December, the tenth of January is the next one. */
const dateText = (due: string) => {
  const at = Date.parse(due)
  return Number.isNaN(at) ? due : (Math.abs(at - Date.now()) < 180 * 86_400_000 ? DATE : YEAR).format(at)
}
const PRIORITIES = [t`Highest`, t`High`, t`Medium`, t`No priority`, t`Low`, t`Lowest`]
const TIMES: Record<string, string> = { overdue: t`Overdue`, today: t`Today`, tomorrow: t`Tomorrow`, week: t`Next 7 days`, later: t`Later`, '': t`Without a date` }
const GROUP_NAMES: Record<Grouping, string> = { date: t`Date`, priority: t`Priority`, note: t`Note`, folder: t`Folder`, tag: t`Tag` }
const ORDER_NAMES: Record<Order, string> = { date: t`Date`, priority: t`Priority`, name: t`Name` }

const nameOfGroup = (by: Grouping, key: string) => by === 'date' ? TIMES[key]! : by === 'priority' ? PRIORITIES[Number(key)]! : by === 'note' ? nameOf(key)
  : by === 'folder' ? key.replaceAll('/', ' / ') || t`Top folder` : key ? '#' + key : t`Without a tag`

/** The groups that are open. When the app starts, those are that matter now. */
let opened: ReadonlySet<string> = new Set(['dateoverdue', 'datetoday'])

/** Open tasks of all notes, sorted into groups. */
export function Tasks({ groups, day, onTick, onOpen, onPriority, onPlan, onNewBoard, onNames, onAddIssue, onOpenNote }: {
  onAddIssue: (i: Issue) => void
  onOpenNote: (path: string) => void
  /** Opens the setting for the own name. */
  onNames: () => void
  onPlan: (t: Task) => void
  groups: Groups; day: string; onTick: (t: Task) => void; onOpen: (t: Task) => void; onPriority: (t: Task, p: Priority) => void; onNewBoard: () => void
}) {
  const s = useSettings()
  const { taskGroup: by, taskOrder: order, myNames } = s
  const withIssues = isOn(s, 'issues')
  const [shown, setShown] = useState(opened)
  const toggle = (id: string, open: boolean) => {
    if (opened.has(id) === open) return
    const next = new Set(opened)
    if (open) next.add(id)
    else next.delete(id)
    setShown(opened = next)
  }
  const { issues, reload } = useIssues(withIssues)
  const all = useMemo(() => Object.values(groups).flat() as Task[], [groups])
  const list = useMemo(() => arrange(groups, day, by, order), [groups, day, by, order])
  // Names in notes of meetings. Before the user has said which one is their own, all of these tasks stay in the list.
  const names = useMemo(() => (myNames.trim() ? [] : [...new Set([...groups.overdue, ...groups.today, ...groups.later, ...groups.none].flatMap(x => (x.who?.name ? x.who.name.split(', ') : [])))].sort((a, b) => a.localeCompare(b)).slice(0, 8)), [groups, myNames])
  const people = useMemo(() => byPerson(groups.waiting), [groups])
  return (
    <div className="cards">
      <div className="decks">
        {names.length > 0 && (
          <div className="who-am-i" role="group" aria-label={t`Which of these names is yours?`}>
            <p>{t`Some tasks from meetings have a name in front. Which one is yours? Topaz then lists the others under “Waiting for others”.`}</p>
            <div className="deck-actions">{names.map(n => <button key={n} onClick={() => settings.set('myNames', n)}>{n}</button>)}<button onClick={() => settings.set('myNames', t`me`)}>{t`None of them is me`}</button><button onClick={onNames}>{t`Another name…`}</button></div>
          </div>
        )}
        {!list.length && !people.length && <p>{t`No open tasks. Write them in any note, with a day if you like:`}</p>}
        {!list.length && !people.length && <pre>{t`- [ ] Water the plants 📅`} {day}</pre>}
        {list.length > 0 && (
          <div className="task-order">
            <label>{t`Group by`}<select value={by} onChange={e => settings.set('taskGroup', e.target.value as Grouping)}>{GROUPINGS.map(g => <option key={g} value={g}>{GROUP_NAMES[g]}</option>)}</select></label>
            <label>{t`Sort by`}<select value={order} onChange={e => settings.set('taskOrder', e.target.value as Order)}>{ORDERS.map(o => <option key={o} value={o}>{ORDER_NAMES[o]}</option>)}</select></label>
          </div>
        )}
        {list.map(g => (
          <details key={by + g.key} open={shown.has(by + g.key)} onToggle={e => toggle(by + g.key, e.currentTarget.open)} className={by === 'date' && g.key === 'overdue' ? 'task-group overdue' : 'task-group'}>
            <summary><h2>{nameOfGroup(by, g.key)}</h2> <span className="muted">{g.tasks.length}</span></summary>
            <ul className="tasks">{g.tasks.slice(0, 300).map(x => <TaskRow key={`${x.path}/${x.line}`} task={x} onTick={onTick} onOpen={onOpen} onPriority={onPriority} onPlan={onPlan} showDate={by !== 'date' || !['today', 'tomorrow'].includes(g.key)} showNote={by !== 'note'} />)}</ul>
            {g.tasks.length > 300 && <p className="muted">{t`and ${g.tasks.length - 300} more`}</p>}
          </details>
        ))}
        {people.length > 0 && (
          <section className="waiting-for">
            <h2><Hourglass />{t`Waiting for others`}</h2>
            {people.map(p => {
              const late = p.tasks.filter(x => x.due && x.due < day).length
              return (
                <details key={p.name} open={shown.has('who ' + p.name)} onToggle={e => toggle('who ' + p.name, e.currentTarget.open)} className="task-group">
                  <summary><h2>{p.name || t`Someone`}</h2> <span className="muted">{p.tasks.length}</span>{late > 0 && <span className="error">{t`${late} overdue`}</span>}</summary>
                  <ul className="tasks">{p.tasks.slice(0, 300).map(x => <TaskRow key={`${x.path}/${x.line}`} task={x} onTick={onTick} onOpen={onOpen} alone />)}</ul>
                  {p.name && !p.name.includes(',') && p.tasks.some(x => !x.who!.tagged) && <button className="link" onClick={() => settings.set('myNames', [myNames.trim(), p.name].filter(Boolean).join(', '))}>{t`That is me`}</button>}
                </details>
              )
            })}
          </section>
        )}
        {withIssues && <IssueList issues={issues} tasks={all} day={day} dateText={dateText} shown={shown} onToggle={toggle} onReload={reload} onAdd={onAddIssue} onOpen={onOpenNote} />}
        <div className="deck-actions"><button onClick={onNewBoard}>{t`New Kanban board`}</button></div>
      </div>
    </div>
  )
}
