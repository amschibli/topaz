const pad = (n: number, w = 2) => String(n).padStart(w, '0')
const name = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en', o).format(d)
const ordinal = (n: number) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')
const DAY = 86_400_000
const dayNumber = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY

/** Week and its year. `first` is the first day of the week, `dow` the weekday that week 1 must contain at the latest. */
function week(d: Date, iso: boolean): [number, number] {
  // ISO weeks start on Monday and belong to the year of their Thursday; US weeks start on Sunday, and week 1 contains January 1.
  const weekday = iso ? (d.getDay() + 6) % 7 : d.getDay()
  const anchor = new Date(d.getFullYear(), d.getMonth(), d.getDate() - weekday + (iso ? 3 : 6))
  const year = anchor.getFullYear()
  return [year, Math.floor((dayNumber(anchor) - dayNumber(new Date(year, 0, 1))) / 7) + 1]
}

const TOKENS: Record<string, (d: Date) => string> = {
  YYYY: d => pad(d.getFullYear(), 4), YY: d => pad(d.getFullYear() % 100), Q: d => String(Math.floor(d.getMonth() / 3) + 1),
  MMMM: d => name(d, { month: 'long' }), MMM: d => name(d, { month: 'short' }), MM: d => pad(d.getMonth() + 1), Mo: d => ordinal(d.getMonth() + 1), M: d => String(d.getMonth() + 1),
  DDDD: d => pad(dayNumber(d) - dayNumber(new Date(d.getFullYear(), 0, 0)), 3), DDD: d => String(dayNumber(d) - dayNumber(new Date(d.getFullYear(), 0, 0))),
  DD: d => pad(d.getDate()), Do: d => ordinal(d.getDate()), D: d => String(d.getDate()),
  dddd: d => name(d, { weekday: 'long' }), ddd: d => name(d, { weekday: 'short' }), dd: d => name(d, { weekday: 'short' }).slice(0, 2), d: d => String(d.getDay()),
  E: d => String(((d.getDay() + 6) % 7) + 1), e: d => String(d.getDay()),
  GGGG: d => pad(week(d, true)[0], 4), GG: d => pad(week(d, true)[0] % 100), WW: d => pad(week(d, true)[1]), Wo: d => ordinal(week(d, true)[1]), W: d => String(week(d, true)[1]),
  gggg: d => pad(week(d, false)[0], 4), gg: d => pad(week(d, false)[0] % 100), ww: d => pad(week(d, false)[1]), wo: d => ordinal(week(d, false)[1]), w: d => String(week(d, false)[1]),
  HH: d => pad(d.getHours()), H: d => String(d.getHours()), hh: d => pad(d.getHours() % 12 || 12), h: d => String(d.getHours() % 12 || 12),
  mm: d => pad(d.getMinutes()), m: d => String(d.getMinutes()), ss: d => pad(d.getSeconds()), s: d => String(d.getSeconds()), SSS: d => pad(d.getMilliseconds(), 3),
  A: d => (d.getHours() < 12 ? 'AM' : 'PM'), a: d => (d.getHours() < 12 ? 'am' : 'pm'), X: d => String(Math.floor(d.getTime() / 1000)), x: d => String(d.getTime()),
}
const PATTERN = new RegExp(`\\[([^\\]]*)\\]|${Object.keys(TOKENS).sort((a, b) => b.length - a.length).join('|')}`, 'g')

/** Formats like moment.js, which Obsidian uses, with English names. */
export const formatDate = (d: Date, format: string) => format.replace(PATTERN, (m, literal: string | undefined) => literal ?? TOKENS[m]!(d))
