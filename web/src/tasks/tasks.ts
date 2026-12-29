import { fenceIn } from '../../../shared/fence.ts'
import { addDays } from '../cards/schedule.ts'
import { frontmatterLines } from '../meta.ts'
import { isRunbook, runOf } from '../runs/runs.ts'
import { readProperties } from '../properties.ts'
import { isBoard } from './board.ts'
import { isMe, namesIn, personOf, type Person } from './people.ts'
import { ruleOf } from './repeat.ts'

/** A line like "- [ ] Water the plants 📅 2026-12-25", as the Obsidian plugin Tasks writes it. */
export interface Task {
  path: string
  line: number
  /** The whole line, to find it again when it has moved. */
  raw: string
  text: string
  done: boolean
  due: string | null
  priority: Priority
  repeats: boolean
  /** Repeats by a rule Topaz does not know, so the plugin has to tick it. */
  foreign: boolean
  /** Who has to do it, if the note says so. It can also be the user. */
  who?: Person
}
/** As in the plugin Tasks: 0 is the highest, 3 is none, 5 the lowest. */
export type Priority = 0 | 1 | 2 | 3 | 4 | 5
interface NoteText { path: string; text: string }

const TASK = /^((?:\s|>)*(?:[-*+]|\d+[.)])\s+)\[(.)\]\s+(.*\S)/
const DAY = String.raw`(\d{4}-\d\d-\d\d)`
const DUE = new RegExp(String.raw`(?:📅|📆|🗓)\uFE0F?\s*${DAY}|[[(]due::\s*${DAY}[\])]|@\{${DAY}\}`, 'u')
export const FIELDS = new RegExp(String.raw`(?:📅|📆|🗓|⏳|⌛|🛫|➕|✅|❌)\uFE0F?\s*${DAY}|🔁\uFE0F?[^📅📆🗓⏳⌛🛫➕✅❌⏫🔼🔽🔺⏬]*|[⏫🔼🔽🔺⏬]\uFE0F?|[[(](?:due|scheduled|start|created|completion|priority|repeat)::[^\])]*[\])]|@\{${DAY}\}|\s\^[\w-]+$`, 'gu')

