import { CalendarClock } from 'lucide-react'
import { useMemo, useState, type CSSProperties } from 'react'
import type { DayCounts } from '../api.ts'
import { LAST } from '../calendar/EventDialog.tsx'
import { addDays, createEvent, dayDate, expand, timeKey, type Occurrence } from '../calendar/events.ts'
import { hiddenCalendars } from '../calendar/hidden.ts'
import { outbox } from '../calendar/outbox.ts'
import { useCalendar } from '../calendar/useCalendar.ts'
import type { Question } from '../cards/parse.ts'
import { cardsText, locale, t } from '../i18n.ts'
import { nameOf } from '../links.ts'
import { useSettings } from '../settings/store.ts'
import { clock } from '../time.ts'
import { DAYS, planWeek, rowsOf, secondsPerCard, todoOf, type Session, type Work } from './week.ts'
import { problemOf } from '../problem.ts'

const DATE = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
/** Events with this in their UID are from here, so a new plan can take their place. */
const MARK = 'topaz-study-'
const isOurs = (o: Occurrence) => new RegExp(`^UID:${MARK}`, 'm').test(o.file.ics)
/** Someone said that they are free at that time. */
const isFree = (o: Occurrence) => o.allDay || o.cancelled || /^TRANSP:TRANSPARENT/m.test(o.file.ics)

export const textOf = (w: Work) =>
  w.kind === 'cards' ? t`${cardsText(w.count)} to repeat` : w.kind === 'exam' ? t`${w.name}: ${cardsText(w.count)} to learn` : w.kind === 'test' ? t`${w.name}: practice exam` : t`Read “${nameOf(w.to)}”`
const titleOf = (s: Session) => (s.work.length === 1 ? textOf(s.work[0]!) : t`Learn: ${s.work.map(textOf).join(', ')}`)

interface Props {
  dbName: string
  questions: Question[]
  /** Notes to read again within the next days, with their length. */
  notes: { path: string; due: string | null; words: number }[]
  counts: DayCounts
  day: string
  onWork: (w: Work) => void
  onSettings: () => void
}

