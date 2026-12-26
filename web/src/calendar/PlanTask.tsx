import { useEffect, useRef, useState } from 'react'
import { ApiError, type CalendarInfo } from '../api.ts'
import { locale, t } from '../i18n.ts'
import { nameOf } from '../links.ts'
import { useSettings } from '../settings/store.ts'
import { plain } from '../tasks/plain.ts'
import type { Task } from '../tasks/tasks.ts'
import { clock } from '../time.ts'
import type { Notice } from '../workspace/desk.ts'
import { isBusy, spanOf } from './day.ts'
import { LAST } from './EventDialog.tsx'
import { addDays, dayKey, type EventForm, timeKey } from './events.ts'
import { freeDays, gapsIn, MIN, roundUp, type Span } from './free.ts'
import { outbox } from './outbox.ts'
import { planTask } from './taskTime.ts'
import { occurrencesOf, useCalendar } from './useCalendar.ts'

const DATE = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' })
const LENGTH = 'samidian-task-length'
const LENGTHS = [15, 30, 45, 60, 90, 120, 180]
/** How long tasks usually take, as chosen the last time. */
export const taskLength = () => { const n = Number(localStorage.getItem(LENGTH)); return LENGTHS.includes(n) ? n : 30 }
export const calendarFor = (calendars: CalendarInfo[]) => { const w = calendars.filter(c => c.writable); return w.find(c => c.id === localStorage.getItem(LAST)) ?? w[0] ?? null }
export const whenText = (start: Date) => t`${DATE.format(Date.parse(dayKey(start)))}, ${clock(start)}`
export const problemText = (e: unknown) => (e instanceof ApiError && e.status === 409 ? t`This event was changed elsewhere in the meantime. Try again.` : e instanceof Error ? e.message : t`Something went wrong`)
/** Plans it and says so, with a way back. */
export async function planNow(task: Task, start: Date, end: Date, calendar: string, onNotice: (n: Notice) => void) {
  const undo = await planTask(task, start, end, calendar)
  onNotice({ text: t`“${plain(task.text)}” has time now: ${whenText(start)}.` + outbox.later, action: { label: t`Undo`, run: () => { undo().catch(e => onNotice({ text: problemText(e) })) } } })
}

interface Props {
  dbName: string
  /** Null to choose one of the tasks. */
  task: Task | null
  tasks: Task[]
  /** Only this free time. */
  slot?: Span
  onOther: (fill: Partial<EventForm>) => void
  onNotice: (n: Notice) => void
  onClose: () => void
}

