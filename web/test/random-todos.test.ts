import { openTasks, replaceLine, tasksOf, ticked, withPriority } from '../src/tasks/tasks.ts'
import { planTodos, titleOf, withDue, type Todo, type TodoState } from '../src/tasks/todos.ts'
import { bad, random } from './dice.ts'

const DAY = '2027-01-10'
const FORM = ['Milch', '**Fett** kaufen', 'siehe [[Notiz|dort]]', 'Brot #haus', '`code` prüfen', '[Seite](https://example.org) lesen', 'Ä 😀', '2 < 3']
const day = (n: number) => `2027-01-${String(5 + n).padStart(2, '0')}`

// Notes and the list of tasks on the server, changed at the same time. In the end both say the same, and no task is gone or there twice.
random('tasks here and in Nextcloud', 200, d => {
  const nl = d.of(['\n', '\r\n'])
  const notes = new Map<string, string>()
  const server = new Map<string, Todo>()
  const log: string[] = []
  let state: Pick<TodoState, 'version' | 'links'> = { version: 0, links: [] }
  let n = 0, uid = 0, now = 1_000_000
  const line = () => `- [ ] ${d.of(FORM)} ${++n}${d.chance(0.3) ? ' ⏫' : ''}${d.chance(0.8) ? ` 📅 ${day(d.below(20))}` : ''}${d.chance(0.15) ? ' 🔁 every week' : ''}${d.chance(0.1) ? ` ^id${n}` : ''}`
  for (const p of ['A.md', 'F/B.md']) notes.set(p, ['# Titel', '', ...Array.from({ length: d.below(5) }, line), 'Text'].join(nl) + nl)
  const every = () => [...notes].flatMap(([path, text]) => tasksOf({ path, text }))
  const sync = () => {
    const list = [...notes].map(([path, text]) => ({ path, text })), g = openTasks(list, DAY)
    const plan = planTodos({ ...state, todos: [...server.values()].filter(t => !t.done || state.links.some(l => l.uid === t.uid && !l.done)).map(t => ({ ...t })), gone: state.links.filter(l => !l.done && !l.off && !server.has(l.uid)).map(l => l.uid) }, { all: list.flatMap(tasksOf), wanted: [...g.overdue, ...g.today, ...g.later], day: DAY, now: now += 60_000, newUid: () => `u${++uid}`, sure: true })
    for (const w of plan.writes) {
      if (w.kind === 'create') server.set(w.uid, { uid: w.uid, id: w.id, etag: '1', title: w.title, due: w.due, priority: w.priority, done: false, repeats: false })
      else if (w.kind === 'remove') server.delete(w.uid)
      else { const t = server.get(w.uid)!; const { title = t.title, due = t.due, priority = t.priority, done = t.done } = w as Partial<Todo>; server.set(w.uid, { ...t, title, due, priority, done }) }
    }
    for (const e of plan.edits) { const next = replaceLine(notes.get(e.path)!, e.line, e.raw, e.next.replaceAll('\n', nl)); if (next === null) bad('line not found', { e, log }); notes.set(e.path, next!) }
    if (plan.add.length) notes.set('Inbox.md', (notes.get('Inbox.md') ?? '') + plan.add.map(x => x + nl).join(''))
    state = { version: state.version + 1, links: plan.links }
    return plan.writes.length + plan.edits.length + plan.add.length
  }
  /** Every number stands for one task. A repeated one has more than one line. */
  const numbers = (list: string[]) => list.flatMap(x => /(?<![\d-])(\d+)(?!\S*:)/.exec(x.replace('2 < 3', ''))?.[1] ?? []).sort()
  const deleted = new Set<string>()
  for (let i = 0; i < 14; i++) {
    const tasks = every(), t = tasks.length ? d.of(tasks) : null, op = d.below(11)
    const change = (next: string) => { log.push(`here: ${t!.raw} -> ${next}`); notes.set(t!.path, replaceLine(notes.get(t!.path)!, t!.line, t!.raw, next.replaceAll('\n', nl))!) }
    const open = [...server.values()].filter(x => !x.done), s = open.length ? d.of(open) : null
    if (op === 0) { const p = d.of([...notes.keys()]); const x = line(); log.push('new here ' + x); notes.set(p, d.chance(0.5) ? x + nl + notes.get(p)! : notes.get(p)! + x + nl) }
    else if (op === 1 && t) change(withDue(t.raw, d.chance(0.8) ? day(d.below(20)) : null))
    else if (op === 2 && t) change(t.raw.replace(/(Milch|kaufen|lesen|prüfen)/, '$1 heute'))
    else if (op === 3 && t && !t.done && !t.repeats) change(ticked(t.raw, DAY))
    else if (op === 4 && t) change(withPriority(t.raw, d.below(6) as 0))
    else if (op === 5 && t && !t.repeats) { log.push('deleted here ' + t.raw); for (const x of numbers([t.raw])) deleted.add(x); const l = notes.get(t.path)!.split(nl); l.splice(l.indexOf(t.raw), 1); notes.set(t.path, l.join(nl)) }
    else if (op === 6) { const id = `n${++n}`; log.push('new there ' + n); server.set(id, { uid: id, id: id + '.ics', etag: '1', title: `Dort ${n}`, due: d.chance(0.7) ? day(d.below(20)) : null, priority: d.below(6), done: false, repeats: false }) }
    else if (op === 7 && s) { const title = d.of([s.title + ' neu', s.title.replace('Milch', 'Rahm')]); log.push(`there: ${s.title} -> ${title}`); s.title = title }
    else if (op === 8 && s) { s.due = day(d.below(20)); log.push(`there: ${s.title} on ${s.due}`) }
    else if (op === 9 && s) { log.push(`there: ${s.title} done`); s.done = true }
    else { log.push('synced'); sync(); /* What came into a note is only sure with the next look. */ sync() }
  }
  let left = 0
  for (let i = 0; i < 6; i++) left = sync()
  if (left) bad('never at rest', { log, notes: [...notes], server: [...server.values()] })
  const g = openTasks([...notes].map(([path, text]) => ({ path, text })), DAY)
  const here = [...g.overdue, ...g.today, ...g.later].map(t => `${titleOf(t.text)} ${t.due} ${t.priority}`).sort()
  const there = [...server.values()].filter(t => !t.done && t.due).map(t => `${t.title} ${t.due} ${t.priority}`).sort()
  if (here.join('\n') !== there.join('\n')) bad('not the same', { log, here, there, notes: [...notes] })
  const lines = every().map(t => t.raw)
  const all = new Set(numbers(lines))
  for (let i = 1; i <= n; i++) if (!all.has(String(i)) && !deleted.has(String(i)) && !log.some(l => l.startsWith(`there: Dort ${i} `) && l.endsWith(' done'))) bad('a task is gone', { i, log, notes: [...notes] })
  for (const p of notes.values()) if (nl === '\r\n' && /[^\r]\n/.test(p)) bad('line ends', { p })
})
