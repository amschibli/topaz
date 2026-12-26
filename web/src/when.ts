import { locale, t } from './i18n.ts'
import { clock } from './time.ts'

const DAY = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' })
const PLAIN = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
/** The name of a day such as "2026-12-25". */
export const dayName = (day: string) => PLAIN.format(Date.parse(day))
/** A day and a time, as in "today, 14:05". */
export const when = (at: number) => { const d = new Date(at); return `${d.toDateString() === new Date().toDateString() ? t`today` : DAY.format(d)}, ${clock(d)}` }
