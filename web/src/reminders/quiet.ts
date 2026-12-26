import type { Settings } from '../settings/schema.ts'

/** Days without reminders, both included, as "2026-12-25". */
export interface Holiday { name: string; from: string; to: string }
const DAY = /^\d{4}-\d\d-\d\d$/
export const isHoliday = (v: unknown): v is Holiday => {
  const h = v as Holiday | null
  return !!h && typeof h === 'object' && typeof h.name === 'string' && [h.from, h.to].every(d => typeof d === 'string' && DAY.test(d) && !Number.isNaN(Date.parse(d))) && h.from <= h.to
}
export type Quiet = Pick<Settings, 'quietFrom' | 'quietTo' | 'quietDays' | 'holidays'>

/** `time` is "22:30". The night usually goes past midnight. */
export function isNight(time: string, q: Quiet): boolean {
  if (q.quietFrom === 'off' || q.quietFrom === q.quietTo) return false
  return q.quietFrom < q.quietTo ? time >= q.quietFrom && time < q.quietTo : time >= q.quietFrom || time < q.quietTo
}
export function isQuietDay(day: string, q: Quiet): boolean {
  const weekday = new Date(day + 'T00:00:00Z').getUTCDay()
  return (weekday === 0 && q.quietDays !== 'none') || (weekday === 6 && q.quietDays === 'weekend') || q.holidays.some(h => h.from <= day && day <= h.to)
}

const pad = (n: number) => String(n).padStart(2, '0')
/** The same moment, or the end of the quiet time it is in, by the clock of this device. */
export function afterQuiet(at: number, q: Quiet): number {
  const [h, m] = q.quietTo.split(':').map(Number) as [number, number]
  const start = new Date(at)
  const clock = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`
  // Whoever is away for a whole year hears about it then.
  for (let i = 0; i <= 366; i++) {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)
    if (isQuietDay(`${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`, q)) continue
    const morning = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m)
    // A day that only starts after quiet days must not begin at midnight, even if nights are not quiet.
    const d = i ? morning : start
    if (!isNight(clock(d), q)) return d.getTime()
    if (morning.getTime() >= d.getTime()) return morning.getTime()
  }
  return at
}