/** What to learn when, in the free time of the next seven days. */
export function WeekPlan({ dbName, questions, notes, counts, day, onWork, onSettings }: Props) {
  const prefs = useSettings()
  const { data, reload } = useCalendar(dbName, day, addDays(day, DAYS), 'topaz-week:')
  const [choosing, setChoosing] = useState(false)
  const [skipped, setSkipped] = useState<ReadonlySet<number>>(new Set())
  const writable = (data?.calendars ?? []).filter(c => c.writable)
  const [picked, setPicked] = useState('')
  const calendar = [picked, localStorage.getItem(LAST)].find(id => writable.some(c => c.id === id)) ?? writable[0]?.id ?? ''
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)

  const events = useMemo(() => {
    const hidden = hiddenCalendars()
    return (data?.events ?? []).filter(f => !hidden.includes(f.calendar) || f.ics.includes(MARK)).flatMap(f => { try { return expand(f, dayDate(day), dayDate(addDays(day, DAYS))) } catch { return [] } })
  }, [data, day])
  const minute = Math.floor(Date.now() / 300_000)
  const todo = useMemo(() => todoOf(questions, prefs.plans, notes, day, secondsPerCard(counts), prefs.examStart), [questions, prefs.plans, prefs.examStart, notes, day, counts])
  const week = useMemo(() => planWeek(todo, events.filter(o => !isFree(o) && !isOurs(o)).map(o => ({ start: o.start.getTime(), end: o.end.getTime() })), prefs, day, Date.now()), [todo, events, prefs, day, minute])
  const ours = events.filter(o => isOurs(o) && o.start.getTime() > Date.now())
  const sessions = week.days.flatMap(d => d.sessions)
  const chosen = sessions.filter(s => !skipped.has(s.start))
  if (!sessions.length && !week.left.length && !ours.length) return null

  async function run(fn: () => Promise<string>) {
    setBusy(true)
    setMessage(null)
    try { const text = await fn(); setMessage({ text: text + outbox.later }); setChoosing(false) } catch (e) {
      setMessage({ error: true, text: problemOf(e) })
    }
    await reload()
    setBusy(false)
  }
  const removeOurs = async () => { for (const o of ours) await outbox.remove(o.file) }
  const add = () => run(async () => {
    const made: { id: string; ics: string }[] = chosen.map(s => {
      const uid = MARK + Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('')
      return { id: uid + '.ics', ics: createEvent({ title: titleOf(s), location: '', description: s.work.length > 1 ? s.work.map(textOf).join('\n') : '', allDay: false, start: timeKey(new Date(s.start)), end: timeKey(new Date(s.end)), repeat: 'none', until: '' }, uid) }
    })
    // First the new ones: if that fails, the old plan is still there.
    for (const e of made) await outbox.add(calendar, e.id, e.ics)
    await removeOurs()
    localStorage.setItem(LAST, calendar)
    return made.length === 1 ? t`One study time is in the calendar now.` : t`${made.length} study times are in the calendar now.`
  })
  const remove = () => {
    if (!confirm(ours.length === 1 ? t`Remove the study time that Topaz put into the calendar?` : t`Remove the ${ours.length} study times that Topaz put into the calendar?`)) return
    void run(async () => { await removeOurs(); return t`The study times are no longer in the calendar.` })
  }
  const label = (d: string) => (d === day ? t`Today` : d === addDays(day, 1) ? t`Tomorrow` : DATE.format(Date.parse(d)))

  return (
    <section className="week-plan" aria-label={t`Your week`}>
      <h2><CalendarClock />{t`Your week`}<button className="link" onClick={onSettings}>{t`Adjust`}</button></h2>
      <ol>
        {rowsOf(week.days).map(row => [row[0]!, row.at(-1)!] as const).map(([d, last]) => (
          <li key={d.day}>
            <strong>{d === last ? label(d.day) : `${label(d.day)} – ${label(last.day)}`}</strong>
            {d.sessions.length ? <ul>{d.sessions.map(s => (
              <li key={s.start}>
                {choosing && <input type="checkbox" checked={!skipped.has(s.start)} aria-label={`${label(d.day)}, ${clock(new Date(s.start))}`} onChange={e => { const next = new Set(skipped); if (e.target.checked) next.delete(s.start); else next.add(s.start); setSkipped(next) }} />}
                <time>{clock(new Date(s.start))}–{clock(new Date(s.end))}</time>
                <span>{s.work.map((w, i) => (d.day === day && !choosing ? <button key={i} className="link" onClick={() => onWork(w)}>{textOf(w)}</button> : <span key={i}>{textOf(w)}</span>))}</span>
              </li>
            ))}</ul> : <span className="muted">{d.free ? t`Nothing to do` : t`No time for learning`}</span>}
          </li>
        ))}
      </ol>
      {week.left.length > 0 && <p className="muted">{t`There is no room for: ${week.left.map(textOf).join(', ')}.`}</p>}
      {choosing ? (
        <div className="week-add">
          <label>{t`Calendar`}<select value={calendar} onChange={e => setPicked(e.target.value)}>{writable.map(c => <option key={c.id} value={c.id} style={{ '--event': c.color } as CSSProperties}>{c.account ? `${c.name} (${c.account})` : c.name}</option>)}</select></label>
          {ours.length > 0 && <p className="muted">{ours.length === 1 ? t`They take the place of the study time that Topaz put there before.` : t`They take the place of the ${ours.length} study times that Topaz put there before.`}</p>}
          <div className="deck-actions">
            <button className="primary" disabled={busy || !chosen.length} onClick={() => void add()}>{chosen.length === 1 ? t`Add one study time` : t`Add ${chosen.length} study times`}</button>
            <button disabled={busy} onClick={() => setChoosing(false)}>{t`Cancel`}</button>
          </div>
        </div>
      ) : (
        <div className="deck-actions">
          {writable.length > 0 && sessions.length > 0 && <button disabled={busy} onClick={() => { setSkipped(new Set()); setMessage(null); setChoosing(true) }}>{t`Put into the calendar…`}</button>}
          {ours.length > 0 && <button disabled={busy} onClick={remove}>{t`Remove from the calendar`}</button>}
        </div>
      )}
      <p role="status" className={message?.error ? 'error' : 'muted'}>{message?.text}</p>
    </section>
  )
}
