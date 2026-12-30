import { describe, expect, it } from 'vitest'
import { openTasks, tasksOf } from '../src/tasks/tasks.ts'
import { planTodos, sameIn, titleOf, withDue, withTitle, type Plan, type Todo, type TodoState } from '../src/tasks/todos.ts'

const DAY = '2026-12-26'
it('does not add a task again if the groups are older than the notes', () => {
  const note = () => ({ path: 'A.md', text: '- [ ] Call Anna 📅 2026-12-30\n- [ ] Buy milk 📅 2026-12-31' })
  const links = tasksOf(note()).slice(0, 1).map(t => ({ uid: 'u1', id: 'u1', path: t.path, line: t.line, text: t.text, title: titleOf(t.text), due: t.due, priority: t.priority as number, done: false }))
  const todos: Todo[] = links.map(l => ({ uid: l.uid, id: l.id, etag: '1', title: l.title, due: l.due, priority: l.priority, done: false, repeats: false }))
  const before = openTasks([note()], DAY).later
  const all = tasksOf(note())
  const plan = planTodos({ version: 1, links, todos, gone: [] } as never, { all, wanted: sameIn(all, before), day: DAY, now: 1, newUid: () => 'new' })
  expect(plan.writes.map(w => w.kind === 'create' && w.title)).toEqual(['Buy milk'])
})
/** Notes and a list of Nextcloud, as the server and other programs would treat them. */
class Two {
  notes = new Map<string, string>()
  todos = new Map<string, Todo>()
  links: TodoState['links'] = []
  now = 1_000_000_000
  #n = 0
  constructor(notes: Record<string, string>) { for (const [p, t] of Object.entries(notes)) this.notes.set(p, t) }
  plan(sure = false): Plan {
    const notes = [...this.notes].map(([path, text]) => ({ path, text }))
    const g = openTasks(notes, DAY)
    return planTodos({ version: 1, links: this.links, todos: [...this.todos.values()].filter(t => !t.done || this.links.some(l => l.uid === t.uid && !l.done)), gone: this.links.filter(l => !l.done && !l.off && !this.todos.has(l.uid)).map(l => l.uid) },
      { all: notes.flatMap(tasksOf), wanted: [...g.overdue, ...g.today, ...g.later], day: DAY, now: this.now, newUid: () => `u${++this.#n}`, sure })
  }
  /** One look, with everything that follows. */
  step(sure = false): Plan {
    const p = this.plan(sure)
    this.links = p.links
    for (const w of p.writes) {
      if (w.kind === 'remove') this.todos.delete(w.uid)
      else if (w.kind === 'create') this.todos.set(w.uid, { uid: w.uid, id: w.id, etag: '1', title: w.title, due: w.due, priority: w.priority, done: false, repeats: false })
      else { const { title, due, priority, done } = w; this.todos.set(w.uid, { ...this.todos.get(w.uid)!, ...(title !== undefined && { title }), ...(due !== undefined && { due }), ...(priority !== undefined && { priority }), ...(done !== undefined && { done }) }) }
    }
    for (const e of p.edits) this.notes.set(e.path, this.notes.get(e.path)!.replace(e.raw, () => e.next))
    if (p.add.length) this.notes.set('Daily.md', [this.notes.get('Daily.md'), ...p.add].filter(Boolean).join('\n'))
    return p
  }
  /** Until nothing changes any more. It has to come to rest. */
  settle() { for (let i = 0; i < 5; i++) { const p = this.step(); if (!p.writes.length && !p.edits.length && !p.add.length) return } throw new Error('It goes on and on') }
  change(title: string, c: Partial<Todo>) { const t = [...this.todos.values()].find(x => x.title === title && !x.done)!; this.todos.set(t.uid, { ...t, ...c }) }
  list() { return [...this.todos.values()].map(t => `${t.done ? 'x' : ' '} ${t.title} ${t.due ?? '-'} ${t.priority}`) }
  type(path: string, from: string, to: string) { this.notes.set(path, this.notes.get(path)!.replace(from, to)) }
}

it('a repeating task that is done in the list does not fill the note', () => {
  // Without a day, and with one that was moved in the list so that the next one has the old day.
  for (const [line, change] of [['- [ ] Fegen 🔁 every week', {}], ['- [ ] Fegen 🔁 every week 📅 2026-12-29', { due: '2026-12-22' }]] as const) {
    const two = new Two({ 'A.md': '- [ ] Fegen 🔁 every week 📅 2026-12-29' })
    two.settle()
    two.notes.set('A.md', line)
    two.settle()
    two.change('Fegen', { ...change, done: true })
    two.settle()
    expect(two.notes.get('A.md')!.match(/\[x\]/g)).toHaveLength(1)
    expect(two.notes.get('A.md')!.match(/\[ \]/g)).toHaveLength(1)
    expect(two.list().filter(l => l.startsWith(' '))).toHaveLength(1)
  }
})

