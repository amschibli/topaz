/** Documentation gets old without anyone noticing. This finds the notes that nobody has looked at for long. */
import { tagMatches } from './cards/parse.ts'
import { metaOf } from './meta.ts'
import { readProperties, setProperty, splitFrontmatter } from './properties.ts'
import { runOf } from './runs/runs.ts'
import type { Settings } from './settings/schema.ts'

interface NoteText { path: string; text: string }
export interface Check { path: string; /** The day of the last check, or null if there was none. */ checked: string | null; /** The day of the last change, if that is known. */ changed: string | null; due: string }
type Wanted = Pick<Settings, 'checkTags' | 'checkMonths'>

export const tagList = (s: string) => s.split(/[,\s]+/).map(x => x.replace(/^#/, '').trim()).filter(Boolean).map(x => '#' + x)
const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** "30 days", "3 months", "1 year", also in German. A number alone means months. */
export function readTime(value: unknown): { days: number } | { months: number } | null {
  const m = /^(\d{1,3})\s*(d|days?|tage?|w|weeks?|wochen?|m|months?|monate?|y|years?|jahre?)?$/i.exec(String(value ?? '').trim())
  const n = Number(m?.[1])
  if (!m || !n) return null
  const unit = (m[2] ?? 'm')[0]!.toLowerCase()
  return unit === 'd' || unit === 't' ? { days: n } : unit === 'w' ? { days: n * 7 } : { months: unit === 'y' || unit === 'j' ? n * 12 : n }
}
function later(day: string, by: { days: number } | { months: number }): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number]
  if ('days' in by) return dayOf(new Date(y, m - 1, d + by.days))
  // A month after January 31 is the last day of February.
  const last = new Date(y, m - 1 + by.months + 1, 0).getDate()
  return dayOf(new Date(y, m - 1 + by.months, Math.min(d, last)))
}

/** When this note is to be checked, or null if that does not concern it. `changed` is when it was last changed. */
export function checkOf(note: NoteText, s: Wanted, changed: number | null): Check | null {
  const tags = tagList(s.checkTags.toLowerCase())
  const own = /^(?:checked|check-every):/m.test(splitFrontmatter(note.text).head)
  if (!own && (s.checkMonths === '0' || !metaOf(note as never).tags.some(x => tagMatches(tags, '#' + x.toLowerCase())))) return null
  // The run of a runbook is a record of what was done.
  if (runOf(note as never)) return null
  const p = new Map((own ? readProperties(note.text) ?? [] : []).map(x => [x.key, x.value]))
  const every = readTime(p.get('check-every')) ?? (s.checkMonths === '0' ? null : { months: Number(s.checkMonths) })
  if (!every) return null
  const day = String(p.get('checked') ?? '')
  const checked = /^\d{4}-\d\d-\d\d$/.test(day) ? day : null
  const last = changed === null ? null : dayOf(new Date(changed))
  // Without any date, now is the time to begin.
  return { path: note.path, checked, changed: last, due: checked || last ? later((checked ?? last)!, every) : '' }
}
/** What is to be checked by `today`, the oldest first. */
export function dueChecks(notes: Iterable<NoteText>, s: Wanted, times: ReadonlyMap<string, number>, today: string, templates = 'Templates'): Check[] {
  const out: Check[] = []
  for (const n of notes) {
    if (templates && n.path.toLowerCase().startsWith(templates.toLowerCase() + '/')) continue
    const c = checkOf(n, s, times.get(n.path) ?? null)
    if (c && c.due <= today) out.push(c)
  }
  return out.sort((a, b) => a.due.localeCompare(b.due) || a.path.localeCompare(b.path))
}
/** The note with today as the day of its check, or null if its properties cannot be changed safely. */
export const markChecked = (text: string, today: string): string | null => (readProperties(text) === null ? null : setProperty(text, 'checked', today))
