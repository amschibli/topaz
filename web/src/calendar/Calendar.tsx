import { locale, t, tasksText } from '../i18n.ts'
import { CalendarClock, CalendarX, ChevronLeft, ChevronRight, CloudUpload, GripVertical, Plus } from 'lucide-react'
import { useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent } from 'react'
import { OWN_CALENDAR } from '../api.ts'
import { phoneApp } from '../desktop.ts'
import { useSettings } from '../settings/store.ts'
import { expiryName, type Expiry } from '../expiry.ts'
import { hashOf } from '../links.ts'
import type { Groups, Task } from '../tasks/tasks.ts'
import { TaskRow } from '../tasks/Tasks.tsx'
import { plain } from '../tasks/plain.ts'
import { isPhone, onPhone } from '../screen.ts'
import { dailyPath } from '../templates.ts'
import { clock, firstWeekday, weekNumber } from '../time.ts'
import type { Vault } from '../vault.ts'
import type { VaultSettings } from '../vaultSettings.ts'
import type { Notice } from '../workspace/desk.ts'
import type { Planning } from './CalendarDialogs.tsx'
import { isSimple, moveEvent } from './changes.ts'
import { clashes } from './day.ts'
import { EventDialog } from './EventDialog.tsx'
import { LessonButton } from './LessonButton.tsx'
import { OutboxLine } from './OutboxNotice.tsx'
import { outbox } from './outbox.ts'
import { addDays, dayDate, dayKey, timeKey, type EventForm, type Occurrence } from './events.ts'
import { calendarFor, planNow, problemText, taskLength, whenText } from './PlanTask.tsx'
import { planned } from './taskTime.ts'
import { hiddenCalendars, hideCalendars } from './hidden.ts'
import { occurrencesOf, useCalendar } from './useCalendar.ts'
import { useDrag } from './useDrag.ts'
import { atMinute, WeekView } from './WeekView.tsx'

