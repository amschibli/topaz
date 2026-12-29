import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { addCard, changeCard, isBoard, moveCard, NEW_BOARD, readBoard, removeCard } from '../src/tasks/board.ts'
import { arrange, openTasks, replaceLine, tasksOf, ticked, withPriority, type Grouping, type Order } from '../src/tasks/tasks.ts'

const fixture = (name: string) => readFileSync(new URL(`../../server/fixtures/vault/Projects/${name}.md`, import.meta.url), 'utf8')

describe('tasks', () => {
  const note = { path: 'Projects/To do.md', text: fixture('To do') }
  it('finds tasks with their dates, not in code', () => {
    expect(tasksOf(note).map(t => [t.text, t.due, t.done, t.repeats])).toEqual([
      ['Repot the basil', '2026-01-10', false, false], ['Order bulbs, see [[Garden]]', '2099-04-01', false, false],
      ['Water the plants', '2026-02-01', false, true], ['Sharpen the shears', null, false, false], ['Clean the pots', null, true, false],
    ])
    const one = (text: string) => tasksOf({ path: 'a.md', text }).map(t => [t.text, t.due, t.done])
    expect(one('> 1. [ ] a [due:: 2026-05-01] ^id')).toEqual([['a', '2026-05-01', false]])
    expect(one('* [-] dropped @{2026-05-01}')).toEqual([['dropped', '2026-05-01', true]])
    expect(one('- [ ] \n- [link](x)\n[ ] no')).toEqual([])
  })
  it('groups by date and leaves out templates', () => {
    const g = openTasks([note, { path: 'Templates/Day.md', text: '- [ ] plan' }], '2026-02-01')
    expect(Object.values(g).map(l => l.map(t => t.text.split(' ')[0]))).toEqual([['Repot'], ['Water'], ['Order'], ['Sharpen'], []])
  })
  it('reads and changes priorities, in the format of the line', () => {
    const of = (text: string) => tasksOf({ path: 'a.md', text })[0]!
    expect(['a 🔺', 'a ⏫ 📅 2026-01-01', 'a 🔼', 'a', 'a 🔽', 'a ⏬️', 'a [priority:: High]'].map(x => of('- [ ] ' + x).priority)).toEqual([0, 1, 2, 3, 4, 5, 1])
    expect(withPriority('- [ ] a 📅 2026-01-01 ^id', 1)).toBe('- [ ] a ⏫ 📅 2026-01-01 ^id')
    expect(withPriority('- [ ] a ⏫ 📅 2026-01-01', 4)).toBe('- [ ] a 🔽 📅 2026-01-01')
    expect(withPriority('- [ ] a 📅 2026-01-01 ⏬️', 3)).toBe('- [ ] a 📅 2026-01-01')
    expect(withPriority('  - [ ] a #x ^id', 0)).toBe('  - [ ] a #x 🔺 ^id')
    expect(withPriority('- [ ] a 🔁 every week 📅 2026-01-01', 2)).toBe('- [ ] a 🔼 🔁 every week 📅 2026-01-01')
    expect(withPriority('- [ ] a [due:: 2026-01-01]', 1)).toBe('- [ ] a [priority:: high] [due:: 2026-01-01]')
    expect(withPriority('- [ ] a [priority:: low] [due:: 2026-01-01]', 3)).toBe('- [ ] a [due:: 2026-01-01]')
    // Only the priority changes, so taking it back gives the same line.
    for (const raw of ['- [ ] a', '- [ ] see [[B]] 📅 2026-01-01', '* [ ] a [due:: 2026-01-01] ^x']) expect(withPriority(withPriority(raw, 1), 3)).toBe(raw)
  })
  it('sorts tasks into groups', () => {
    const notes = [
      { path: 'B/two.md', text: '- [ ] z late 📅 2026-03-20\n- [ ] b tomorrow 📅 2026-03-02\n- [ ] a free #Home\n- [ ] c today 📅 2026-03-01' },
      { path: 'one.md', text: '- [ ] d today ⏫ 📅 2026-03-01 #home/garden\n- [ ] e old 📅 2026-02-01\n- [ ] f soon 🔽 📅 2026-03-08\n- [ ] g #home 🔺\n- [ ] h issue #12' },
    ]
    const run = (by: Grouping, order: Order) => arrange(openTasks(notes, '2026-03-01'), '2026-03-01', by, order).map(g => `${g.key}: ${g.tasks.map(x => x.text[0]).join('')}`)
    expect(run('date', 'date')).toEqual(['overdue: e', 'today: dc', 'tomorrow: b', 'week: f', 'later: z', ': gah'])
    expect(run('date', 'name')[1]).toBe('today: cd')
    expect(run('priority', 'date')).toEqual(['0: g', '1: d', '3: ecbzah', '4: f'])
    expect(run('note', 'priority')).toEqual(['B/two.md: cbza', 'one.md: gdehf'])
    expect(run('folder', 'name')).toEqual([': defgh', 'B: abcz'])
    expect(run('tag', 'date')).toEqual(['home: ga', 'home/garden: d', ': ecbfzh'])
  })
  it('ticks like the plugin', () => {
    expect(ticked('- [ ] a', '2026-12-25')).toBe('- [x] a')
    expect(ticked('  > * [/] a [ ] 📅 2026-12-24 ^id', '2026-12-25')).toBe('  > * [x] a [ ] 📅 2026-12-24 ✅ 2026-12-25 ^id')
  })
  it('finds a line again after changes, and gives up if unsure', () => {
    expect(replaceLine('a\r\n- [ ] x\r\nb', 1, '- [ ] x', '- [x] x')).toBe('a\r\n- [x] x\r\nb')
    expect(replaceLine('new\na\n- [ ] x\n', 1, '- [ ] x', '- [x] x')).toBe('new\na\n- [x] x\n')
    expect(replaceLine('new\n- [ ] x\nq\n- [ ] x', 0, '- [ ] x', 'y')).toBeNull()
    expect(replaceLine('gone', 0, '- [ ] x', 'y')).toBeNull()
    expect(replaceLine('\uFEFF- [ ] x', 0, '- [ ] x', '- [x] x')).toBe('\uFEFF- [x] x')
  })
})

