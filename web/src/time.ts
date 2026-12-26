import { settings } from './settings/store.ts'

/** Time of day the way the user wants it. */
export function clock(d: Date): string {
  const { timeFormat } = settings.get()
  if (timeFormat === '24') return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return new Intl.DateTimeFormat(timeFormat === '12' ? 'en-US' : undefined, { hour: 'numeric', minute: '2-digit', ...(timeFormat === '12' && { hour12: true }) }).format(d)
}
/** Number of the week by ISO 8601, for a day in the middle of it. */
export function weekNumber(d: Date): number {
  const thursday = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  thursday.setUTCDate(thursday.getUTCDate() + 4 - (thursday.getUTCDay() || 7))
  return Math.ceil(((thursday.getTime() - Date.UTC(thursday.getUTCFullYear(), 0, 1)) / 86_400_000 + 1) / 7)
}
/** 0 is Sunday, as in Date. */
export function firstWeekday(): number {
  const { weekStart } = settings.get()
  if (weekStart !== 'auto') return { monday: 1, sunday: 0, saturday: 6 }[weekStart]
  try {
    const l = new Intl.Locale(navigator.language) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } }
    return ((l.getWeekInfo?.() ?? l.weekInfo)?.firstDay ?? 1) % 7
  } catch { return 1 }
}