interface Props {
  vault: Vault
  expiries: Expiry[]
  dbName: string
  settings: VaultSettings | null
  tasks: Groups
  onDaily: (day: Date) => void
  onTick: (t: Task) => void
  onOpenTask: (t: Task) => void
  onLesson: (o: Occurrence) => void
  onPlan: (what: Planning) => void
  onNotice: (n: Notice) => void
}
type Shown = 'month' | 'week' | 'day'
const SHOWN = 'topaz-calendar-view'
const isShown = (v: unknown): v is Shown => v === 'month' || v === 'week' || v === 'day'
const daysBetween = (a: string, b: string) => Math.round((dayDate(b).getTime() - dayDate(a).getTime()) / 86_400_000)
const names = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, o)
const LONG = names({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const MONTH = names({ month: 'long', year: 'numeric' })
const SHORT = names({ day: 'numeric', month: 'short' })
const WEEKDAY = names({ weekday: 'short' })

function dayFromHash(): string | null {
  const day = /^#calendar\/(\d{4}-\d\d-\d\d)$/.exec(location.hash)?.[1]
  return day && dayKey(dayDate(day)) === day ? day : null
}

export function Calendar({ expiries, vault, dbName, settings, tasks: groups, onDaily, onTick, onOpenTask, onLesson, onPlan, onNotice }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const phone = useSyncExternalStore(onPhone, isPhone)
  const today = dayKey(new Date())
  const { weekNumbers, calendarTasks, weekStart, eventLength } = useSettings()
  const [day, setDay] = useState(() => dayFromHash() ?? today)
  const [shown, setShown] = useState<Shown>(() => { const v = localStorage.getItem(SHOWN); return isShown(v) ? v : 'month' })
  const [open, setOpen] = useState<{ occurrence: Occurrence | null; day: string; fill?: Partial<EventForm> } | null>(null)
  const [message, setMessage] = useState('')
  const [hidden, setHidden] = useState(hiddenCalendars)
  const { ghost, begin, wasDragged } = useDrag(root)
  /** Where something was dropped, until the server has it. */
  const [dropped, setDropped] = useState<typeof ghost>(null)

  const month = day.slice(0, 7)
  const { days, from, to } = useMemo(() => {
    const first = dayDate(month + '-01')
    const from = addDays(month + '-01', -((first.getDay() + 7 - firstWeekday()) % 7))
    const days: string[] = []
    for (let d = from; d.slice(0, 7) <= month || days.length % 7; d = addDays(d, 1)) days.push(d)
    // The three days on a phone may begin before the month and end after it.
    return { days, from: phone ? addDays(from, -2) : from, to: addDays(days.at(-1)!, phone ? 4 : 1) }
  }, [month, weekStart, phone])
  // A phone has room for three days. They are counted from today, so that they stay the same when one of them is chosen.
  const column = useMemo(() => {
    const size = phone ? 3 : 7
    const first = shown === 'day' ? day : phone ? addDays(today, Math.floor(daysBetween(today, day) / 3) * 3) : addDays(from, Math.floor(daysBetween(from, day) / 7) * 7)
    return Array.from({ length: shown === 'day' ? 1 : size }, (_, i) => addDays(first, i))
  }, [shown, phone, day, today, from])
  const { data: loaded, offline, error, reload } = useCalendar(dbName, from, to)
  // Without a connection, one can still add something on days that were never loaded.
  const data = loaded ?? offline

  const { byDay, clash, events: all, unreadable } = useMemo(() => {
    const byDay = new Map<string, Occurrence[]>()
    const { list, unreadable } = occurrencesOf((data?.events ?? []).filter(f => !hidden.includes(f.calendar)), from, to)
    for (const o of list) for (let d = o.firstDay < from ? from : o.firstDay; d <= o.lastDay && d < to; d = addDays(d, 1)) byDay.set(d, [...byDay.get(d) ?? [], o])
    return { byDay, clash: clashes(list), events: list, unreadable }
  }, [data, hidden, from, to])
  const tasks = useMemo(() => {
    const map = new Map<string, Task[]>()
    for (const t of calendarTasks ? [...groups.overdue, ...groups.today, ...groups.later] : []) map.set(t.due!, [...map.get(t.due!) ?? [], t])
    return map
  }, [groups, calendarTasks])
  const ending = useMemo(() => { const m = new Map<string, Expiry[]>(); for (const e of expiries) m.set(e.day, [...m.get(e.day) ?? [], e]); return m }, [expiries])
  const daily = useMemo(() => {
    const paths = new Set([...vault.notes.keys()].map(p => p.toLowerCase()))
    return new Set(settings ? days.filter(d => paths.has(dailyPath(settings.daily, dayDate(d)).toLowerCase())) : [])
  }, [vault, vault.listVersion, settings, days])

  const color = (id: string) => ({ '--event': data?.calendars?.find(c => c.id === id)?.color ?? 'var(--accent)' }) as CSSProperties
  const select = (d: string) => {
    setDay(d)
    // Keeps the day for the Back button, without a step in the history for each day.
    history.replaceState(null, '', '#calendar/' + d)
  }
  const show = (v: Shown) => { setShown(v); localStorage.setItem(SHOWN, v) }
  const go = (n: number) => (shown === 'month' ? toMonth(n) : select(addDays(day, n * column.length)))
  const toMonth = (n: number) => {
    const d = dayDate(month + '-01')
    d.setMonth(d.getMonth() + n)
    const key = dayKey(d)
    select(today.startsWith(key.slice(0, 7)) ? today : key)
  }
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key]
    if (!step || !(e.target as HTMLElement).classList.contains('date')) return
    e.preventDefault()
    const next = addDays(day, step)
    select(next)
    const grid = e.currentTarget
    requestAnimationFrame(() => grid.querySelector<HTMLElement>(`[data-day="${next}"]`)?.focus())
  }
  const time = (o: Occurrence, d: string) => {
    if (o.allDay || (o.firstDay < d && o.lastDay > d)) return t`All day`
    if (o.firstDay === o.lastDay) return `${clock(o.start)} – ${clock(o.end)}`
    return o.firstDay === d ? t`From ${clock(o.start)}` : t`Until ${clock(o.end)}`
  }
  const events = byDay.get(day) ?? []
  const calendars = data?.calendars ?? []
  const canAdd = calendars.some(c => c.writable)
  /** Nobody has used the calendar yet. */
  const unused = !!loaded?.calendars?.every(c => c.id === OWN_CALENDAR) && !loaded.events.length
  const canChange = (o: Occurrence) => !o.cancelled && !!calendars.find(c => c.id === o.file.calendar)?.writable
  const change = async (to: typeof ghost, run: () => Promise<Notice>) => {
    setDropped(to)
    try { const notice = await run(); await reload(); onNotice(notice) } catch (e) { onNotice({ text: problemText(e) }); await reload() }
    setDropped(null)
  }
  const move = (o: Occurrence, start: Date, end: Date) => {
    if (!isSimple(o)) return setOpen({ occurrence: o, day: dayKey(start), fill: { start: timeKey(start), end: timeKey(end) } })
    const minute = (d: Date) => d.getHours() * 60 + d.getMinutes()
    void change({ key: o.key, title: o.title || t`Untitled`, day: dayKey(start), start: minute(start), end: minute(start) + Math.round((end.getTime() - start.getTime()) / 60_000) }, async () => {
      const undo = await moveEvent(o, start, end)
      return { text: t`“${o.title || t`Untitled`}” is now on ${whenText(start)}.` + outbox.later, action: { label: t`Undo`, run: () => { undo().catch(e => onNotice({ text: problemText(e) })) } } }
    })
  }
  const plan = (task: Task, start: Date, end: Date, to: typeof ghost) => void change(to, () => new Promise((done, no) => { planNow(task, start, end, calendarFor(calendars)!.id, done).catch(no) }))
  // What is due first, and then what has no date but matters.
  const open14 = useMemo(() => [...groups.overdue, ...groups.today, ...groups.later.filter(x => x.due! <= addDays(today, 14)), ...[...groups.none].sort((a, b) => a.priority - b.priority)], [groups, today])
  const times = useMemo(() => planned(open14, all), [open14, all])
  const waiting = open14.filter(x => !times.has(x))

  return (
    <div className="calendar-box">
    <div className={`calendar ${shown === 'month' ? '' : 'by-hours'}`} ref={root}>
      <div className="month">
        <div className="month-bar">
          <h2 aria-live="polite">{shown === 'month' ? MONTH.format(dayDate(month + '-01')) : shown === 'day' ? (phone ? SHORT : LONG).format(dayDate(day)) : `${SHORT.format(dayDate(column[0]!))} – ${SHORT.format(dayDate(column.at(-1)!))}`}{weekNumbers && shown === 'week' && !phone && <small className="muted">{t`Week ${weekNumber(dayDate(column[3]!))}`}</small>}</h2>
          <div className="views" role="group" aria-label={t`View`}>
            {([['month', t`Month`], ['week', phone ? t`3 days` : t`Week`], ['day', t`Day`]] as const).map(([v, name]) => <button key={v} aria-pressed={shown === v} onClick={() => show(v)}>{name}</button>)}
          </div>
          <button onClick={() => select(today)}>{t`Today`}</button>
          <button className="icon" aria-label={shown === 'month' ? t`Previous month` : t`Earlier`} onClick={() => go(-1)}><ChevronLeft /></button>
          <button className="icon" aria-label={shown === 'month' ? t`Next month` : t`Later`} onClick={() => go(1)}><ChevronRight /></button>
        </div>
        {shown !== 'month' && <WeekView key={shown} days={column} today={today} day={day} byDay={byDay} tasks={d => tasks.get(d)?.length ?? 0} color={color} canChange={canChange} canAdd={canAdd} ghost={ghost ?? dropped} begin={begin} wasDragged={wasDragged}
          onDay={select} onOpen={(o, d) => { setMessage(''); setOpen({ occurrence: o, day: d }) }} onMove={move}
          onNew={start => setOpen({ occurrence: null, day: dayKey(start), fill: { start: timeKey(start), end: timeKey(new Date(start.getTime() + Number(eventLength) * 60_000)) } })} />}
        {shown === 'month' && <>
        <div className="weekdays" aria-hidden="true">{days.slice(0, 7).map(d => <span key={d}>{WEEKDAY.format(dayDate(d))}</span>)}</div>
        <div className="days" onKeyDown={onKey}>
          {days.map((d, i) => {
            const list = byDay.get(d) ?? []
            const due = tasks.get(d)?.length ?? 0
            const count = [list.length && (list.length === 1 ? t`1 event` : t`${list.length} events`), due && tasksText(due), ending.has(d) && t`Runs out: ${ending.get(d)!.map(expiryName).join(', ')}`, daily.has(d) && t`Daily note`].filter(Boolean)
            return (
              <div key={d} className={`day ${d.startsWith(month) ? '' : 'other'} ${d === today ? 'today' : ''} ${d === day ? 'selected' : ''}`} onClick={() => select(d)}
                onDoubleClick={() => { if (canAdd) setOpen({ occurrence: null, day: d }) }}>
                <button className="date" data-day={d} tabIndex={d === day ? 0 : -1} aria-pressed={d === day} aria-label={[LONG.format(dayDate(d)), ...count].join(', ')}>{Number(d.slice(8))}</button>
                {weekNumbers && i % 7 === 0 && <span className="week-number" title={t`Week`}>{weekNumber(dayDate(days[i + 3]!))}</span>}
                {daily.has(d) && <span className="note-dot" title={t`Daily note`} />}
                <div className="day-items" aria-hidden="true">
                  {list.slice(0, list.length + (due ? 1 : 0) > 3 ? 2 : 3).map(o => (
                    <span key={o.key} className={`day-item ${o.cancelled ? 'cancelled' : ''}`} style={color(o.file.calendar)}>{!o.allDay && o.firstDay === d && <small>{clock(o.start)}</small>}{o.title || t`Untitled`}</span>
                  ))}
                  {list.length + (due ? 1 : 0) > 3 && list.length > 2 && <span className="more">+{list.length - 2}</span>}
                  {due > 0 && <span className="day-item due">{tasksText(due)}</span>}
                  {ending.has(d) && <span className="day-item over">{ending.get(d)!.length === 1 ? expiryName(ending.get(d)![0]!) : t`${ending.get(d)!.length} run out`}</span>}
                </div>
              </div>
            )
          })}
        </div>
        </>}
      </div>
      <section className="agenda" aria-label={t`Selected day`}>
        <h2>{LONG.format(dayDate(day))}</h2>
        <div className="deck-actions">
          <button onClick={() => onDaily(dayDate(day))}>{daily.has(day) ? t`Open daily note` : t`Create daily note`}</button>
          {canAdd && <button className="primary" onClick={() => setOpen({ occurrence: null, day })}><Plus />{t`New event`}</button>}
          {calendars.length > 0 && <button onClick={() => onPlan({ kind: 'free' })}>{t`When am I free?`}</button>}
        </div>
        {message && <p role="status">{message}</p>}
        <ul className="events">
          {events.map(o => (
            <li key={o.key}>
              <button style={color(o.file.calendar)} className={o.cancelled ? 'cancelled' : ''} onClick={() => { setMessage(''); setOpen({ occurrence: o, day }) }}>
                <span className="muted">{time(o, day)}</span>
                <strong>{o.title || t`Untitled`}</strong>
                {o.location && <span>{o.location}</span>}
                {o.file.waiting && <span className="unsent muted"><CloudUpload />{t`Not in the calendar yet`}</span>}
                {clash.has(o.key) && <span className="clash">{t`At the same time: ${[...new Set(clash.get(o.key)!.map(x => x.title || t`Untitled`))].join(', ')}`}</span>}
              </button>
              <LessonButton vault={vault} event={o} onOpen={onLesson} />
            </li>
          ))}
        </ul>
        {ending.has(day) && <ul className="note-links">{ending.get(day)!.map(e => <li key={e.path + e.label}><button onClick={() => { location.hash = hashOf(e.path) }}><CalendarX /><span>{t`${expiryName(e)} runs out`}</span></button></li>)}</ul>}
        {loaded?.calendars && !events.length && <p className="muted">{!unused ? t`No events.` : phoneApp ? t`“New event” writes something into your calendar.` : t`“New event” writes something into your calendar. You add calendars of a school or a cloud in the settings, under “Calendar and tasks”.`}</p>}
        {tasks.has(day) && <ul className="tasks">{tasks.get(day)!.map(t => <TaskRow key={`${t.path}/${t.line}`} task={t} onTick={onTick} onOpen={onOpenTask} showDate={false} />)}</ul>}
        {canAdd && waiting.length > 0 && (
          <section className="to-plan"><h3>{t`Time for tasks`}</h3>
            {shown !== 'month' && !phone && <p className="muted">{t`Drag a task to a free time, or click it for suggestions.`}</p>}
            <ul>{waiting.slice(0, 8).map(x => (
              <li key={`${x.path}/${x.line}`}><button onClick={() => { if (!wasDragged()) onPlan({ kind: 'task', task: x }) }} onPointerDown={e => {
                if (shown === 'month') return
                const length = taskLength()
                begin(e, { key: null, title: plain(x.text), length, grab: length / 2, drop: g => plan(x, atMinute(g.day, g.start), atMinute(g.day, g.end), g) })
              }}>{shown === 'month' || phone ? <CalendarClock /> : <GripVertical />}<span>{plain(x.text)}</span>{x.due && <small className={x.due < today ? 'error' : 'muted'}>{SHORT.format(dayDate(x.due))}</small>}</button></li>
            ))}</ul>
            {waiting.length > 8 && <button className="link" onClick={() => { location.hash = '#tasks' }}>{t`${waiting.length - 8} more`}</button>}
          </section>
        )}
        {!data && !error && <p className="muted" role="status">{t`Loading events…`}</p>}
        <OutboxLine />
        {error && <p className="error" role="alert">{data?.events.length ? t`Events may be out of date: ${error}` : t`Events could not be loaded: ${error}`}</p>}
        {!!data?.failed.length && <p className="error">{t`Could not be loaded: ${data.failed.join(', ')}`}</p>}
        {unreadable > 0 && <p className="error">{unreadable === 1 ? t`1 event has a form that cannot be shown.` : t`${unreadable} events have a form that cannot be shown.`}</p>}
        {(calendars.length > 1 || hidden.some(h => calendars.some(c => c.id === h))) && (
          <fieldset className="calendars"><legend>{t`Calendars`}</legend>
            {calendars.map(c => (
              <label key={c.id} className="check" style={color(c.id)}>
                <input type="checkbox" checked={!hidden.includes(c.id)} onChange={e => {
                  const next = e.target.checked ? hidden.filter(h => h !== c.id) : [...hidden, c.id]
                  setHidden(next)
                  hideCalendars(next)
                }} />{c.name}{c.account && <span className="muted"> {c.account}</span>}{!c.writable && <span className="muted"> {t`(read only)`}</span>}
              </label>
            ))}
          </fieldset>
        )}
      </section>
      {open && <EventDialog calendars={calendars} {...open} onClose={() => setOpen(null)} onSaved={async m => { await reload(); setMessage(m) }} />}
    </div>
    </div>
  )
}
