import { useEffect, useState } from 'react'
import { api, type CalendarInfo } from '../api.ts'
import { t } from '../i18n.ts'
import { settings, useSettings } from './store.ts'

const BEFORE: [number, string][] = [[0, t`when it begins`], [5, t`5 minutes before`], [10, t`10 minutes before`], [15, t`15 minutes before`], [30, t`30 minutes before`], [60, t`1 hour before`], [120, t`2 hours before`], [1440, t`1 day before`]]
/** What can be chosen for each calendar: the reminder before its events, and what kind of notes they get. */
export function CalendarChoices() {
  const { eventReminders, noteKinds } = useSettings()
  const [calendars, setCalendars] = useState<CalendarInfo[] | null>(null)
  const [error, setError] = useState('')
  const [devices, setDevices] = useState<number | null>(null)
  useEffect(() => {
    const load = () => {
      const now = new Date()
      api.calendar(now, new Date(now.getTime() + 86_400_000)).then(d => { setCalendars(d.calendars ?? []); setError('') }, e => setError(e instanceof Error ? e.message : t`Something went wrong`))
    }
    load()
    api.reminders().then(r => setDevices(r.devices), () => { /* only for a hint */ })
    window.addEventListener('topaz-calendars', load)
    return () => window.removeEventListener('topaz-calendars', load)
  }, [])
  const set = <K extends 'eventReminders' | 'noteKinds'>(key: K, id: string, value: string) => {
    const next: Record<string, unknown> = { ...settings.get()[key] }
    if (value) next[id] = key === 'eventReminders' ? Number(value) : value
    else delete next[id]
    settings.set(key, next as never)
  }
  if (calendars && !calendars.length) return null
  return (
    <section className="beyond-simple">
      <h3>{t`For each calendar`}</h3>
      <p className="muted">{t`Get a reminder before every event, also of lessons that repeat. A tap on it opens the note for the event.`}</p>
      {devices === 0 && Object.keys(eventReminders).length > 0 && <p className="error">{t`Reminders are not switched on for any device yet. You can do that in the settings under Reminders.`}</p>}
      {error ? <p className="error">{t`Events could not be loaded: ${error}`}</p> : !calendars ? <p className="muted" role="status">{t`Loading…`}</p> : (
        <ul className="calendar-choices">{calendars.map(c => (
          <li key={c.id}>
            <strong>{c.name}{c.account && <small className="muted"> {c.account}</small>}</strong>
            <label>{t`Reminder`}<select value={eventReminders[c.id] ?? ''} aria-label={t`Reminder for ${c.name}`} onChange={e => set('eventReminders', c.id, e.target.value)}><option value="">{t`None`}</option>{BEFORE.map(([n, name]) => <option key={n} value={n}>{name}</option>)}</select></label>
            <label>{t`Notes`}<select value={noteKinds[c.id] ?? ''} aria-label={t`Notes for ${c.name}`} onChange={e => set('noteKinds', c.id, e.target.value)}><option value="">{t`by the guests`}</option><option value="lesson">{t`as lessons`}</option><option value="meeting">{t`as meetings`}</option></select></label>
          </li>
        ))}</ul>
      )}
    </section>
  )
}
