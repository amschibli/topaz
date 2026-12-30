/**
 * Tasks of notes and those in a task list of Nextcloud. This compares both with what was the same on both sides the last time.
 * Whatever changed on one side is taken over by the other. If both changed the same thing, the note wins. The notes are the truth:
 * what is deleted in Nextcloud stays in its note.
 */
import { plain } from './plain.ts'
import { nextTask } from './repeat.ts'
import { FIELDS, tasksOf, ticked, withPriority, type Priority, type Task } from './tasks.ts'

/** What was the same on both sides. `text` is that of the note, `title` that in the list. */
export interface Link { uid: string; id: string; path: string; line: number; text: string; title: string; due: string | null; priority: number; done: boolean; /** When a device began to put it into a note. */ claimed?: number; /** Deleted in the list. */ off?: boolean; /** The day it was done. */ since?: string }
export interface Todo { uid: string; id: string; etag: string; title: string; due: string | null; priority: number; done: boolean; repeats: boolean }
export interface TodoState { version: number; links: Link[]; todos: Todo[]; gone: string[] }
export type Write = { uid: string; id: string } & ({ kind: 'create'; title: string; due: string | null; priority: number; note: string } | { kind: 'change'; etag: string; title?: string; due?: string | null; priority?: number; done?: boolean } | { kind: 'remove'; etag: string })
export interface Edit { path: string; line: number; raw: string; next: string }
export interface Plan { links: Link[]; writes: Write[]; edits: Edit[]; /** New lines for the note with quick notes. */ add: string[]; /** So many would be removed from the list at once that it could be a mistake. */ ask: number }

/** The server takes at most this many at once. The rest follows with the next look. */
const MAX_WRITES = 100
const CLAIM_MS = 10 * 60_000
const KEEP_DAYS = 30
const flat = (s: string) => s.replace(/\s+/g, ' ').trim()
/** Marks of the plugin Tasks for what depends on what. They are of no use in the list. */
const IDS = /(?:🆔|⛔)\uFE0F?\s*[\w-]+(?:\s*,\s*[\w-]+)*/gu
export const titleOf = (text: string) => flat(plain(text.replace(IDS, ' ')))

const words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
/** Whether one text was probably made from the other. */
function alike(a: string, b: string): boolean {
  if (a.startsWith(b) || b.startsWith(a)) return true
  const [x, y] = [words(a), words(b)]
  return [...x].filter(w => y.has(w)).length * 2 >= Math.max(1, Math.min(x.size, y.size))
}

/** Which line belongs to which link. The surest matches come first. */
function match(links: readonly Link[], tasks: readonly Task[]): Map<Link, Task> {
  const out = new Map<Link, Task>()
  const taken = new Set<Task>()
  const by = new Map<string, Task[]>()
  const add = (key: string, t: Task) => { const l = by.get(key); if (l) l.push(t); else by.set(key, [t]) }
  for (const t of tasks) { add(`p\n${t.path}`, t); add(`t\n${t.text}`, t) }
  const near = (l: Link) => (a: Task, b: Task) => Math.abs(a.line - l.line) - Math.abs(b.line - l.line)
  const pass = (key: (l: Link) => string, fits: (l: Link, t: Task) => boolean) => {
    for (const l of links) {
      if (out.has(l)) continue
      const t = (by.get(key(l)) ?? []).filter(x => !taken.has(x) && fits(l, x)).sort(near(l))[0]
      if (t) { out.set(l, t); taken.add(t) }
    }
  }
  const inNote = (l: Link) => `p\n${l.path}`
  const same = (l: Link) => `t\n${l.text}`
  pass(inNote, (l, t) => t.text === l.text && t.due === l.due && t.done === l.done)
  pass(inNote, (l, t) => t.text === l.text && t.due === l.due)
  pass(same, (l, t) => t.path !== l.path && t.due === l.due && t.done === l.done)
  pass(inNote, (l, t) => t.text === l.text)
  pass(same, (l, t) => t.due === l.due)
  pass(inNote, (l, t) => Math.abs(t.line - l.line) <= 3 && alike(t.text, l.text) && (t.due === l.due || t.line === l.line))
  // The note was renamed or the line was moved, and the day was changed as well.
  pass(same, l => l.text.length > 3)
  return out
}