describe('from notes to the list', () => {
  it('takes tasks with a day, and nothing else', () => {
    const w = new Two({ 'a.md': '- [ ] **Call** [[Ana Meier|Ana]] ⏫ 📅 2026-12-28\n- [ ] no day\n- [x] old 📅 2026-12-01\n- [ ] late 📅 2026-12-01', 'Templates/t.md': '- [ ] template 📅 2026-12-28' })
    w.settle()
    expect(w.list().sort()).toEqual(['  Call Ana 2026-12-28 1', '  late 2026-12-01 3'])
  })
  it('follows every change in a note', () => {
    const w = new Two({ 'a.md': '- [ ] Buy milk 📅 2026-12-28\n- [ ] Second 📅 2026-12-28' })
    w.settle()
    w.type('a.md', 'Buy milk 📅 2026-12-28', 'Buy milk and bread 🔼 📅 2026-12-29')
    w.settle()
    expect(w.list()).toEqual(['  Buy milk and bread 2026-12-29 2', '  Second 2026-12-28 3'])
    // Moved to another note.
    w.notes.set('b.md', '# B\n\n- [ ] Second 📅 2026-12-28'); w.type('a.md', '\n- [ ] Second 📅 2026-12-28', '')
    w.settle()
    expect([w.list().length, w.links.map(l => l.path).sort()]).toEqual([2, ['a.md', 'b.md']])
    w.type('b.md', '[ ] Second 📅 2026-12-28', '[x] Second 📅 2026-12-28 ✅ 2026-12-26')
    w.settle()
    expect(w.list()[1]).toBe('x Second 2026-12-28 3')
    // And open again, the same one.
    w.type('b.md', '[x] Second 📅 2026-12-28 ✅ 2026-12-26', '[ ] Second 📅 2026-12-28')
    w.settle()
    expect(w.list()).toEqual(['  Buy milk and bread 2026-12-29 2', '  Second 2026-12-28 3'])
    w.notes.set('b.md', '')
    w.settle()
    expect(w.list()).toEqual(['  Buy milk and bread 2026-12-29 2'])
  })
  it('makes a new one for the next time of a repeating task', () => {
    const w = new Two({ 'a.md': '- [ ] Water 🔁 every week 📅 2026-12-26' })
    w.settle()
    w.notes.set('a.md', '- [ ] Water 🔁 every week 📅 2027-01-02\n- [x] Water 🔁 every week 📅 2026-12-26 ✅ 2026-12-26')
    w.settle()
    expect(w.list()).toEqual(['x Water 2026-12-26 3', '  Water 2027-01-02 3'])
  })
  it('asks before it removes many', () => {
    const w = new Two({ 'a.md': Array.from({ length: 8 }, (_, i) => `- [ ] Task ${i} 📅 2026-12-28`).join('\n'), 'b.md': '- [ ] Other 📅 2026-12-28' })
    w.settle()
    w.notes.delete('a.md')
    expect([w.step().ask, w.todos.size, w.links.length]).toEqual([8, 9, 9])
    expect([w.step(true).ask, w.todos.size, w.links.length]).toEqual([0, 1, 1])
  })
})

