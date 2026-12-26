// @vitest-environment jsdom
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorView } from '@codemirror/view'
import { describe, expect, it } from 'vitest'
import { highlight } from '../src/commands.ts'
import { createState, getText } from '../src/editor.ts'
import { asTasks, partAt, scratchPath, titleOf, without } from '../src/scratch.ts'

Range.prototype.getClientRects = () => [] as unknown as DOMRectList

/** "[" and "]" stand for the selection, "|" for the cursor. Answers in the same way. */
function run(marked: string, times = 1) {
  const cursor = marked.indexOf('|')
  const [from, to] = cursor >= 0 ? [cursor, cursor] : [marked.indexOf('['), marked.indexOf(']') - 1]
  const text = marked.replace(cursor >= 0 ? '|' : /[[\]]/g, '')
  const view = new EditorView({ state: createState(text, () => {}, () => {}).update({ selection: { anchor: from, head: to } }).state })
  ensureSyntaxTree(view.state, text.length, 5000)
  for (let i = 0; i < times; i++) highlight(view)
  const { from: a, to: b } = view.state.selection.main
  const out = getText(view.state)
  view.destroy()
  return a === b ? out.slice(0, a) + '|' + out.slice(a) : out.slice(0, a) + '[' + out.slice(a, b) + ']' + out.slice(b)
}

describe('highlighting', () => {
  it('marks the selection, and takes it back', () => {
    expect(run('Water [boils at 100] degrees')).toBe('Water [==boils at 100==] degrees')
    expect(run('Water [boils at 100] degrees', 2)).toBe('Water [boils at 100] degrees')
  })
  it('takes the word at the cursor', () => {
    expect(run('Water bo|ils')).toBe('Water ==bo|ils==')
    expect(run('Water bo|ils', 2)).toBe('Water bo|ils')
    expect(run('Water |')).toBe('Water ==|==')
  })
  it('leaves spaces at the edge outside', () => expect(run('a[ b ]c').replace(/[[\]]/g, '')).toBe('a ==b== c'))
  it('gives every line its own, after the signs of lists and headings', () => {
    expect(run('[# Title\n\n- one\n- [ ] two\n> three]'.replace('[ ]', '( )')).replace(/[[\]]/g, '')).toBe('# ==Title==\n\n- ==one==\n- ==( ) two==\n> ==three==')
    const view = new EditorView({ state: createState('- [ ] two\n1. three', () => {}, () => {}).update({ selection: { anchor: 0, head: 18 } }).state })
    highlight(view)
    expect(getText(view.state)).toBe('- [ ] ==two==\n1. ==three==')
    highlight(view)
    expect(getText(view.state)).toBe('- [ ] two\n1. three')
    view.destroy()
  })
  it('joins what was highlighted before', () => expect(run('[a ==b== c]')).toBe('[==a b c==]'))
  it('leaves code alone', () => {
    expect(run('[```\na = b\n```]')).toBe('[```\na = b\n```]')
    expect(run('if a == b and c == d|')).toBe('if a == b and c == ==d|==')
  })
  it('keeps the line ends of Windows', () => {
    // The editor counts a line end as one letter.
    const view = new EditorView({ state: createState('one\r\ntwo\r\n', () => {}, () => {}).update({ selection: { anchor: 0, head: 7 } }).state })
    highlight(view)
    expect(getText(view.state)).toBe('==one==\r\n==two==\r\n')
    view.destroy()
  })
})

describe('scratchpad', () => {
  const text = 'Call the dentist\n\n- milk\n- bread\n\nIdea: a map of all servers\nwith colors\n'
  it('finds the block at the cursor', () => {
    expect(partAt(text, 3, 3)?.text).toBe('Call the dentist')
    expect(partAt(text, 22, 22)?.text).toBe('- milk\n- bread')
    // The cursor on the empty line below what was just written.
    expect(partAt(text, text.length, text.length)?.text).toBe('Idea: a map of all servers\nwith colors')
    expect(partAt('\n\n', 1, 1)).toBeNull()
    expect(partAt('', 0, 0)).toBeNull()
  })
  it('takes the selection as it is', () => expect(partAt(text, 5, 16)).toEqual({ from: 5, to: 16, text: 'the dentist' }))
  it('takes a part out without leaving a hole', () => {
    expect(without(text, partAt(text, 22, 22)!)).toBe('Call the dentist\n\nIdea: a map of all servers\nwith colors\n')
    expect(without(text, partAt(text, 3, 3)!)).toBe('- milk\n- bread\n\nIdea: a map of all servers\nwith colors\n')
    expect(without('one\n', partAt('one\n', 0, 0)!)).toBe('')
    expect(without('buy red apples now', { from: 4, to: 14, text: 'red apples' })).toBe('buy now')
    expect(without('a\r\n\r\nb\r\n\r\nc\r\n', partAt('a\r\n\r\nb\r\n\r\nc\r\n', 5, 5)!)).toBe('a\r\n\r\nc\r\n')
  })
  it('makes a task of every line', () => expect(asTasks('- milk\n1. bread\n\n- [ ] eggs 📅 2026-12-30\n> # plain')).toEqual(['- [ ] milk', '- [ ] bread', '- [ ] eggs 📅 2026-12-30', '- [ ] plain']))
  it('names a note after its first line', () => {
    expect(titleOf('\n## Plan for [[Server|the server]]: **new** disk?\nmore')).toBe('Plan for the server new disk')
    expect(titleOf('A very long first line that goes on and on and does not stop where it should')).toBe('A very long first line that goes on and on and does not stop')
    expect(titleOf('   ')).toBe('')
  })
  it('knows its note', () => {
    expect(scratchPath('')).toBe('Scratchpad.md')
    expect(scratchPath('/Inbox/Pad.md')).toBe('Inbox/Pad.md')
  })
})
