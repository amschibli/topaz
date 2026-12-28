/** Certificates, domains, licences and contracts run out on a day that is easy to forget. It is the property "expires" of a note. */
import { readTime } from './checks.ts'
import { hashOf, nameOf } from './links.ts'
import { t } from './i18n.ts'
import { readProperties, setProperty, splitFrontmatter } from './properties.ts'
import { afterQuiet, type Quiet } from './reminders/quiet.ts'
import type { Reminder } from './reminders/plan.ts'
import { runOf } from './runs/runs.ts'
import { dayName } from './when.ts'

interface NoteText { path: string; text: string }
export interface Expiry {
  path: string
  day: string
  /** What it is, if one note lists several things. */
  label: string
  /** The day from which on it is worth a warning. */
  warn: string
  /** The only one in its note, so the app can write a new day. */
  alone: boolean
}
const KEYS = /^(expires|expiry|valid-until|gültig-bis|läuft-ab)$/i
const pad = (n: number) => String(n).padStart(2, '0')
const keyOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const dateOf = (day: string) => { const [y, m, d] = day.split('-').map(Number) as [number, number, number]; return new Date(y, m - 1, d) }

/** "2027-03-01 example.org", or "1.3.2027 example.org" as it is written in German. */
function readDay(s: string): { day: string; label: string } | null {
  const m = /^(?:(\d{4})-(\d\d?)-(\d\d?)|(\d\d?)\.\s?(\d\d?)\.\s?(\d{4}))(?:T[\d:.Z+-]*)?(?=$|[\s,:–-])[\s,:–-]*(.*)$/s.exec(s.trim())
  if (!m) return null
  const [y, mo, d] = m[1] ? [m[1], m[2], m[3]] : [m[6], m[5], m[4]]
  const day = `${y}-${pad(Number(mo))}-${pad(Number(d))}`
  // There is no February 30.
  return keyOf(dateOf(day)) === day ? { day, label: m[7]!.trim() } : null
}
function before(day: string, by: { days: number } | { months: number }): string {
  const d = dateOf(day)
  if ('days' in by) return keyOf(new Date(d.getFullYear(), d.getMonth(), d.getDate() - by.days))
  const last = new Date(d.getFullYear(), d.getMonth() - by.months + 1, 0).getDate()
  return keyOf(new Date(d.getFullYear(), d.getMonth() - by.months, Math.min(d.getDate(), last)))
}

/** The dates in one note. `lead` is how many days before the warning comes, if the note does not say it with "notice". */
export function expiriesOf(note: NoteText, lead: number): Expiry[] {
  if (!/^["']?(expires|expiry|valid-until|gültig-bis|läuft-ab)["']?[ \t]*:/im.test(splitFrontmatter(note.text).head) || runOf(note as never)) return []
  const props = readProperties(note.text) ?? []
  const p = props.find(x => KEYS.test(x.key))
  const list = (Array.isArray(p?.value) ? p.value : [p?.value]).flatMap(v => (typeof v === 'string' ? readDay(v) ?? [] : []))
  const notice = readTime(props.find(x => /^(notice|kündigungsfrist)$/i.test(x.key))?.value) ?? { days: lead }
  return list.map(x => ({ path: note.path, ...x, warn: before(x.day, notice), alone: !Array.isArray(p!.value) }))
}
/** Everything that runs out, the next one first. */
export function allExpiries(notes: Iterable<NoteText>, lead: number, templates = 'Templates'): Expiry[] {
  const out: Expiry[] = []
  for (const n of notes) if (!templates || !n.path.toLowerCase().startsWith(templates.toLowerCase() + '/')) out.push(...expiriesOf(n, lead))
  return out.sort((a, b) => a.day.localeCompare(b.day) || a.path.localeCompare(b.path))
}
export const expiryName = (e: Pick<Expiry, 'path' | 'label'>) => (e.label ? `${nameOf(e.path)}: ${e.label}` : nameOf(e.path))
export const daysTo = (day: string, today: string) => Math.round((dateOf(day).getTime() - dateOf(today).getTime()) / 86_400_000)
export function expiryText(day: string, today: string): string {
  const n = daysTo(day, today)
  if (n > 1) return n < 60 ? t`in ${n} days` : t`in ${Math.round(n / 30.4)} months`
  return n === 1 ? t`tomorrow` : n === 0 ? t`today` : n === -1 ? t`yesterday` : t`${-n} days ago`
}
/** The note with the new day, or null if its properties cannot be changed safely. */
export function renew(text: string, day: string): string | null {
  const p = readProperties(text)?.find(x => KEYS.test(x.key))
  return p ? setProperty(text, p.key, day) : null
}

/** So many at most go to the server. The rest follows in time, because the plan is renewed often. */
const MOST = 50
/** When to remind: as early as the note wants, a week before, the day before, and on the day itself. */
export function planExpiries(list: Expiry[], now: Date, time: string, quiet: Quiet): Reminder[] {
  const [h, m] = (time === 'off' ? '08:00' : time).split(':').map(Number) as [number, number]
  const days = new Map<string, Expiry[]>()
  for (const e of list) for (const day of new Set([e.warn, before(e.day, { days: 7 }), before(e.day, { days: 1 }), e.day])) if (day >= e.warn || day === e.warn) days.set(day, [...days.get(day) ?? [], e])
  return [...days].sort(([a], [b]) => a.localeCompare(b)).flatMap(([day, which]) => {
    const d = dateOf(day)
    const at = afterQuiet(new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m).getTime(), quiet)
    if (at <= now.getTime()) return []
    const lines = which.map(e => (e.day === day ? t`${expiryName(e)} runs out today` : t`${expiryName(e)} runs out ${expiryText(e.day, day)}, on ${dayName(e.day)}`))
    const url = which.length === 1 ? hashOf(which[0]!.path) : '#cleanup'
    // The server only takes plain addresses.
    return [{ at, tag: 'expiry', title: which.length === 1 ? t`Runs out soon` : t`${which.length} things run out soon`, body: (lines.length > 7 ? [...lines.slice(0, 6), '…'] : lines).join('\n').slice(0, 1000), url: /^#[\w/%.-]{0,300}$/.test(url) ? url : '#cleanup' }]
  }).slice(0, MOST)
}
