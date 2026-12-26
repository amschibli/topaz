import { t } from '../i18n.ts'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, type CalendarData, type EventFile } from '../api.ts'
import { dayDate, dayKey, expand, type Occurrence } from './events.ts'
import { calendarsOf, copiesOf, copyOf, keepCopy, type Copy } from './kept.ts'
import { CHANGED, keyOf, outbox, useOutbox } from './outbox.ts'

/** All events of these files between two days. Those with a form that cannot be read are counted. */
export function occurrencesOf(files: EventFile[], from: string, to: string): { list: Occurrence[]; unreadable: number } {
  let unreadable = 0
  const list = files.flatMap(f => { try { return expand(f, dayDate(from), dayDate(to)) } catch { unreadable++; return [] } })
  return { list: list.sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.getTime() - b.start.getTime() || a.title.localeCompare(b.title)), unreadable }
}

/** What the copies know together. Each is right about its own days until a newer one says something else, also about events that are gone. `whole` if no day is missing. */
export function fromCopies(copies: Copy[], from: string, to: string): { data: CalendarData; whole: boolean } | null {
  const daysOf = (c: Copy) => c.range.split(' ') as [string, string]
  const base = copies.findLastIndex(c => { const [a, b] = daysOf(c); return a <= from && b >= to })
  const [first, ...newer] = copies.slice(Math.max(base, 0))
  if (!first) return null
  const events = new Map(first.data.events.map(e => [keyOf(e), e]))
  for (const c of newer) {
    const [a, b] = daysOf(c)
    const there = new Set(c.data.events.map(keyOf))
    for (const [key, e] of c.data.failed.length ? [] : events) {
      if (there.has(key)) continue
      try { if (expand(e, dayDate(a > from ? a : from), dayDate(b < to ? b : to)).length) events.delete(key) } catch { /* it cannot be shown anyway */ }
    }
    for (const e of c.data.events) events.set(keyOf(e), e)
  }
  return { data: { ...copies.at(-1)!.data, events: [...events.values()] }, whole: base >= 0 }
}

/**
 * Calendars and events between two days, with the changes that are not sent yet. The weeks around today stay on the device, for reading them offline.
 * `offline` is for days that are not all known: the calendars, what there is, and what was added here.
 */
export function useCalendar(dbName: string, from: string, to: string, key = 'samidian-calendar:') {
  const range = `${from} ${to}`
  const loaded = useRef(new Map<string, CalendarData>())
  /** What came from the server, and not from a copy. */
  const fresh = useRef(new Set<string>())
  const parts = useRef<{ range: string; data: CalendarData } | null>(null)
  const [, redraw] = useState(0)
  const [error, setError] = useState('')
  const wanted = useRef(range)
  wanted.current = range

  const load = useCallback(async () => {
    const since = Date.now()
    try {
      const data = await api.calendar(dayDate(from), dayDate(to))
      loaded.current.set(range, data)
      fresh.current.add(range)
      const today = dayKey(new Date())
      if (from <= today && today < to) keepCopy(key + dbName, range, data)
      outbox.arrived(since)
      // There is a connection.
      void outbox.flush()
      if (wanted.current === range) setError('')
    } catch (e) {
      const known = fresh.current.has(range) ? null : fromCopies(copiesOf(dbName, from, to), from, to)
      if (known?.whole) loaded.current.set(range, known.data)
      else if (known) parts.current = { range, data: known.data }
      if (wanted.current === range) setError(e instanceof Error ? e.message : t`Something went wrong`)
    }
    redraw(n => n + 1)
  }, [dbName, from, to, range, key])

  useEffect(() => {
    setError('')
    void load()
    const visible = () => { if (document.visibilityState === 'visible') void load() }
    const timer = setInterval(visible, 5 * 60_000)
    // Another account was added or removed.
    const changed = () => { loaded.current.clear(); fresh.current.clear(); void load() }
    window.addEventListener('samidian-calendars', changed)
    window.addEventListener(CHANGED, load)
    window.addEventListener('online', load)
    document.addEventListener('visibilitychange', visible)
    return () => { clearInterval(timer); window.removeEventListener('samidian-calendars', changed); window.removeEventListener(CHANGED, load); window.removeEventListener('online', load); document.removeEventListener('visibilitychange', visible) }
  }, [load])

  const changes = useOutbox()
  const looked = useRef('')
  let known = loaded.current.get(range) ?? null
  if (!known && looked.current !== range) {
    looked.current = range
    known = copyOf(dbName, from, to)
    if (known) loaded.current.set(range, known)
  }
  const data = useMemo(() => known && { ...known, events: outbox.over(known.events) }, [known, changes])
  const missing = !known && !!error
  const offline = useMemo(() => { const c = !missing ? null : parts.current?.range === range ? parts.current.data : calendarsOf(dbName); return c && { ...c, events: outbox.over(c.events) } }, [missing, dbName, range, changes])
  return { data, offline, error, reload: load }
}