/** Finds free time for a task. One click on a time puts it into the calendar. */
export function PlanTask({ dbName, task: given, tasks, slot, onOther, onNotice, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const hours = useSettings()
  const today = dayKey(new Date())
  const [picked, setPicked] = useState(0)
  const task = given ?? tasks[picked] ?? null
  const room = slot ? (slot.end - slot.start) / MIN : Infinity
  const [length, setLength] = useState(() => Math.min(taskLength(), LENGTHS.filter(n => n <= room).at(-1) ?? 15))
  // Until it is due, but not further than two weeks.
  const until = task?.due && task.due >= today ? (task.due < addDays(today, 13) ? task.due : addDays(today, 13)) : addDays(today, 6)
  const { data, error } = useCalendar(dbName, today, addDays(today, 14), 'samidian-next:')
  const calendars = (data?.calendars ?? []).filter(c => c.writable)
  const [chosen, setChosen] = useState('')
  const calendar = calendars.find(c => c.id === chosen) ?? calendarFor(calendars)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  useEffect(() => { ref.current!.showModal() }, [])

  const taken = occurrencesOf(data?.events ?? [], today, addDays(today, 14)).list.filter(isBusy).map(spanOf)
  const starts = (spans: Span[]) => spans.flatMap(s => { const out: number[] = []; for (let at = s.start; at + length * MIN <= s.end; at += Math.max(length, slot ? 15 : 60) * MIN) out.push(at); return out })
  /** Some of them, from all over the day. */
  const some = (all: number[], most = 6) => (all.length <= most ? all : Array.from({ length: most }, (_, i) => all[Math.round(i * (all.length - 1) / (most - 1))]!))
  const list = (last: string) => { const days: string[] = []; for (let d = today; d <= last; d = addDays(d, 1)) days.push(d); return freeDays(days, taken, hours, length, Date.now()).map(d => ({ day: d.day, starts: some(starts(d.spans)) })) }
  const inTime = slot ? [{ day: dayKey(new Date(slot.start)), starts: starts(gapsIn(roundUp(Math.max(slot.start, Date.now())), slot.end, taken, length)).slice(0, 8) }].filter(d => d.starts.length) : list(until)
  const late = !slot && !inTime.length && until < addDays(today, 6)
  const days = late ? list(addDays(today, 13)) : inTime

  async function plan(start: number) {
    setBusy(true)
    setProblem('')
    try {
      await planNow(task!, new Date(start), new Date(start + length * MIN), calendar!.id, onNotice)
      localStorage.setItem(LENGTH, String(length))
      localStorage.setItem(LAST, calendar!.id)
      onClose()
    } catch (e) { setProblem(problemText(e)); setBusy(false) }
  }
  return (
    <dialog ref={ref} className="plan-task" onClose={onClose}>
      <form onSubmit={e => e.preventDefault()}>
        <h2>{t`Time for a task`}</h2>
        {!task ? <p className="muted">{t`There are no open tasks.`}</p> : given ? <p><strong>{plain(task.text)}</strong><br /><small className="muted">{[task.due && t`due ${DATE.format(Date.parse(task.due))}`, nameOf(task.path)].filter(Boolean).join(' · ')}</small></p>
          : <label>{t`Task`}<select value={picked} autoFocus onChange={e => setPicked(Number(e.target.value))}>{tasks.map((x, i) => <option key={i} value={i}>{plain(x.text)}</option>)}</select></label>}
        <div className="pair">
          <label>{t`How long`}<select value={length} onChange={e => setLength(Number(e.target.value))}>{LENGTHS.filter(n => n <= Math.max(room, 15)).map(n => <option key={n} value={n}>{n < 60 ? `${n} min` : `${n / 60} h`}</option>)}</select></label>
          <label>{t`Calendar`}<select value={calendar?.id ?? ''} onChange={e => setChosen(e.target.value)}>{calendars.map(c => <option key={c.id} value={c.id}>{c.account ? `${c.name} (${c.account})` : c.name}</option>)}</select></label>
        </div>
        {!data && <p className="muted" role="status">{error || t`Loading events…`}</p>}
        {data && !calendars.length && <p className="error">{t`There is no calendar here that you can write to.`}</p>}
        {!!data?.failed.length && <p className="error">{t`Could not be loaded: ${data.failed.join(', ')}`}</p>}
        {late && days.length > 0 && <p className="error">{t`There is no free time left before it is due.`}</p>}
        {task && calendar && <ul className="slots">{days.slice(0, 7).map(d => (
          <li key={d.day}><strong>{DATE.format(Date.parse(d.day))}</strong><span>{d.starts.map(s => <button key={s} type="button" disabled={busy} aria-label={`${DATE.format(Date.parse(d.day))}, ${clock(new Date(s))}`} onClick={() => void plan(s)}>{clock(new Date(s))}</button>)}</span></li>
        ))}</ul>}
        {task && calendar && !days.length && <p className="muted">{t`There is no free time of this length. Choose a shorter one, or change your hours in the settings of the calendar.`}</p>}
        {problem && <p className="error" role="alert">{problem}</p>}
        <div className="actions">
          <button type="button" onClick={onClose}>{t`Cancel`}</button>
          {task && calendar && <button type="button" onClick={() => {
            const start = roundUp(slot?.start ?? Date.now() + 5 * MIN)
            onOther({ title: plain(task.text), start: timeKey(new Date(start)), end: timeKey(new Date(start + length * MIN)) })
          }}>{t`Another time…`}</button>}
        </div>
      </form>
    </dialog>
  )
}