const SIGNS = ['🔺', '⏫', '🔼', '', '🔽', '⏬']
const WORDS = ['highest', 'high', 'medium', '', 'low', 'lowest']
const SIGN = /(?:🔺|⏫|🔼|🔽|⏬)\uFE0F?/u
const WORD = /([[(]priority::\s*)(\w+)(\s*[\])])/i
function priorityOf(text: string): Priority {
  const sign = SIGN.exec(text)?.[0].replace('\uFE0F', '')
  const at = sign ? SIGNS.indexOf(sign) : WORDS.indexOf(WORD.exec(text)?.[2]?.toLowerCase() ?? '')
  return (at < 0 ? 3 : at) as Priority
}
/** The line with another priority, in the format the line already uses. */
export function withPriority(raw: string, p: Priority): string {
  const dataview = !SIGN.test(raw) && /[[(]\w+::[^\])]*[\])]/.test(raw) && !/📅|📆|🗓|⏳|⌛|🛫|➕|🔁/u.test(raw)
  const bare = raw.replace(new RegExp(`\\s*(?:${SIGN.source}|${WORD.source})`, 'giu'), '')
  if (p === 3) return bare
  const sign = ' ' + (dataview ? `[priority:: ${WORDS[p]}]` : SIGNS[p])
  // The plugin wants its signs together at the end, and the name of the block last.
  const end = /\s*(?:(?:📅|📆|🗓|⏳|⌛|🛫|➕|✅|❌|🔁)|[[(]\w+::|\^[\w-]+\s*$)/u.exec(bare)?.index ?? bare.trimEnd().length
  return bare.slice(0, end) + sign + bare.slice(end)
}

/** Who took part in the meeting that this note is about. */
export function participantsOf(text: string): string[] {
  if (!/^participants\s*:/im.test(text)) return []
  const v = readProperties(text)?.find(p => p.key.toLowerCase() === 'participants')?.value
  return (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []).map(x => String(x ?? '').trim()).filter(Boolean)
}

const cache = new WeakMap<NoteText, Task[]>()
export function tasksOf(note: NoteText): Task[] {
  let out = cache.get(note)
  if (out) return out
  out = []
  if (/\[.\]/.test(note.text)) {
    const lines = note.text.replace(/^\uFEFF/, '').split(/\r?\n/)
    let fence = ''
    const people = participantsOf(note.text)
    for (let line = frontmatterLines(lines); line < lines.length; line++) {
      const raw = lines[line]!
      const f = fenceIn(raw, fence, true)
      if (f) { fence = fence ? '' : f; continue }
      const m = fence ? null : TASK.exec(raw)
      if (!m) continue
      const due = DUE.exec(m[3]!)
      const repeats = /🔁|[[(]repeat::/u.test(m[3]!)
      const text = m[3]!.replace(FIELDS, ' ').replace(/\s+/g, ' ').trim() || m[3]!
      const who = personOf(text, people)
      out.push({
        path: note.path, line, raw, done: /[xX-]/.test(m[2]!), due: due && (due[1] ?? due[2] ?? due[3])!,
        text, priority: priorityOf(m[3]!), repeats, foreign: repeats && !ruleOf(raw), ...(who && { who }),
      })
    }
  }
  cache.set(note, out)
  return out
}

/** The line with its box ticked. By default lines with dates of the Tasks plugin also get the day, as the plugin does it. */
export function ticked(raw: string, day: string, addDay: 'auto' | 'always' | 'never' = 'auto'): string {
  const done = raw.replace(TASK, (all, start: string) => all.replace(start + '[' + all[start.length + 1] + ']', `${start}[x]`))
  if (addDay === 'never' || (addDay === 'auto' && !/📅|📆|🗓|⏳|⌛|🛫|➕/u.test(raw))) return done
  const id = /\s\^[\w-]+\s*$/.exec(done)
  return id ? `${done.slice(0, id.index)} ✅ ${day}${id[0]}` : `${done.trimEnd()} ✅ ${day}`
}

/** Replaces a line that may have moved. Null if it is gone, or if several lines look the same and none is at its old place. */
export function replaceLine(text: string, line: number, raw: string, next: string): string | null {
  const parts = text.split(/(\r?\n)/)
  let at = line * 2
  const bom = text.startsWith('\uFEFF') && line === 0
  if ((bom ? parts[at]?.slice(1) : parts[at]) !== raw) {
    const found = parts.flatMap((p, i) => (i % 2 === 0 && p === raw ? [i] : []))
    if (found.length !== 1) return null
    at = found[0]!
  }
  parts[at] = (bom && at === 0 ? '\uFEFF' : '') + next
  return parts.join('')
}

export interface TaskOptions { /** Folders to leave out, separated by commas. */ ignore?: string; boards?: boolean; undated?: boolean; /** The names of the user. Without them, only tasks with the tag count as those of others. */ me?: string }
/** `waiting` are the tasks of others. They are in no other group. */
export type Groups = Record<'overdue' | 'today' | 'later' | 'none' | 'waiting', Task[]>
/** Everything still to do. The steps of runbooks are left out, because they only matter during a run. */
export function openTasks(notes: Iterable<NoteText>, day: string, templates = 'Templates', o: TaskOptions = {}): Groups {
  const g: Groups = { overdue: [], today: [], later: [], none: [], waiting: [] }
  const me = namesIn(o.me ?? '')
  const skip = [templates || 'Templates', ...(o.ignore ?? '').split(',')].map(f => f.trim().replace(/^\/+|\/+$/g, '').toLowerCase()).filter(Boolean).map(f => f + '/')
  for (const n of notes) {
    const path = n.path.toLowerCase()
    if (skip.some(f => path.startsWith(f)) || (o.boards === false && isBoard(n.text)) || runOf(n) || isRunbook(n)) continue
    for (const t of tasksOf(n)) if (t.done) continue
    else if (t.who && (t.who.tagged || me.length) && !isMe(t.who.name, me)) g.waiting.push(t)
    else if (t.due || o.undated !== false) g[!t.due ? 'none' : t.due < day ? 'overdue' : t.due === day ? 'today' : 'later'].push(t)
  }
  const order = (a: Task, b: Task) => Number(!a.due) - Number(!b.due) || (a.due ?? '').localeCompare(b.due ?? '') || a.priority - b.priority || a.path.localeCompare(b.path) || a.line - b.line
  for (const list of Object.values(g)) list.sort(order)
  return g
}

export const GROUPINGS = ['date', 'priority', 'note', 'folder', 'tag'] as const
export const ORDERS = ['date', 'priority', 'name'] as const
export type Grouping = (typeof GROUPINGS)[number]
export type Order = (typeof ORDERS)[number]
/** What the tasks of a group have in common: a time, a priority, a path or a tag. Empty for those without. */
export interface TaskGroup { key: string; tasks: Task[] }
const TIMES = ['overdue', 'today', 'tomorrow', 'week', 'later', '']

const tagOf = (task: Task) => /(?:^|\s)#([\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)/u.exec(task.text)?.[1] ?? ''
function timeOf(due: string | null, day: string): string {
  if (!due) return ''
  if (due <= day) return due < day ? 'overdue' : 'today'
  return due === addDays(day, 1) ? 'tomorrow' : due <= addDays(day, 7) ? 'week' : 'later'
}
/** Sorts tasks into groups. Those without a date, tag and so on come last. */
export function arrange(groups: Groups, day: string, by: Grouping, order: Order): TaskGroup[] {
  const keyOf = (x: Task) => by === 'date' ? timeOf(x.due, day) : by === 'priority' ? String(x.priority) : by === 'note' ? x.path : by === 'folder' ? x.path.split('/').slice(0, -1).join('/') : tagOf(x)
  const all = new Map<string, TaskGroup>()
  for (const task of [...groups.overdue, ...groups.today, ...groups.later, ...groups.none]) {
    const key = keyOf(task)
    // Tags are the same in capital and small letters.
    const id = by === 'tag' ? key.toLowerCase() : key
    const group = all.get(id)
    if (group) group.tasks.push(task)
    else all.set(id, { key, tasks: [task] })
  }
  const date = (a: Task, b: Task) => (a.due ?? '9').localeCompare(b.due ?? '9')
  const priority = (a: Task, b: Task) => a.priority - b.priority
  const place = (a: Task, b: Task) => a.path.localeCompare(b.path) || a.line - b.line
  const sort = order === 'name' ? (a: Task, b: Task) => a.text.localeCompare(b.text, undefined, { numeric: true }) || place(a, b)
    : order === 'priority' ? (a: Task, b: Task) => priority(a, b) || date(a, b) || place(a, b)
    : (a: Task, b: Task) => date(a, b) || priority(a, b) || place(a, b)
  for (const g of all.values()) g.tasks.sort(sort)
  return [...all.values()].sort((a, b) => by === 'date' ? TIMES.indexOf(a.key) - TIMES.indexOf(b.key)
    : by === 'priority' ? Number(a.key) - Number(b.key)
    // Notes in the top folder have no folder, but are not "without" something.
    : Number(by === 'tag' && !a.key) - Number(by === 'tag' && !b.key) || a.key.localeCompare(b.key, undefined, { numeric: true }))
}
