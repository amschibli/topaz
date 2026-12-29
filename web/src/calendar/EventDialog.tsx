import { locale, t } from '../i18n.ts'
import { clock } from '../time.ts'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError, type CalendarInfo } from '../api.ts'
import { settings } from '../settings/store.ts'
import { readQuick } from './quick.ts'
import { eventsChanged, outbox } from './outbox.ts'
import { createEvent, formOf, isFirst, removeEvent, splitEvent, updateEvent, type EventForm, type Occurrence, type Repeat, type Scope } from './events.ts'
import { problemOf } from '../problem.ts'

interface Props {
  calendars: CalendarInfo[]
  /** Null for a new event. */
  occurrence: Occurrence | null
  /** Day for a new event. */
  day: string
  /** What is known already of a new event, or the times that one was dragged to. */
  fill?: Partial<EventForm>
  onClose: () => void
  onSaved: (message: string) => Promise<void>
}
const REPEATS: [Repeat, string][] = [['none', t`Never`], ['DAILY', t`Every day`], ['WEEKLY', t`Every week`], ['MONTHLY', t`Every month`], ['YEARLY', t`Every year`]]
/** The calendar that got the last new event. */
export const LAST = 'topaz-last-calendar'

function newForm(day: string): EventForm {
  const hour = Math.min(22, new Date().getHours() + 1)
  const start = `${day}T${String(hour).padStart(2, '0')}:00`
  const end = new Date(Date.parse(start + 'Z') + Number(settings.get().eventLength) * 60_000).toISOString().slice(0, 16)
  return { title: '', location: '', description: '', allDay: false, start, end, repeat: 'none', until: '' }
}
/** Moves the end along with the start, so the event keeps its length. */
function withStart(f: EventForm, start: string): EventForm {
  const [a, b, c] = [f.start, f.end, start].map(s => Date.parse(f.allDay ? s + 'T00:00Z' : s + 'Z')) as [number, number, number]
  if (![a, b, c].every(Number.isFinite)) return { ...f, start }
  return { ...f, start, end: new Date(c + Math.max(0, b - a)).toISOString().slice(0, f.allDay ? 10 : 16) }
}

const DAY = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' })
/** The day and time in words, to see at once whether the line was understood. */
function spoken(f: EventForm): string {
  const [a, b] = [new Date(f.allDay ? f.start + 'T12:00' : f.start), new Date(f.allDay ? f.end + 'T12:00' : f.end)]
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return ''
  return [`${DAY.format(a)}, ${f.allDay ? t`all day` : `${clock(a)} – ${clock(b)}`}`, f.repeat !== 'none' && REPEATS.find(([r]) => r === f.repeat)?.[1], f.location].filter(Boolean).join(' · ')
}

