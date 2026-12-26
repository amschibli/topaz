/** The review of a week as a note: what got done, what was learned, what is open and what comes next. */
import { addDays } from '../cards/schedule.ts'
import { HEADINGS } from '../recording/minutes.ts'
import { eventNotes } from '../calendar/lessons.ts'
import { expiryName, type Expiry } from '../expiry.ts'
import { cardsText, locale, t } from '../i18n.ts'
import { byPerson, withoutPerson } from '../tasks/people.ts'
import { plain } from '../tasks/plain.ts'
import { tasksOf, type Groups, type Task } from '../tasks/tasks.ts'
import type { DayCounts } from '../api.ts'
import type { Day } from './journal.ts'
import type { Plan } from './plans.ts'

export interface WeekEvent { day: string; /** "10:00", or empty for a whole day. */ time: string; title: string }
export interface ReviewData {
  /** The first day of the week. */
  first: string
  today: string
  week: number
  notes: Iterable<{ path: string; text: string }>
  /** Folders to leave out, as for the tasks. */
  skip: (path: string) => boolean
  tasks: Groups
  days: Day[]
  counts: DayCounts
  plans: Plan[]
  expiries: Expiry[]
  /** Of the week after. Null if they could not be loaded. */
  events: WeekEvent[] | null
  link: (path: string) => string
}
const DATE = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const LONG = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const dateOf = (day: string) => DATE.format(Date.parse(day))

const DONE = /✅\uFE0F?\s*(\d{4}-\d\d-\d\d)|[[(]completion::\s*(\d{4}-\d\d-\d\d)[\])]/u
/** Tasks that were ticked on these days. Only those with a date for that can be found. */
export function doneTasks(notes: ReviewData['notes'], skip: ReviewData['skip'], from: string, to: string): Task[] {
  const out: { day: string; task: Task }[] = []
  for (const n of notes) {
    if (!/✅|completion::/.test(n.text) || skip(n.path)) continue
    for (const task of tasksOf(n)) {
      const m = task.done && !/\[-\]/.test(task.raw) ? DONE.exec(task.raw) : null
      const day = m && (m[1] ?? m[2])!
      if (day && day >= from && day <= to) out.push({ day, task })
    }
  }
  return out.sort((a, b) => a.day.localeCompare(b.day)).map(x => x.task)
}

/** The points under the heading for decisions. */
export function decisionsIn(text: string): string[] {
  const lines = text.split(/\r?\n/)
  const out: string[] = []
  let level = 0
  for (const l of lines) {
    const h = /^(#{1,6})\s+(.*?)\s*#*$/.exec(l)
    if (h) { if (HEADINGS.decisions.test(h[2]!)) level = h[1]!.length; else if (level && h[1]!.length <= level) level = 0; continue }
    const point = level ? /^\s*(?:[-*+]|\d+[.)])\s+(?:\[.\]\s+)?(.*\S)/.exec(l) : null
    if (point) out.push(point[1]!)
  }
  return out
}

/** A list without boxes to tick, or the tasks would be there twice. */
export function reviewText(d: ReviewData): string {
  const last = addDays(d.first, 6)
  const [nextFirst, nextLast] = [addDays(d.first, 7), addDays(d.first, 13)]
  const notes = [...d.notes]
  const parts: string[] = []
  const part = (title: string, points: (string | false | null | undefined)[], none = '') => { const list = points.filter(Boolean).map(p => `- ${p}`); if (list.length || none) parts.push(`## ${title}\n\n${list.join('\n') || none}\n`) }
  const taskLine = (x: Task, due = false) => `${plain(x.text)}${due && x.due ? ` (${x.due < d.today ? t`overdue since ${dateOf(x.due)}` : t`due ${dateOf(x.due)}`})` : ''} – ${d.link(x.path)}`

  part(t`Done`, doneTasks(notes, d.skip, d.first, last).map(x => taskLine(x)), t`No tasks with a date for when they were done.`)

  const days = d.days.filter(x => x.day >= d.first && x.day <= last)
  const cards = Object.entries(d.counts).reduce((n, [day, c]) => (day >= d.first && day <= last ? n + c[0] : n), 0)
  const minutes = days.reduce((n, x) => n + x.minutes, 0)
  const topics = new Map<string, number>()
  for (const [topic, n] of days.flatMap(x => x.topics)) topics.set(topic, (topics.get(topic) ?? 0) + n)
  const list = [...topics].filter(([topic]) => topic).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([topic, n]) => `${topic} ${n} min`).join(', ')
  part(t`Learned`, [
    ...days.flatMap(x => x.learned.map(l => `${l} – ${d.link(x.path!)}`)),
    cards > 0 && t`${cardsText(cards)} answered`,
    minutes > 0 && t`${minutes} min focus` + (list && `: ${list}`),
  ])

  const during = Array.from({ length: 7 }, (_, i) => eventNotes(notes, addDays(d.first, i))).flat()
  part(t`Lessons and meetings`, during.map(n => d.link(n.path)))
  const byPath = new Map(notes.map(n => [n.path, n.text]))
  part(t`Decisions`, during.flatMap(n => decisionsIn(byPath.get(n.path) ?? '').map(x => `${x} – ${d.link(n.path)}`)))

  const waiting = [...d.tasks.overdue, ...d.tasks.today, ...d.tasks.later]
  part(t`Still open`, waiting.filter(x => x.due! <= last).map(x => taskLine(x, true)), t`Nothing is left over.`)

  if (d.tasks.waiting.length) part(t`Waiting for others`, byPerson(d.tasks.waiting).flatMap(p => p.tasks.map(x => `${p.name || t`Someone`}: ${withoutPerson(x.text, x.who!)}${x.due ? ` (${x.due < d.today ? t`overdue since ${dateOf(x.due)}` : t`due ${dateOf(x.due)}`})` : ''} – ${d.link(x.path)}`)))

  const soon = (day: string) => day >= nextFirst && day <= nextLast
  const coming: { day: string; time: string; text: string }[] = [
    ...(d.events ?? []).filter(e => soon(e.day)).map(e => ({ day: e.day, time: e.time, text: `${e.time ? e.time + ' ' : ''}${e.title}` })),
    ...waiting.filter(x => soon(x.due!)).map(x => ({ day: x.due!, time: '~', text: `${t`Task`}: ${taskLine(x)}` })),
    ...d.plans.filter(p => soon(p.date)).map(p => ({ day: p.date, time: '', text: t`Exam: ${p.name}` })),
    ...d.expiries.filter(e => soon(e.day)).map(e => ({ day: e.day, time: '~', text: t`${expiryName(e)} runs out` })),
  ].sort((a, b) => a.day.localeCompare(b.day) || a.time.localeCompare(b.time))
  part(t`Next week`, coming.map(c => `${dateOf(c.day)}: ${c.text}`), d.events ? t`Nothing is planned yet.` : t`The calendar could not be loaded.`)

  part(t`My thoughts`, [t`What went well:` + ' ', t`What I want to do differently:` + ' '])
  return `# ${t`Week ${d.week}`}\n\n*${LONG.format(Date.parse(d.first))} – ${LONG.format(Date.parse(last))}*\n\n${parts.join('\n')}`
}
