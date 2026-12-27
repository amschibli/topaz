import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { readBlocks } from '../src/plugins/blocks.ts'
import { runs } from '../src/plugins/plugins.ts'

it('starts only plugins that have code', () => {
  const example = (name: string) => ({ code: readFileSync(new URL(`../../examples/plugins/${name}.js`, import.meta.url), 'utf8') })
  expect(['catppuccin', 'sort-list', 'note-statistics'].map(name => runs(example(name)))).toEqual([false, true, true])
})

it('takes over only what a panel can show', () => {
  expect(readBlocks('text')).toEqual([])
  expect(readBlocks(['Hello', null, 5, {}, { html: '<b>x</b>' }, { button: 'No function' }])).toEqual([{ kind: 'text', text: 'Hello' }])
  expect(readBlocks([{ heading: { a: 1 } }, { list: ['a', 1, {}] }, { table: [['a', 2], 'x'], head: ['A'] }, { progress: 7 }, { progress: NaN, label: 'L' }])).toEqual([
    { kind: 'heading', text: '' }, { kind: 'list', items: ['a', '1', ''] }, { kind: 'table', head: ['A'], rows: [['a', '2'], []] },
    { kind: 'progress', label: '', value: 1 }, { kind: 'progress', label: 'L', value: 0 },
  ])
  expect(readBlocks([{ button: 'Go', run: 0, main: true }, { input: 'a', large: true }, { select: 's', options: ['x'], value: 'x' }])).toEqual([
    { kind: 'button', label: 'Go', main: true, run: 0 }, { kind: 'area', name: 'a', label: 'a', value: '' }, { kind: 'select', name: 's', label: 's', value: 'x', options: ['x'] },
  ])
  expect(readBlocks(Array(2000).fill('x'))).toHaveLength(500)
})