export function EventDialog({ calendars, occurrence: o, day, fill, onClose, onSaved }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const writable = calendars.filter(c => c.writable)
  const [before] = useState(() => (o ? formOf(o) : newForm(day)))
  const [f, setForm] = useState<EventForm>(() => ({ ...before, ...fill }))
  const [line, setLine] = useState('')
  const [calendar, setCalendar] = useState(() => o?.file.calendar ?? writable.find(c => c.id === localStorage.getItem(LAST))?.id ?? writable[0]?.id ?? '')
  const [scope, setScope] = useState<Scope>('one')
  const [first] = useState(() => !o?.repeats || isFirst(o))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const locked = !calendars.find(c => c.id === calendar)?.writable
  const series = !!o?.repeats
  const change = (c: Partial<EventForm>) => setForm(old => ({ ...old, ...c }))
  const readLine = (text: string) => {
    setLine(text)
    // Counted from the empty form, so that what was deleted from the line goes away again.
    setForm(old => ({ ...before, ...fill, description: old.description, ...readQuick(text, new Date(), Number(settings.get().eventLength), navigator.language === 'en-US') }))
  }
  useEffect(() => { ref.current!.showModal() }, [])

  async function run(fn: () => Promise<string>) {
    setBusy(true)
    setError('')
    try {
      const message = await fn()
      eventsChanged()
      await onSaved(message)
      onClose()
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        await onSaved(t`This event was changed elsewhere in the meantime, so your change was not saved. Here is the current version.`)
        return onClose()
      }
      setError(problemOf(e))
      setBusy(false)
    }
  }
  const save = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      const uid = crypto.getRandomValues(new Uint8Array(16)).reduce((s, b) => s + b.toString(16).padStart(2, '0'), '')
      if (o) {
        if (series && scope === 'following') {
          const { old, next } = splitEvent(o, before, f, uid)
          await outbox.split(o.file, old, { id: uid + '.ics', ics: next })
        } else await outbox.change(o.file, updateEvent(o, before, f, scope === 'one' && series ? 'one' : 'all'))
        return ''
      }
      await outbox.add(calendar, uid + '.ics', createEvent(f, uid))
      localStorage.setItem(LAST, calendar)
      return ''
    })
  }
  const remove = () => {
    const all = !series || scope === 'all'
    if (!confirm(all && series ? t`Delete all repetitions of “${o!.title}”?` : series && scope === 'following' ? t`Delete “${o!.title}” from this day on?` : t`Delete “${o!.title}”?`)) return
    void run(async () => {
      const ics = removeEvent(o!, all ? 'all' : scope)
      if (ics === null) await outbox.remove(o!.file)
      else await outbox.change(o!.file, ics)
      return ''
    })
  }
  const type = f.allDay ? 'date' : 'datetime-local'
  return (
    <dialog ref={ref} className="event-dialog" onClose={onClose}>
      <form onSubmit={save}>
        <h2>{o ? (locked ? t`Event` : t`Change event`) : t`New event`}</h2>
        <fieldset disabled={locked || busy}>
          {!o && !fill?.title && (
            <label className="quick-event">{t`In one line`}<input value={line} autoFocus autoComplete="off" enterKeyHint="next" placeholder={t`Maths exam Friday 10:00 room 204`} onChange={e => readLine(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.form!.querySelector<HTMLElement>('button.primary')?.focus() } }} />
              <small className="muted" role="status">{line.trim() ? spoken(f) : t`Topaz fills in the fields below.`}</small></label>
          )}
          <label>{t`Title`}<input value={f.title} autoFocus={!o && !!fill?.title} autoComplete="off" onChange={e => change({ title: e.target.value })} /></label>
          <label className="check"><input type="checkbox" checked={f.allDay} onChange={e => {
            const allDay = e.target.checked
            const [a, b] = [f.start.slice(0, 10), f.end.slice(0, 10)]
            change(allDay ? { allDay, start: a, end: b } : { allDay, start: a + (before.start.slice(10) || 'T09:00'), end: b + (before.end.slice(10) || 'T10:00') })
          }} />{t`All day`}</label>
          <div className="pair">
            <label>{t`Starts`}<input type={type} required value={f.start} onChange={e => setForm(withStart(f, e.target.value))} /></label>
            <label>{t`Ends`}<input type={type} required value={f.end} min={f.start} onChange={e => change({ end: e.target.value })} /></label>
          </div>
          {series && !locked && (
            <div className="scopes" role="radiogroup" aria-label={t`What to change`}>
              <label className="check"><input type="radio" name="scope" checked={scope === 'one'} onChange={() => { setScope('one'); change({ repeat: before.repeat, until: before.until }) }} />{t`Only this event`}</label>
              {!first && <label className="check"><input type="radio" name="scope" checked={scope === 'following'} onChange={() => setScope('following')} />{t`This and all following`}</label>}
              <label className="check"><input type="radio" name="scope" checked={scope === 'all'} onChange={() => setScope('all')} />{t`All repetitions`}</label>
            </div>
          )}
          {(!series || scope !== 'one' || locked) && (
            <div className="pair">
              <label>{t`Repeats`}<select value={f.repeat} onChange={e => change({ repeat: e.target.value as Repeat, ...(e.target.value === 'none' && { until: '' }) })}>
                {REPEATS.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
                {before.repeat === 'custom' && <option value="custom">{(before as ReturnType<typeof formOf>).repeatText}</option>}
              </select></label>
              {f.repeat !== 'none' && f.repeat !== 'custom' && <label>{t`Until`}<input type="date" value={f.until} onChange={e => change({ until: e.target.value })} /></label>}
            </div>
          )}
          {(o ? calendars : writable).length > 1 && <label>{t`Calendar`}<select value={calendar} disabled={!!o} onChange={e => setCalendar(e.target.value)}>
            {(o ? calendars : writable).map(c => <option key={c.id} value={c.id}>{c.account ? `${c.name} (${c.account})` : c.name}</option>)}
          </select></label>}
          <label>{t`Place`}<input value={f.location} autoComplete="off" onChange={e => change({ location: e.target.value })} /></label>
          <label>{t`Notes`}<textarea rows={3} value={f.description} onChange={e => change({ description: e.target.value })} /></label>
        </fieldset>
        {locked && <p className="muted">{t`You can only read this calendar.`}</p>}
        {o?.guests && !locked && <p className="muted">{t`This event has guests. The server may send them an email about changes.`}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          {o && !locked && <button type="button" className="delete" disabled={busy} onClick={remove}>{t`Delete`}</button>}
          <button type="button" onClick={onClose}>{locked ? t`Close` : t`Cancel`}</button>
          {!locked && <button className="primary" disabled={busy}>{busy ? t`Saving…` : t`Save`}</button>}
        </div>
      </form>
    </dialog>
  )
}
