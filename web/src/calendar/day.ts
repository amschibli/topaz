/** What a day looks like: what is next, what overlaps, and the free time between. */
import { t } from '../i18n.ts'
import { clock } from '../time.ts'
import type { Occurrence } from './events.ts'
import { gapsIn, MIN, type Span } from './free.ts'

type Timed = Pick<Occurrence, 'start' | 'end' | 'allDay' | 'cancelled' | 'free'>
/** Whether nothing else fits in at this time. */
export const isBusy = (o: Timed) => !o.allDay && !o.cancelled && !o.free && o.end > o.start
export const spanOf = (o: Pick<Occurrence, 'start' | 'end'>): Span => ({ start: o.start.getTime(), end: o.end.getTime() })
const meet = (a: Span, b: Span) => a.start < b.end && b.start < a.end

/** For each event that cannot be attended in full, the others at the same time. */
export function clashes<T extends Timed & { key: string }>(list: T[]): Map<string, T[]> {
  const busy = list.filter(isBusy).sort((a, b) => a.start.getTime() - b.start.getTime())
  const out = new Map<string, T[]>()
  busy.forEach((a, i) => {
    for (let j = i + 1; j < busy.length && busy[j]!.start < a.end; j++) {
      const b = busy[j]!
      if (a.key === b.key || !meet(spanOf(a), spanOf(b))) continue
      out.set(a.key, [...out.get(a.key) ?? [], b])
      out.set(b.key, [...out.get(b.key) ?? [], a])
    }
  })
  return out
}

/** Puts what happens at the same time next to each other. Answers in the order of the list. */
export function lanes(list: Span[]): { lane: number; of: number }[] {
  const out = list.map(() => ({ lane: 0, of: 1 }))
  const order = list.map((_, i) => i).sort((a, b) => list[a]!.start - list[b]!.start || list[b]!.end - list[a]!.end)
  let group: number[] = []
  let ends: number[] = []
  const close = () => { for (const i of group) out[i]!.of = ends.length; group = []; ends = [] }
  for (const i of order) {
    const s = list[i]!
    if (group.length && s.start >= Math.max(...ends)) close()
    let lane = ends.findIndex(end => end <= s.start)
    if (lane < 0) lane = ends.length
    ends[lane] = Math.max(s.end, s.start + 1)
    out[i]!.lane = lane
    group.push(i)
  }
  close()
  return out
}

export type Row<T> = { event: T; gap?: undefined } | { gap: Span; /** Nothing comes after it. */ last: boolean; event?: undefined }
/** The events of a day with the free time between them, from now on. `least` is in minutes. */
export function timeline<T extends Timed>(list: T[], now: number, least = 15): Row<T>[] {
  const timed = list.filter(o => !o.allDay).sort((a, b) => a.start.getTime() - b.start.getTime() || a.end.getTime() - b.end.getTime())
  const busy = timed.filter(isBusy).map(spanOf)
  if (!busy.length) return timed.map(event => ({ event }))
  const [first, end] = [Math.min(...busy.map(b => b.start)), Math.max(...busy.map(b => b.end))]
  const gaps: Row<T>[] = gapsIn(Math.max(first, now), end, busy, least).map(gap => ({ gap, last: false }))
  // Free from now until the first one counts as well.
  if (now < first && first - now < 12 * 3600_000 && new Date(now).toDateString() === new Date(first).toDateString() && first - now >= least * MIN) gaps.unshift({ gap: { start: now, end: first }, last: false })
  gaps.push({ gap: { start: Math.max(end, now), end: Infinity }, last: true })
  const at = (r: Row<T>) => (r.event ? r.event.start.getTime() : r.gap!.start)
  // At the same moment, what happens comes before the free time.
  return [...timed.map((event): Row<T> => ({ event })), ...gaps].sort((a, b) => at(a) - at(b) || Number(!!a.gap) - Number(!!b.gap))
}

/** What goes on and what comes next. */
export function upNext<T extends Timed>(list: T[], now: number): { current: T | null; next: T | null } {
  const timed = list.filter(o => !o.allDay && !o.cancelled).sort((a, b) => a.start.getTime() - b.start.getTime())
  return { current: timed.filter(o => o.start.getTime() <= now && o.end.getTime() > now).at(-1) ?? null, next: timed.find(o => o.start.getTime() > now) ?? null }
}

/** "1 h 45 min" */
export function lengthText(ms: number): string {
  const n = Math.round(ms / MIN)
  return [n >= 60 && `${Math.floor(n / 60)} h`, (n % 60 || n < 60) && `${n % 60} min`].filter(Boolean).join(' ')
}
/** When something begins, seen from now: "in 25 min" or "at 14:30". */
export const startText = (start: Date, now: number) => { const n = Math.max(1, Math.round((start.getTime() - now) / MIN)); return n < 90 ? t`in ${n} min` : t`at ${clock(start)}` }
/** Where it is, in one short line. Meetings online often have a long address there. */
export const placeOf = (location: string) => { const s = location.split(/\r?\n/)[0]!.trim(); return /^https?:\/\//i.test(s) ? t`online` : s.length > 60 ? s.slice(0, 59).trimEnd() + '…' : s }