/** The parts of a line that are formatted, with the plain text they show. */
const MARKED = /!?\[\[[^\]]+\]\]|!?\[[^\]]*\]\([^)]*\)|(\*\*|__|==|~~|`)(?=\S).+?(?<=\S)\1/g
/** Changes the text of a task. Its links and its formatting stay wherever the words are still there. */
export function withTitle(raw: string, text: string, title: string): string {
  const m = /^((?:\s|>)*(?:[-*+]|\d+[.)])\s+\[.\]\s+)(.*)$/.exec(raw)
  if (!m) return raw
  let next = ''
  let rest = flat(title)
  for (const part of text.match(MARKED) ?? []) {
    const shown = titleOf(part)
    const at = shown ? rest.indexOf(shown) : -1
    if (at < 0) continue
    next += rest.slice(0, at) + part
    rest = rest.slice(at + shown.length)
  }
  const fields = [...m[2]!.matchAll(IDS), ...m[2]!.matchAll(FIELDS)].map(f => f[0].trim()).filter(Boolean)
  return m[1]! + [next + rest, ...fields].join(' ')
}
const DUE = /((?:📅|📆|🗓)\uFE0F?\s*|[[(]due::\s*|@\{)(\d{4}-\d\d-\d\d)/u
/** The line with another day, or without one. */
export function withDue(raw: string, due: string | null): string {
  if (!due) return raw.replace(/\s*(?:(?:📅|📆|🗓)\uFE0F?\s*\d{4}-\d\d-\d\d|[[(]due::[^\])]*[\])]|@\{\d{4}-\d\d-\d\d\})/u, '')
  if (DUE.test(raw)) return raw.replace(DUE, (_, sign: string) => sign + due)
  const id = /\s\^[\w-]+\s*$/.exec(raw)
  const sign = /[[(]\w+::/.test(raw) ? ` [due:: ${due}]` : ` 📅 ${due}`
  return id ? raw.slice(0, id.index) + sign + id[0] : raw.trimEnd() + sign
}
const reopened = (raw: string) => raw.replace(/^((?:\s|>)*(?:[-*+]|\d+[.)])\s+)\[.\]/, '$1[ ]').replace(/\s*(?:(?:✅|❌)\uFE0F?\s*\d{4}-\d\d-\d\d|[[(](?:completion|cancelled)::[^\])]*[\])])/gu, '')

/** A new line for a task that was written in Nextcloud. */
export const lineOf = (t: Pick<Todo, 'title' | 'due' | 'priority'>) => withPriority(`- [ ] ${flat(t.title)}${t.due ? ` 📅 ${t.due}` : ''}`, t.priority as Priority)

/** The groups may be from before a note was saved. Then they hold the same tasks as other objects, which would look new. */
export function sameIn(all: readonly Task[], some: readonly Task[]): Task[] {
  const key = (t: Task) => `${t.path}\n${t.line}\n${t.raw}`
  const now = new Map(all.map(t => [key(t), t]))
  return some.flatMap(t => now.get(key(t)) ?? [])
}
export interface PlanOptions {
  /** Every task of every note, also those that are done. */
  all: readonly Task[]
  /** Those that belong into the list: open, with a day, and not of someone else. */
  wanted: readonly Task[]
  day: string
  now: number
  newUid: () => string
  doneDate?: 'auto' | 'always' | 'never'
  /** The user has said that many may be removed. */
  sure?: boolean
}
export function planTodos(state: TodoState, o: PlanOptions): Plan {
  const plan: Plan = { links: [], writes: [], edits: [], add: [], ask: 0 }
  const todos = new Map(state.todos.map(t => [t.uid, t]))
  const gone = new Set(state.gone)
  const found = match(state.links, o.all)
  const linked = new Set(found.values())
  const known = new Set(state.links.map(l => l.uid))
  const free: Todo[] = state.todos.filter(t => !known.has(t.uid) && !t.done && !t.repeats && !!t.title)
  const removed: { link: Link; todo: Todo }[] = []
  const room = () => plan.writes.length < MAX_WRITES
  for (const link of state.links) {
    const task = found.get(link)
    const todo = todos.get(link.uid)
    if (!task) {
      if (link.claimed) {
        // The device that began may still be at it, or it has put it into a note that this one does not have yet.
        if (o.now - link.claimed < CLAIM_MS) plan.links.push(link)
        else if (todo && !todo.done) free.push(todo)
      } else if (todo && !todo.done && !link.done) {
        // Changed there in the meantime: then it is still needed, and becomes a new line.
        if (todo.title !== link.title || todo.due !== link.due) free.push(todo)
        else removed.push({ link, todo })
      }
      continue
    }
    const title = titleOf(task.text)
    const here = { path: task.path, line: task.line, text: task.text }
    if (link.off || (gone.has(link.uid) && !link.done)) {
      if (!task.done) plan.links.push({ ...link, ...here, off: true })
      continue
    }
    // It is there, but cannot be read.
    if (!todo && !link.done) { plan.links.push(link); continue }
    // Those that are done are not asked for any more. If one is open again, it is in the list.
    const there = todo ?? { title: link.title, due: link.due, priority: link.priority, done: true, etag: '' }
    const base: Link = { uid: link.uid, id: link.id, ...here, title: link.title, due: link.due, priority: link.priority, done: link.done, ...(link.since && { since: link.since }) }
    const write: { title?: string; due?: string | null; priority?: number; done?: boolean } = {}
    let raw = task.raw
    let again = false
    const both = <T>(mine: T, theirs: T, before: T, send: () => void, take: () => void): T => {
      if (mine === theirs) return mine
      if (mine !== before) { send(); return mine }
      take()
      // It stays as it was until the note really has it.
      return before
    }
    base.title = both(title, there.title, link.title, () => { write.title = title }, () => { if (there.title) raw = withTitle(raw, task.text, there.title); else write.title = title })
    base.due = both(task.due, there.due, link.due, () => { write.due = task.due }, () => { raw = withDue(raw, there.due) })
    base.priority = both<number>(task.priority, there.priority, link.priority, () => { write.priority = task.priority }, () => { raw = withPriority(raw, there.priority as Priority) })
    base.done = both(task.done, there.done, link.done, () => { write.done = task.done }, () => {
      if (!there.done) raw = reopened(raw)
      else if (!task.repeats) raw = ticked(raw, o.day, o.doneDate)
      else {
        const next = nextTask(raw, o.day)
        if (next === null) return
        raw = `${next}\n${ticked(raw, o.day, o.doneDate)}`
        // The next one could not be told from this one, and would be done again and again. So the one in the list goes on as the next.
        again = tasksOf({ path: task.path, text: next })[0]?.due === link.due
      }
    })
    if (again) {
      write.done = false
      base.due = link.due
      if (there.due !== link.due) write.due = link.due
    }
    if (raw !== task.raw) plan.edits.push({ path: task.path, line: task.line, raw: task.raw, next: raw })
    if (base.done) {
      base.since ??= o.day
      if (Date.parse(o.day) - Date.parse(base.since) > KEEP_DAYS * 86_400_000) continue
    } else delete base.since
    if (!Object.keys(write).length) plan.links.push(base)
    else if (room()) { plan.writes.push({ uid: link.uid, id: link.id, kind: 'change', etag: there.etag, ...write }); plan.links.push(base) } else plan.links.push(link)
  }
  // A note that did not load, or a folder that was moved away by mistake, must not empty the list.
  if (removed.length > 5 && removed.length * 3 > state.links.filter(l => !l.done && !l.off).length && !o.sure) { plan.ask = removed.length; plan.links.push(...removed.map(r => r.link)) }
  else for (const { link, todo } of removed) { if (room()) plan.writes.push({ uid: link.uid, id: link.id, kind: 'remove', etag: todo.etag }); else plan.links.push(link) }

  for (const t of o.wanted) {
    if (linked.has(t)) continue
    const title = titleOf(t.text)
    if (!title) continue
    const mine = { path: t.path, line: t.line, text: t.text, title, due: t.due, priority: t.priority as number, done: false }
    // After turning it off and on again, both sides have it already.
    const same = free.findIndex(x => x.title === title && x.due === t.due)
    if (same >= 0) {
      const [x] = free.splice(same, 1)
      plan.links.push({ uid: x!.uid, id: x!.id, ...mine, priority: x!.priority })
    } else if (room()) {
      const uid = o.newUid()
      plan.writes.push({ uid, id: uid + '.ics', kind: 'create', title, due: t.due, priority: t.priority, note: t.path.replace(/\.md$/i, '') })
      plan.links.push({ uid, id: uid + '.ics', ...mine })
    }
  }
  for (const t of free) {
    // It may stand in a note already, without a day.
    const there = o.all.find(x => !linked.has(x) && !x.done && titleOf(x.text) === t.title && (x.due === t.due || !x.due))
    if (there) { linked.add(there); plan.links.push({ uid: t.uid, id: t.id, path: there.path, line: there.line, text: there.text, title: t.title, due: there.due, priority: there.priority, done: false }); continue }
    const line = lineOf(t)
    plan.add.push(line)
    plan.links.push({ uid: t.uid, id: t.id, path: '', line: 0, text: flat(t.title), title: t.title, due: t.due, priority: t.priority, done: false, claimed: o.now })
  }
  return plan
}
