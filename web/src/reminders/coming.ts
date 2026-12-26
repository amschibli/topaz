/** The events of the next days, as far as reminders need them, and what to say about them. */
import { useEffect, useRef, useState } from 'react'
import { api } from '../api.ts'
import { addDays } from '../cards/schedule.ts'
import { t } from '../i18n.ts'
import type { Settings } from '../settings/schema.ts'
import { clock } from '../time.ts'
import { AHEAD, type Reminder } from './plan.ts'
import { isQuietDay, type Quiet } from './quiet.ts'

export interface Coming { calendar: string; id: string; etag: string; title: string; place: string; start: number; end: number; allDay: boolean; firstDay: string; lastDay: string }
const KEY = 'samidian-coming:'
/** Other pages load the calendar more often. This is only for reminders. */
const OLD = 20 * 60_000

/** Null as long as nothing is known, also from the last time. */
export function useComing(dbName: string, today: string, wanted: boolean): Coming[] | null {
  const [list, setList] = useState<Coming[] | null>(null)
  const at = useRef(0)
  useEffect(() => {
    if (!wanted) return
    let gone = false
    const load = async () => {
      at.current = Date.now()
      try {
        const { occurrencesOf } = await import('../calendar/useCalendar.ts')
        const [y, m, d] = today.split('-').map(Number)
        const data = await api.calendar(new Date(y!, m! - 1, d), new Date(y!, m! - 1, d! + AHEAD + 1))
        const { placeOf } = await import('../calendar/day.ts')
        const next = occurrencesOf(data.events, today, addDays(today, AHEAD + 1)).list.filter(o => !o.cancelled).map((o): Coming => ({
          calendar: o.file.calendar, id: o.file.id, etag: o.file.etag, title: (o.title || t`Untitled`).slice(0, 80), place: placeOf(o.location), start: o.start.getTime(), end: o.end.getTime(), allDay: o.allDay, firstDay: o.firstDay, lastDay: o.lastDay,
        }))
        if (gone) return
        setList(old => {
          // A calendar that did not answer must not lose its reminders.
          const missing = data.failed.length ? (old ?? []).filter(o => !next.some(x => x.calendar === o.calendar)) : []
          const all = JSON.stringify([...next, ...missing])
          if (JSON.stringify(old) === all) return old
          try { localStorage.setItem(KEY + dbName, all) } catch { /* too large to keep */ }
          return JSON.parse(all) as Coming[]
        })
      } catch { /* offline: what was planned stays */ }
    }
    try { const kept = JSON.parse(localStorage.getItem(KEY + dbName) ?? 'null') as Coming[] | null; if (kept) setList(kept) } catch { /* unreadable */ }
    void load()
    const look = () => { if (document.visibilityState === 'visible' && Date.now() - at.current > OLD) void load() }
    const now = () => void load()
    const timer = setInterval(look, 60_000)
    document.addEventListener('visibilitychange', look)
    window.addEventListener('samidian-events', now)
    window.addEventListener('samidian-calendars', now)
    return () => { gone = true; clearInterval(timer); document.removeEventListener('visibilitychange', look); window.removeEventListener('samidian-events', now); window.removeEventListener('samidian-calendars', now) }
  }, [dbName, today, wanted])
  return wanted ? list : null
}

/** Leads to the note of this event, or to its day in the calendar. The server takes no other signs in an address. */
export const eventHash = (day: string, title: string) => `#event/${day}/${encodeURIComponent(title).replace(/[!'()*~]/g, c => '%' + c.charCodeAt(0).toString(16))}`

/** What the overview of the morning says about a day. */
export function dayLines(list: Coming[], day: string): string[] {
  const here = list.filter(o => o.firstDay <= day && day <= o.lastDay)
  const timed = here.filter(o => !o.allDay && o.firstDay === day).sort((a, b) => a.start - b.start)
  const whole = here.filter(o => o.allDay)
  const [first] = timed
  return [
    ...(first ? [t`First: ${first.title} at ${clock(new Date(first.start))}` + (first.place && ', ' + first.place) + (timed.length > 1 ? ' ' + t`(${timed.length} events)` : '')] : []),
    ...(whole.length ? [whole.slice(0, 3).map(o => o.title).join(', ') + (whole.length > 3 ? ', …' : '')] : []),
  ]
}

/** Reminders before events, as many minutes as the user chose for the calendar. Those at the same moment come together. */
export function planEvents(list: Coming[], minutes: Settings['eventReminders'], quiet: Quiet, now: number): Reminder[] {
  const at = new Map<number, Coming[]>()
  for (const o of list) {
    const before = Object.hasOwn(minutes, o.calendar) ? minutes[o.calendar]! : null
    // Who wrote down an event at night is awake then, but in the holidays even lessons are quiet.
    if (before === null || o.allDay || isQuietDay(o.firstDay, quiet)) continue
    const when = o.start - before * 60_000
    if (when > now) at.set(when, [...at.get(when) ?? [], o])
  }
  const day = (n: number) => new Date(n).toDateString()
  return [...at].sort((a, b) => a[0] - b[0]).slice(0, 400).map(([when, events]) => {
    const time = (o: Coming) => `${day(o.start) === day(when) ? '' : t`tomorrow` + ', '}${clock(new Date(o.start))} – ${clock(new Date(o.end))}`
    const [one] = events as [Coming]
    return {
      at: when, tag: 'event', title: events.length === 1 ? one.title : t`${events.length} events`,
      body: events.map(o => [events.length > 1 && o.title, time(o), o.place].filter(Boolean).join(' · ')).join('\n').slice(0, 1000),
      url: eventHash(one.firstDay, one.title).slice(0, 300).replace(/%[0-9a-f]?$/i, ''),
      events: events.slice(0, 10).map(({ calendar, id, etag }) => ({ calendar, id, etag })),
      changed: t`The calendar was changed since. Look at the time and place again.`,
    }
  })
}
