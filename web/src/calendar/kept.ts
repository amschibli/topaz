/** The copies of the calendar on this device, for reading it without a connection. */
import { useEffect, useState } from 'react'
import { api, type CalendarData } from '../api.ts'
import { CHANGED } from './outbox.ts'

/** The first one is loaded ahead of time, the others are what pages have shown. */
const AHEAD = 'samidian-ahead:'
const PAST = 'samidian-past:'
export const COPIES = [AHEAD, 'samidian-calendar:', 'samidian-today:', 'samidian-week:', 'samidian-next:', 'samidian-events:', 'samidian-exams:', PAST]
const BACK = 15
const FORTH = 36
const OLD = 3 * 3_600_000

export interface Copy { range: string; data: CalendarData; at?: number }
function read(key: string): Copy | null {
  try {
    const c = JSON.parse(localStorage.getItem(key) ?? 'null') as Copy | null
    return c && typeof c.range === 'string' && Array.isArray(c.data?.events) ? c : null
  } catch { return null }
}
export function keepCopy(key: string, range: string, data: CalendarData) {
  // If one server does not answer for a moment, what was known of its calendars stays.
  const old = data.failed.length ? read(key)?.data : null
  if (old) {
    const lost = (old.calendars ?? []).filter(c => !data.calendars?.some(x => x.id === c.id))
    data = { ...data, calendars: [...data.calendars ?? [], ...lost], events: [...data.events, ...old.events.filter(e => lost.some(c => c.id === e.calendar))] }
  }
  try { localStorage.setItem(key, JSON.stringify({ range, data, at: Date.now() })) } catch { /* too large to keep */ }
}
/** The newest copy with all of these days. It may have more. */
export const copyOf = (dbName: string, from: string, to: string): CalendarData | null => newest(dbName, from, to)?.data ?? null
function newest(dbName: string, from: string, to: string): Copy | null {
  let best: Copy | null = null
  for (const key of COPIES) {
    const c = read(key + dbName)
    const [a, b] = c?.range.split(' ') ?? []
    if (c && a! <= from && b! >= to && (c.at ?? 0) >= (best?.at ?? 0)) best = c
  }
  return best
}
/** All copies with some of these days, the newest at the end. */
export function copiesOf(dbName: string, from: string, to: string): Copy[] {
  return COPIES.flatMap(key => read(key + dbName) ?? []).filter(c => { const [a, b] = c.range.split(' '); return a! < to && b! > from }).sort((a, b) => (a.at ?? 0) - (b.at ?? 0))
}
/** The calendars alone, for days that nothing is known about. */
export function calendarsOf(dbName: string): CalendarData | null {
  for (const key of COPIES) { const c = read(key + dbName); if (c?.data.calendars) return { calendars: c.data.calendars, events: [], failed: [] } }
  return null
}

/** For what does not need the newest state: a copy of the last hours is enough, so that the server of the calendars is seldom asked. */
export function useKept(dbName: string, from: string, to: string): CalendarData | null {
  const [data, setData] = useState(() => copyOf(dbName, from, to))
  useEffect(() => {
    let gone = false
    const load = async (now: boolean) => {
      const c = newest(dbName, from, to)
      if (c) setData(c.data)
      if (!now && c?.at && Date.now() - c.at < OLD) return
      const day = (key: string) => new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8)))
      try {
        const next = await api.calendar(day(from), day(to))
        keepCopy(PAST + dbName, `${from} ${to}`, next)
        if (!gone) setData(next)
      } catch { /* the copy, if there is one */ }
    }
    const changed = () => void load(true)
    void load(false)
    window.addEventListener(CHANGED, changed)
    return () => { gone = true; window.removeEventListener(CHANGED, changed) }
  }, [dbName, from, to])
  return data
}

const pad = (n: number) => String(n).padStart(2, '0')
const keyOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
/** Loads the next weeks now and then, so that they are there when the connection is not. */
export function useCopyAhead(dbName: string) {
  useEffect(() => {
    let busy = false
    const load = async () => {
      if (busy || document.visibilityState !== 'visible' || navigator.onLine === false) return
      const c = read(AHEAD + dbName)
      if (c?.at && Date.now() - c.at < OLD) return
      busy = true
      const now = new Date()
      const day = (n: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n)
      try { keepCopy(AHEAD + dbName, `${keyOf(day(-BACK))} ${keyOf(day(FORTH))}`, await api.calendar(day(-BACK), day(FORTH))) } catch { /* the next time */ }
      busy = false
    }
    // Not in the first moments, when the notes are loading.
    const first = setTimeout(load, 5000)
    const timer = setInterval(load, 5 * 60_000)
    document.addEventListener('visibilitychange', load)
    // Another account was added or removed.
    const again = () => { for (const key of [AHEAD, PAST]) localStorage.removeItem(key + dbName); void load() }
    window.addEventListener('samidian-calendars', again)
    return () => { window.removeEventListener('samidian-calendars', again); clearTimeout(first); clearInterval(timer); document.removeEventListener('visibilitychange', load) }
  }, [dbName])
}