describe('from the list to notes', () => {
  it('takes over what was changed there', () => {
    const w = new Two({ 'a.md': '> - [ ] Call [[Ana Meier|Ana]] about **money** #work 📅 2026-12-28 ^id1\n- [ ] Second [due:: 2026-12-28]' })
    w.settle()
    w.change('Call Ana about money #work', { title: 'Call Ana tomorrow about money #work', due: '2026-12-27', priority: 1 })
    w.change('Second', { done: true })
    w.settle()
    expect(w.notes.get('a.md')).toBe('> - [ ] Call [[Ana Meier|Ana]] tomorrow about **money** #work ⏫ 📅 2026-12-27 ^id1\n- [x] Second [due:: 2026-12-28]')
    w.change('Call Ana tomorrow about money #work', { due: null })
    w.settle()
    expect(w.notes.get('a.md')!.split('\n')[0]).toBe('> - [ ] Call [[Ana Meier|Ana]] tomorrow about **money** #work ⏫ ^id1')
    // Without a day it stays linked.
    w.change('Call Ana tomorrow about money #work', { done: true })
    w.settle()
    expect(w.notes.get('a.md')).toMatch(/^> - \[x\] Call/)
  })
  it('ticks a repeating task as in the note, with the next one', () => {
    const w = new Two({ 'a.md': '- [ ] Water 🔁 every week 📅 2026-12-26' })
    w.settle()
    w.change('Water', { done: true })
    w.settle()
    expect(w.notes.get('a.md')).toBe('- [ ] Water 🔁 every week 📅 2027-01-02\n- [x] Water 🔁 every week 📅 2026-12-26 ✅ 2026-12-26')
    expect(w.list()).toEqual(['x Water 2026-12-26 3', '  Water 2027-01-02 3'])
  })
  it('adds new ones once, also if two devices look or the app closes in between', () => {
    const w = new Two({ 'a.md': 'x' })
    w.todos.set('p1', { uid: 'p1', id: 'p1.ics', etag: '1', title: 'From the phone', due: '2026-12-30', priority: 0, done: false, repeats: false })
    w.todos.set('p2', { uid: 'p2', id: 'p2.ics', etag: '1', title: 'Every day', due: '2026-12-30', priority: 3, done: false, repeats: true })
    const first = w.plan()
    expect(first.add).toEqual(['- [ ] From the phone 🔺 📅 2026-12-30'])
    // It is claimed, but the note did not arrive. Another device waits a while before it adds it.
    w.links = first.links
    expect([w.step().add, w.todos.size]).toEqual([[], 2])
    w.now += 11 * 60_000
    w.settle()
    expect([w.notes.get('Daily.md'), w.todos.size, w.links.length]).toEqual(['- [ ] From the phone 🔺 📅 2026-12-30', 2, 1])
  })
  it('leaves the note alone when a task is deleted there', () => {
    const w = new Two({ 'a.md': '- [ ] Keep me 📅 2026-12-28' })
    w.settle()
    w.todos.clear()
    w.settle()
    expect([w.notes.get('a.md'), w.todos.size, w.links[0]!.off]).toEqual(['- [ ] Keep me 📅 2026-12-28', 0, true])
  })
  it('lets the note win if both changed the same, and takes the rest from there', () => {
    const w = new Two({ 'a.md': '- [ ] Plan the trip 📅 2026-12-28' })
    w.settle()
    w.type('a.md', '2026-12-28', '2026-12-29')
    w.change('Plan the trip', { due: '2026-12-30', title: 'Plan the long trip' })
    w.settle()
    expect([w.notes.get('a.md'), w.list()]).toEqual(['- [ ] Plan the long trip 📅 2026-12-29', ['  Plan the long trip 2026-12-29 3']])
  })
  it('keeps what was changed there when its line is deleted here', () => {
    const w = new Two({ 'a.md': '- [ ] Old text 📅 2026-12-28' })
    w.settle()
    w.change('Old text', { title: 'Still important' })
    w.notes.set('a.md', '')
    w.settle()
    expect([w.notes.get('Daily.md'), w.todos.size]).toEqual(['- [ ] Still important 📅 2026-12-28', 1])
  })
  it('does not double anything after it was off for a while', () => {
    const w = new Two({ 'a.md': '- [ ] One 📅 2026-12-28\n- [ ] Two' })
    w.settle()
    w.todos.set('p', { uid: 'p', id: 'p.ics', etag: '1', title: 'Two', due: null, priority: 3, done: false, repeats: false })
    w.links = []
    w.settle()
    expect([w.todos.size, w.notes.size, w.links.length]).toEqual([2, 1, 2])
  })
  it('touches nothing if a task there cannot be read', () => {
    const w = new Two({ 'a.md': '- [ ] One 📅 2026-12-28' })
    w.settle()
    const p = planTodos({ version: 1, links: w.links, todos: [], gone: [] }, { all: tasksOf({ path: 'a.md', text: w.notes.get('a.md')! }), wanted: [], day: DAY, now: 0, newUid: () => 'x' })
    expect([p.writes, p.edits, p.links]).toEqual([[], [], w.links])
  })
})

it('changes a line without breaking what else is in it', () => {
  expect(titleOf('Do 🆔 abc123 ⛔ x1, y2 it')).toBe('Do it')
  expect(withTitle('- [ ] A [l](https://x.example/a_b) `c` 🆔 q1 🔁 every day ➕ 2026-01-01 📅 2026-02-02 ^z', 'A [l](https://x.example/a_b) `c` 🆔 q1', 'B l and c')).toBe('- [ ] B [l](https://x.example/a_b) and `c` 🆔 q1 🔁 every day ➕ 2026-01-01 📅 2026-02-02 ^z')
  expect([withDue('- [ ] a ^b1', '2026-01-01'), withDue('- [ ] a [priority:: high]', '2026-01-01'), withDue('- [ ] a @{2026-01-01}', '2026-02-02'), withDue('- [ ] a [due:: 2026-01-01] b', null)]).toEqual(['- [ ] a 📅 2026-01-01 ^b1', '- [ ] a [priority:: high] [due:: 2026-01-01]', '- [ ] a @{2026-02-02}', '- [ ] a b'])
})
