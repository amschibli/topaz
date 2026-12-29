import { CalendarClock, CalendarDays, Coffee, GraduationCap, TriangleAlert } from 'lucide-react'
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { OWN_CALENDAR } from '../api.ts'
import { locale, t } from '../i18n.ts'
import { useSettings } from '../settings/store.ts'
import { TaskRow } from '../tasks/Tasks.tsx'
import type { Groups, Task } from '../tasks/tasks.ts'
import { clock } from '../time.ts'
import type { Vault } from '../vault.ts'
import type { Planning } from './CalendarDialogs.tsx'
import { clashes, lengthText, placeOf, startText, timeline, upNext } from './day.ts'
import { addDays, dayDate, dayKey, type Occurrence } from './events.ts'
import { MIN } from './free.ts'
import { LessonButton } from './LessonButton.tsx'
import { taskOf } from './taskTime.ts'
import { hiddenCalendars } from './hidden.ts'
import { occurrencesOf, useCalendar } from './useCalendar.ts'

const DATE = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' })
interface Props {
  dbName: string
  vault: Vault
  tasks: Groups
  onLesson: (o: Occurrence) => void
  onTick: (t: Task) => void
  onOpenTask: (t: Task) => void
  onPlan: (what: Planning) => void
}

/** What comes when, today or tomorrow, with the free time between. Shows nothing as long as nobody uses the calendar. */
export function DayOverview({ dbName, vault, tasks, onLesson, onTick, onOpenTask, onPlan }: Props) {
  const { tomorrowFrom } = useSettings()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const tick = () => { if (document.visibilityState === 'visible') setNow(Date.now()) }
    const timer = setInterval(tick, 20_000)
    document.addEventListener('visibilitychange', tick)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick) }
  }, [])
  const today = dayKey(new Date(now))
  const { data, error } = useCalendar(dbName, today, addDays(today, 2), 'topaz-today:')
  const [chosen, setChosen] = useState<'today' | 'tomorrow' | null>(null)
  const hidden = hiddenCalendars().join('\n')
  const days = useMemo(() => {
    const files = (data?.events ?? []).filter(f => !hidden.split('\n').includes(f.calendar))
    return [today, addDays(today, 1)].map(d => occurrencesOf(files, d, addDays(d, 1)).list)
  }, [data, today, hidden])
  if (!data?.calendars || (data.calendars.every(c => c.id === OWN_CALENDAR) && !days.some(d => d.length))) return null
  const more = days[0]!.some(o => !o.allDay && !o.cancelled && o.end.getTime() > now)
  const evening = tomorrowFrom !== 'off' && new Date(now).toTimeString().slice(0, 5) >= tomorrowFrom && !more
  const shown = chosen ?? (evening ? 'tomorrow' : 'today')
  const day = shown === 'today' ? today : addDays(today, 1)
  const list = days[shown === 'today' ? 0 : 1]!
  const whole = list.filter(o => o.allDay)
  const rows = timeline(list, now)
  const clash = clashes(list)
  const { current, next } = upNext(days[0]!, now)
  const first = upNext(days[1]!, now).next
  const color = (o: Occurrence) => ({ '--event': data.calendars!.find(c => c.id === o.file.calendar)?.color }) as CSSProperties
  const open = [...tasks.overdue, ...tasks.today, ...tasks.later, ...tasks.none]
  const canPlan = data.calendars.some(c => c.writable) && open.length > 0
  const due = shown === 'tomorrow' ? tasks.later.filter(x => x.due === day) : []
  const name = (o: Occurrence) => o.title || t`Untitled`
  const place = (o: Occurrence) => (o.location ? ', ' + placeOf(o.location) : '')

  return (
    <section className="day-overview" aria-label={shown === 'today' ? t`Today` : t`Tomorrow`}>
      <h2><CalendarDays />
        <span className="views" role="group" aria-label={t`Day`}>
          <button aria-pressed={shown === 'today'} onClick={() => setChosen('today')}>{t`Today`}</button>
          <button aria-pressed={shown === 'tomorrow'} onClick={() => setChosen('tomorrow')}>{t`Tomorrow`}</button>
        </span>
        <button className="link" onClick={() => { location.hash = '#calendar/' + day }}>{t`Calendar`}</button>
      </h2>
      {shown === 'today' ? (current || next) && (
        <p className="up-next">
          {current && <span>{t`Now:`} <strong>{name(current)}</strong> {t`until ${clock(current.end)}`}{place(current)}</span>}
          {next && <span>{t`Next:`} <strong>{name(next)}</strong> {startText(next.start, now)}{place(next)}</span>}
        </p>
      ) : <p className="up-next"><span>{DATE.format(dayDate(day))}{first && <>. {t`It begins with`} <strong>{name(first)}</strong> {t`at ${clock(first.start)}`}{place(first)}</>}</span></p>}
      {whole.length > 0 && <p className="whole-day">{whole.map(o => <button key={o.key} className={`day-item ${o.cancelled ? 'cancelled' : ''}`} style={color(o)} onClick={() => { location.hash = '#calendar/' + day }}>{name(o)}</button>)}</p>}
      {rows.length ? (
        <ol className={`timeline ${clock(new Date(2000, 0, 1, 11)).length > 5 ? 'wide' : ''}`}>
          {rows.map(r => {
            if (r.gap) {
              // After the last one, the evening is free without saying so.
              if (r.last) return shown === 'today' && now > r.gap.start - MIN && !current ? <li key="last" className="gap"><time /><span><Coffee />{t`Nothing more today`}</span></li> : null
              const { start, end } = r.gap
              const running = shown === 'today' && start <= now && now < end
              return (
                <li key={'gap ' + end} className={`gap ${running ? 'now' : ''}`}><time>{running ? t`now` : clock(new Date(start))}</time><span>{t`${lengthText(end - start)} free`}</span>
                  {canPlan && <button className="link" onClick={() => onPlan({ kind: 'task', task: null, slot: { start, end } })}>{t`Plan a task`}</button>}</li>
              )
            }
            const o = r.event
            const task = taskOf(o, open)
            const others = clash.get(o.key)
            const state = o.end.getTime() <= now ? 'past' : o.start.getTime() <= now ? 'now' : ''
            return (
              <li key={o.key} className={state}>
                <time dateTime={o.start.toISOString()}>{o.firstDay < day ? t`earlier` : clock(o.start)}</time>
                <div style={color(o)}>
                  {task && <input type="checkbox" checked={false} disabled={task.foreign} aria-label={t`Done: ${name(o)}`} onChange={() => onTick(task)} />}
                  <button className={o.cancelled ? 'cancelled' : ''} onClick={() => { if (task) onOpenTask(task); else location.hash = '#calendar/' + day }}>
                    <strong>{o.uid.startsWith('topaz-study-') && <GraduationCap />}{name(o)}</strong>
                    <span className="muted">{[t`until ${clock(o.end)}`, o.location && placeOf(o.location)].filter(Boolean).join(' · ')}</span>
                    {others && <span className="clash"><TriangleAlert />{t`At the same time: ${[...new Set(others.map(name))].join(', ')}`}</span>}
                  </button>
                  {!task && !o.uid.startsWith('topaz-study-') && <LessonButton vault={vault} event={o} onOpen={onLesson} />}
                </div>
              </li>
            )
          })}
        </ol>
      ) : !whole.length && <p className="muted">{shown === 'today' ? t`No events today.` : t`No events tomorrow.`}</p>}
      {canPlan && !rows.length && shown === 'today' && <button className="learn-link" onClick={() => onPlan({ kind: 'task', task: null })}><CalendarClock />{t`Find time for a task`}</button>}
      {due.length > 0 && <><h3>{t`Tasks for tomorrow`}</h3><ul className="tasks">{due.slice(0, 6).map(x => <TaskRow key={`${x.path}/${x.line}`} task={x} onTick={onTick} onOpen={onOpenTask} showDate={false} />)}</ul></>}
      {(error || data.failed.length > 0) && <p className="error">{error ? t`Events may be out of date: ${error}` : t`Could not be loaded: ${data.failed.join(', ')}`}</p>}
    </section>
  )
}
