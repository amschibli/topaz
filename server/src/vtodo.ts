/** Tasks as iCalendar text. Only what Topaz knows is changed, everything else in the file stays as it is. */
export interface Todo {
  uid: string
  title: string
  /** The day, as the user sees it. */
  due: string | null
  /** 0 to 5 as in notes: 0 is the highest, 3 is none. */
  priority: number
  done: boolean
  /** Repeats by a rule of the calendar. */
  repeats: boolean
}
export type TodoChange = Partial<Pick<Todo, 'title' | 'due' | 'priority' | 'done'>>

interface Line { name: string; params: string; value: string; raw: string }
/** The lines of the first task, without those of its reminders, and what is around them. */
function parts(ics: string): { before: string[]; todo: Line[]; after: string[] } | null {
  const lines = ics.replace(/\r?\n[ \t]/g, '').split(/\r?\n/).filter(Boolean)
  const start = lines.findIndex(l => /^BEGIN:VTODO$/i.test(l))
  const end = lines.findIndex((l, i) => i > start && /^END:VTODO$/i.test(l))
  if (start < 0 || end < 0) return null
  // A colon in quotes belongs to a parameter.
  const line = (raw: string): Line => { const m = /^([\w-]+)((?:;[\w-]+=(?:"[^"]*"|[^":;]*))*):([^]*)$/.exec(raw); return { name: (m?.[1] ?? '').toUpperCase(), params: m?.[2] ?? '', value: m?.[3] ?? '', raw } }
  const todo: Line[] = []
  let depth = 0
  for (const raw of lines.slice(start + 1, end)) {
    if (/^BEGIN:/i.test(raw)) depth++
    todo.push(depth ? { name: '', params: '', value: '', raw } : line(raw))
    if (/^END:/i.test(raw)) depth--
  }
  return { before: lines.slice(0, start + 1), todo, after: lines.slice(end) }
}
const unescape = (s: string) => s.replace(/\\([nN\\,;])/g, (_, c: string) => (c.toLowerCase() === 'n' ? '\n' : c))
const escape = (s: string) => s.replace(/[\\,;]/g, '\\$&').replace(/\r\n|\r|\n/g, '\\n')
const DAY_MS = 86_400_000
const dashed = (s: string) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`
const bare = (day: string) => day.replaceAll('-', '')

/** The day of a date, for someone in this time zone. */
function dayOf(value: string, tz: string): string | null {
  const m = /^(\d{8})(?:T(\d\d)(\d\d)(\d\d)(Z?))?$/.exec(value)
  if (!m) return null
  const day = dashed(m[1]!)
  if (!m[5]) return Number.isNaN(Date.parse(day)) ? null : day
  const at = new Date(`${day}T${m[2]}:${m[3]}:${m[4]}Z`)
  return Number.isNaN(at.getTime()) ? null : new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
}
/** The same time on a day that is this much later. */
const shifted = (value: string, days: number) => value.replace(/^\d{8}/, d => bare(new Date(Date.parse(dashed(d)) + days * DAY_MS).toISOString().slice(0, 10)))

// The numbers 1 to 4 mean high, 5 medium and 6 to 9 low.
const priorityOf = (v: string | undefined) => { const n = Number(v ?? 0); return n === 1 ? 0 : n >= 2 && n <= 4 ? 1 : n === 5 ? 2 : n >= 6 && n <= 8 ? 4 : n === 9 ? 5 : 3 }
const NUMBERS = [1, 3, 5, 0, 7, 9]

export function readTodo(ics: string, tz = 'UTC'): Todo | null {
  const p = parts(ics)
  if (!p) return null
  const get = (name: string) => p.todo.find(l => l.name === name)?.value
  const status = get('STATUS')?.toUpperCase()
  return {
    uid: get('UID') ?? '', title: unescape(get('SUMMARY') ?? '').replace(/\s+/g, ' ').trim(), due: dayOf(get('DUE') ?? '', tz), priority: priorityOf(get('PRIORITY')),
    done: status === 'COMPLETED' || status === 'CANCELLED' || (!status && !!get('COMPLETED')), repeats: !!get('RRULE') || !!get('RDATE'),
  }
}

const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d+/g, '')
/** Lines may have at most 75 bytes. */
function fold(line: string): string {
  const out: string[] = []
  let part = ''
  let size = 0
  for (const c of line) {
    const n = Buffer.byteLength(c)
    if (size + n > 73) { out.push(part); part = ''; size = 0 }
    part += c
    size += n
  }
  return [...out, part].join('\r\n ')
}
const join = (lines: string[]) => lines.map(fold).join('\r\n') + '\r\n'

export function changeTodo(ics: string, c: TodoChange, tz: string, now = new Date()): string | null {
  const p = parts(ics)
  if (!p) return null
  const { todo } = p
  const find = (name: string) => todo.find(l => l.name === name)
  const drop = (...names: string[]) => { for (let i = todo.length - 1; i >= 0; i--) if (names.includes(todo[i]!.name)) todo.splice(i, 1) }
  const set = (name: string, value: string, params?: string) => {
    const old = find(name)
    const next = { name, params: params ?? old?.params ?? '', value, raw: `${name}${params ?? old?.params ?? ''}:${value}` }
    if (old) todo[todo.indexOf(old)] = next
    // Before any reminder.
    else { const at = todo.findIndex(l => !l.name); todo.splice(at < 0 ? todo.length : at, 0, next) }
  }
  if (c.title !== undefined) set('SUMMARY', escape(c.title))
  if (c.priority !== undefined) { if (NUMBERS[c.priority]) set('PRIORITY', String(NUMBERS[c.priority])); else drop('PRIORITY') }
  if (c.due === null) drop('DUE', 'DURATION')
  else if (c.due) {
    const old = find('DUE')
    const start = find('DTSTART')
    const day = old && dayOf(old.value, tz)
    drop('DURATION')
    // The time of day stays.
    if (old && day) set('DUE', shifted(old.value, Math.round((Date.parse(c.due) - Date.parse(day)) / DAY_MS)))
    // Both have to be of the same kind.
    else if (start?.value.includes('T')) set('DUE', `${bare(c.due)}T${start.value.endsWith('Z') ? '120000Z' : '235900'}`, start.params)
    else set('DUE', bare(c.due), ';VALUE=DATE')
    const begins = start && dayOf(start.value, tz)
    // It cannot begin after it is due.
    if (start && begins && begins > c.due) set('DTSTART', shifted(start.value, Math.round((Date.parse(c.due) - Date.parse(begins)) / DAY_MS)))
  }
  if (c.done === true) { set('STATUS', 'COMPLETED', ''); set('PERCENT-COMPLETE', '100', ''); set('COMPLETED', stamp(now), '') }
  if (c.done === false) { set('STATUS', 'NEEDS-ACTION', ''); drop('PERCENT-COMPLETE', 'COMPLETED') }
  set('LAST-MODIFIED', stamp(now), '')
  set('DTSTAMP', stamp(now), '')
  set('SEQUENCE', String((Number(find('SEQUENCE')?.value) || 0) + 1), '')
  return join([...p.before, ...todo.map(l => l.raw), ...p.after])
}

export function newTodo(uid: string, t: { title: string; due: string | null; priority: number; note?: string }, now = new Date()): string {
  const safeUid = uid.replace(/[\r\n\x00-\x1f]/g, '')
  const empty = join(['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Topaz//EN', 'BEGIN:VTODO', `UID:${safeUid}`, `CREATED:${stamp(now)}`, 'STATUS:NEEDS-ACTION', ...(t.note ? [`DESCRIPTION:${escape(t.note)}`] : []), 'END:VTODO', 'END:VCALENDAR'])
  return changeTodo(empty, { title: t.title, due: t.due, priority: t.priority }, 'UTC', now)!.replace(/\r\nSEQUENCE:1\r\n/, '\r\nSEQUENCE:0\r\n')
}
