import { describe, expect, it } from 'vitest'
import { inputText, toolNamed, toolsFor, type McpServer } from '../src/own/mcp.ts'
import { asBlock, placed, questionsOf, spotAt, taskIn, valuesFor } from '../src/own/ownTools.ts'

describe('own tools', () => {
  it('reads what a tool asks for', () => {
    expect(questionsOf('Host\n\n  Port = 22 \nEnvironment: test | live | test\nDetails...\nWhy…\nhost\nURL: with a colon\nA=b=c')).toEqual([
      { name: 'Host', kind: 'line', options: [], preset: '' },
      { name: 'Port', kind: 'line', options: [], preset: '22' },
      { name: 'Environment', kind: 'choice', options: ['test', 'live'], preset: 'test' },
      { name: 'Details', kind: 'text', options: [], preset: '' },
      { name: 'Why', kind: 'text', options: [], preset: '' },
      { name: 'URL: with a colon', kind: 'line', options: [], preset: '' },
      { name: 'A', kind: 'line', options: [], preset: 'b=c' },
    ])
    expect(questionsOf(' \n')).toEqual([])
  })
  it('fills in what is known', () => {
    const q = questionsOf('Host\nPort = 22\nEnvironment: test | live')
    expect(valuesFor(q, { host: 'web1' }, { host: 'other', port: '80', environment: 'gone' })).toEqual({ Host: 'web1', Port: '80', Environment: 'test' })
    expect(valuesFor(q)).toEqual({ Host: '', Port: '22', Environment: 'test' })
  })
  it('keeps the shape of output', () => {
    expect(asBlock({ text: 'one line', markdown: false })).toBe('one line')
    expect(asBlock({ text: 'a  1\nb  2', markdown: false })).toBe('```\na  1\nb  2\n```')
    expect(asBlock({ text: 'a\n```\nb', markdown: false })).toBe('````\na\n```\nb\n````')
    expect(asBlock({ text: '# A\n\nb', markdown: true })).toBe('# A\n\nb')
  })
  it('makes a task of what is one', () => {
    expect(taskIn({ title: 'Host', text: 'All bad\n\n- [ ] Look at it\n- [x] done\n  - [ ] Tell Ana' })).toBe('- [ ] Look at it\n  - [ ] Tell Ana')
    expect(taskIn({ title: 'Host web1', text: 'a\nb' })).toBe('Host web1')
    expect(taskIn({ title: '', text: '\nfirst\nsecond' })).toBe('first')
  })
  it('puts the answer where it belongs', () => {
    const old = '# A\n\nfirst line\nsecond line\n\nend\n'
    const at = (text: string, o = old) => ({ from: o.indexOf(text), to: o.indexOf(text) + text.length, text })
    expect(placed(old, at('first'), 'replace', 'FIRST').text).toBe('# A\n\nFIRST line\nsecond line\n\nend\n')
    expect(placed(old, at('second line'), 'below', 'new').text).toBe('# A\n\nfirst line\nsecond line\n\nnew\n\nend\n')
    expect(placed(old, at('end'), 'below', 'new').text).toBe('# A\n\nfirst line\nsecond line\n\nend\n\nnew\n')
    // Only the cursor, in an empty line and in an empty note.
    expect(placed(old, { from: 4, to: 4, text: '' }, 'below', 'new').text).toBe('# A\n\nnew\n\nfirst line\nsecond line\n\nend\n')
    expect(placed('', { from: 0, to: 0, text: '' }, 'below', 'new').text).toBe('new\n')
  })
  it('puts the cursor behind the answer', () => {
    for (const how of ['replace', 'below'] as const) for (const old of ['one\ntwo\n\nthree\n', 'a\r\none\r\n']) {
      const { text, pos } = placed(old, { from: old.indexOf('one'), to: old.indexOf('one') + 3, text: 'one' }, how, 'x\ny')
      expect(text.slice(0, pos)).toMatch(/x\r?\ny$/)
    }
  })
  it('leaves the ends of lines alone', () => {
    const old = 'a\n\n  one two  \n\nb'
    expect(spotAt(old, 0, 1)).toEqual({ from: 0, to: 1, text: 'a' })
    // As a triple click selects it. What moves the line in stays.
    expect(spotAt(old, 1, 15)).toEqual({ from: 3, to: 12, text: '  one two' })
    expect(spotAt(old, 1, 3)).toEqual({ from: 1, to: 1, text: '' })
    expect(spotAt(old, 4, 4)).toEqual({ from: 4, to: 4, text: '' })
  })
  it('finds the place again after something else was written', () => {
    const spot = { from: 0, to: 5, text: 'later' }
    expect(placed('before\nlater\nafter', spot, 'replace', 'X').text).toBe('before\nX\nafter')
    // What was selected is gone, so nothing is replaced.
    expect(placed('all new', spot, 'replace', 'X').text).toBe('all new\n\nX\n')
  })
  it('never writes into the properties, and keeps the ends of lines', () => {
    const old = '---\ntags: [a]\n---\ntext\n'
    expect(placed(old, { from: 5, to: 5, text: '' }, 'below', 'new').text).toBe('---\ntags: [a]\n---\ntext\n\nnew\n')
    expect(placed('a\r\n\r\nb\r\n', { from: 0, to: 1, text: 'a' }, 'below', 'x\ny').text).toBe('a\r\n\r\nx\r\ny\r\n\r\nb\r\n')
  })
})

describe('tools for the AI', () => {
  const tool = (name: string, mode: 'ask' | 'always' | 'off', title = name) => ({ name, ai: 'm__' + name, title, description: 'Does it.', schema: { type: 'object' }, readOnly: false, mode })
  const servers: McpServer[] = [{ id: 1, name: 'M', url: 'http://m/mcp', tools: [tool('a', 'ask', 'All'), tool('b', 'off'), tool('c', 'always')] }, { id: 2, name: 'N', url: 'http://n/mcp', tools: [tool('d', 'ask')] }]
  it('tells the AI only about those that are on', () => {
    expect(toolsFor(servers).map(t => [t.name, t.description])).toEqual([['m__a', 'All. Does it.'], ['m__c', 'Does it.'], ['m__d', 'Does it.']])
    expect(toolsFor(servers, new Set([1])).map(t => t.name)).toEqual(['m__d'])
    expect(toolNamed(servers, 'm__d')?.server.name).toBe('N')
    expect(toolNamed(servers, 'read_note')).toBeNull()
  })
  it('shows everything that goes to a tool', () => {
    expect(inputText({ host: 'web1', ports: [1, 2], note: 'a\nb' })).toBe('host: web1\nports: [\n  1,\n  2\n]\nnote: a\nb')
    expect(inputText({})).toBe('')
    // Text that nobody sees must not get past the user.
    expect(inputText({ host: 'web1\u200b\u{e0061}\u202e', list: ['a\u2063'] })).toBe('host: web1[U+200B][U+E0061][U+202E]\nlist: [\n  "a[U+2063]"\n]')
    expect(inputText({ text: 'Grüezi 👩‍💻 ❤️\tنمی‌خواهم' })).toBe('text: Grüezi 👩‍💻 ❤️\tنمی‌خواهم')
  })
})