describe('boards', () => {
  const text = fixture('Board')
  const show = (t: string) => readBoard(t).map(l => `${l.title}: ${l.cards.map(c => (c.done ? 'x ' : '') + c.text.replace('\n', '/')).join(', ')}`)
  const ref = (t: string, lane: number, index: number) => ({ lane, index, text: readBoard(t)[lane]!.cards[index]!.text })
  it('reads lists and cards, without archive and settings', () => {
    expect(isBoard(text)).toBe(true)
    expect(isBoard('kanban-plugin: board')).toBe(false)
    expect(show(text)).toEqual(['Ideas: Build a **raised bed**, Rain barrel/see [[Garden]]', 'Doing: Compost', 'Done: x Buy gloves'])
  })
  it('moves cards and marks them as done', () => {
    let t = moveCard(text, ref(text, 0, 1), 2, 0)
    expect(show(t)).toEqual(['Ideas: Build a **raised bed**', 'Doing: Compost', 'Done: x Rain barrel/see [[Garden]], x Buy gloves'])
    t = moveCard(t, ref(t, 2, 0), 0, Infinity)
    expect(t).toBe(text)
    expect(show(moveCard(text, ref(text, 0, 0), 0, 2))[0]).toBe('Ideas: Rain barrel/see [[Garden]], Build a **raised bed**')
    expect(show(moveCard(text, ref(text, 0, 1), 0, 0))[0]).toBe('Ideas: Rain barrel/see [[Garden]], Build a **raised bed**')
    expect(moveCard(text, ref(text, 0, 0), 0, 1)).toBe(text)
  })
  it('adds, changes and removes cards, and leaves the rest alone', () => {
    const added = addCard(text, 1, 'New\nsecond line')
    expect(added.split('\n').filter(l => !text.split('\n').includes(l))).toEqual(['- [ ] New', '\tsecond line'])
    expect(removeCard(added, ref(added, 1, 1))).toBe(text)
    expect(changeCard(text, ref(text, 2, 0), 'Buy boots')).toBe(text.replace('gloves', 'boots'))
    expect(addCard(text, 1, '  ')).toBe(text)
    let t = addCard(addCard(NEW_BOARD, 0, 'a'), 2, 'b')
    expect(show(t)).toEqual(['To do: a', 'Doing: ', 'Done: x b'])
    t = moveCard(t, ref(t, 0, 0), 1, Infinity)
    expect(show(t)).toEqual(['To do: ', 'Doing: a', 'Done: x b'])
    const crlf = text.replaceAll('\n', '\r\n')
    expect(moveCard(crlf, ref(crlf, 0, 0), 1, 0).replaceAll('\r\n', '')).not.toContain('\n')
  })
  it('notices that the board has changed', () => {
    expect(() => removeCard(text, { lane: 0, index: 0, text: 'other' })).toThrow(/just changed/)
    expect(() => moveCard(text, ref(text, 0, 0), 9, 0)).toThrow(/just changed/)
  })
})
it('knows where a block of code ends', () => {
  expect(tasksOf({ path: 'a.md', text: '```\n- [ ] in code\n```js\n- [ ] still in code\n```\n- [ ] real' }).map(t => t.text)).toEqual(['real'])
})
