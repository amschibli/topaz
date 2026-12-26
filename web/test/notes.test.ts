import { EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { findRich } from '../src/blocks.ts'
import { formatDate } from '../../shared/dates.ts'
import { toEditorPos, toTextPos } from '../src/editor.ts'
import { graphOf } from '../src/Graph.tsx'
import { LinkIndex } from '../src/links.ts'
import { connect, metaOf, tagTree } from '../src/meta.ts'
import { readProperties, setProperty } from '../src/properties.ts'
import { search } from '../src/search.ts'
import { dailyPath, fillTemplate, insertTemplate, listTemplates } from '../src/templates.ts'
import { attachmentFolder } from '../src/vaultSettings.ts'

const notesOf = (files: Record<string, string>) => new Map(Object.entries(files).map(([path, text]) => [path, { path, text }]))

describe('properties', () => {
  const NOTE = '---\n# my comment\ntitle: "Quoted: yes"   # why\ntags: [a, b]\naliases:\n  - One\n  - Two\ndone: false\nn: 4.5\nday: 2026-12-25\nempty:\nnested: {a: 1}\n---\nBody\n'
  it('reads every kind', () => {
    expect(readProperties(NOTE)!.map(p => [p.key, p.kind, p.value])).toEqual([
      ['title', 'text', 'Quoted: yes'], ['tags', 'list', ['a', 'b']], ['aliases', 'list', ['One', 'Two']], ['done', 'checkbox', false],
      ['n', 'number', 4.5], ['day', 'date', '2026-12-25'], ['empty', 'text', null], ['nested', 'complex', null],
    ])
    expect(readProperties('no yaml')).toEqual([])
    expect(readProperties('---\n---\n')).toEqual([])
    expect(readProperties('---\na: [\n---\n')).toBeNull()
    expect(readProperties('---\nnot closed: 1\n')).toEqual([])
  })
  it('changes one line and leaves the rest exactly as it is', () => {
    const line = (key: string, value: any) => {
      const [a, b] = [NOTE.split('\n'), setProperty(NOTE, key, value).split('\n')]
      return b.filter(l => !a.includes(l))
    }
    expect(line('title', 'New')).toEqual(['title: New   # why'])
    expect(line('tags', ['a', 'b', 'c'])).toEqual(['tags: [a, b, c]'])
    expect(line('aliases', ['One', 'Two', 'Three: x'])).toEqual(['  - "Three: x"'])
    expect(line('empty', '[[Link]]')).toEqual(['empty: "[[Link]]"'])
    expect(line('done', true)).toEqual(['done: true'])
    expect(line('n', '5')).toEqual(['n: "5"'])
    expect(line('new', null)).toEqual(['new:'])
    expect(setProperty(NOTE, 'aliases', [])).toContain('aliases: []\ndone: false')
    expect(setProperty(NOTE, 'nope', undefined)).toBe(NOTE)
    expect(setProperty('---\na: [\n---\n', 'x', 1)).toBe('---\na: [\n---\n')
  })
  it('adds and removes the whole block, and keeps CRLF and a byte order mark', () => {
    expect(setProperty('Body', 'a', 1)).toBe('---\na: 1\n---\nBody')
    expect(setProperty('---\na: 1\n---\nBody', 'a', undefined)).toBe('Body')
    expect(setProperty('---\na: 1\nb: 2\n---\nBody', 'a', undefined)).toBe('---\nb: 2\n---\nBody')
    expect(setProperty('---\nlist:\n  - x\n  - y\nb: 2\n---\n', 'list', undefined)).toBe('---\nb: 2\n---\n')
    expect(setProperty('\uFEFF---\r\na: 1\r\n---\r\nB\r\n', 'l', ['x'])).toBe('\uFEFF---\r\na: 1\r\nl:\r\n  - x\r\n---\r\nB\r\n')
    expect(setProperty('---\ntext: |\n  one\n  two\nb: 2\n---\n', 'text', 'x')).toBe('---\ntext: x\nb: 2\n---\n')
  })
})

describe('links and tags', () => {
  const notes = notesOf({
    'A.md': '---\ntags: [x/y, Z]\nup: "[[B]]"\n---\nsee [[b|the b]] and [md](sub/C.md#H) #x and `#no`\n```\n#no [[C]]\n```\n[[Gone]] [[A]] [[pic.png]]',
    'B.md': '#z #x/y #x/q', 'sub/C.md': 'nothing', 'D.md': '[[C]]',
  })
  const c = connect(notes, new LinkIndex(notes.keys()))
  it('finds links in both directions, with their line', () => {
    expect([...c.out.get('A.md')!].sort()).toEqual(['B.md', 'Gone', 'sub/C.md'])
    expect(c.back.get('B.md')!.map(l => l.line)).toEqual(['up: "[[B]]"', 'see [[b|the b]] and [md](sub/C.md#H) #x and `#no`'])
    expect(c.back.get('sub/C.md')!.map(l => l.path)).toEqual(['A.md', 'D.md'])
    expect([...c.missing]).toEqual(['Gone'])
  })
  it('counts each note once per tag, without regard to case', () => {
    expect(metaOf(notes.get('A.md')!).tags).toEqual(['x/y', 'Z', 'x'])
    expect(tagTree(notes.values())).toMatchObject([
      { name: 'x', count: 2, children: [{ name: 'q', count: 1 }, { name: 'y', count: 2 }] }, { name: 'Z', count: 2, children: [] },
    ])
  })
  it('searches by tag, alone or with words', () => {
    const find = (q: string) => search(notes.values(), q).map(h => h.path)
    expect(find('tag:x')).toEqual(['A.md', 'B.md'])
    expect(find('tag:#x/q')).toEqual(['B.md'])
    expect(find('tag:x see')).toEqual(['A.md'])
    expect(find('tag:')).toEqual([])
  })
  it('shows the surroundings of a note', () => {
    const chain = notesOf({ '1.md': '[[2]]', '2.md': '[[3]] [[1]]', '3.md': '[[4]]', '4.md': '', '5.md': '' })
    const all = connect(chain, new LinkIndex(chain.keys()))
    expect(graphOf(chain.keys(), all, null)).toMatchObject({ nodes: { length: 5 }, edges: { length: 3 } })
    expect(graphOf(chain.keys(), all, '1.md').nodes.sort()).toEqual(['1.md', '2.md', '3.md'])
  })
})

describe('dates and templates', () => {
  const d = new Date(2027, 0, 3, 9, 5, 7) // a Sunday
  it.each([
    ['YYYY-MM-DD', '2027-01-03'], ['dddd, D MMMM YYYY', 'Sunday, 3 January 2027'], ['ddd Do MMM YY', 'Sun 3rd Jan 27'], ['YYYY/MM-MMMM/[Week] WW', '2027/01-January/Week 53'],
    ['GGGG-[W]WW-E', '2026-W53-7'], ['gggg ww', '2027 02'], ['HH:mm:ss h:mm A', '09:05:07 9:05 AM'], ['DDDD Q', '003 1'],
  ])('formats %s', (format, text) => { expect(formatDate(d, format)).toBe(text) })
  const s = { folder: '', dateFormat: 'DD.MM.YYYY', timeFormat: 'HH:mm' }
  it('fills in templates', () => {
    expect(fillTemplate('{{title}} {{date}} {{time}} {{ date:YYYY }} {{other}}', 'a/My note.md', s, d)).toBe('My note 03.01.2027 09:05 2027 {{other}}')
    expect(dailyPath({ folder: 'Daily', format: 'YYYY/MM-DD', template: '' }, d)).toBe('Daily/2027/01-03.md')
    expect(listTemplates(['templates/B.md', 'Templates/A.md', 'x/Templates/C.md'], s)).toEqual(['Templates/A.md', 'templates/B.md'])
  })
  it('inserts at the cursor and merges properties', () => {
    const t = '---\na: 1\nb: 2\n---\nNew\n'
    expect(insertTemplate('', 0, t)).toEqual({ text: t, pos: t.length })
    expect(insertTemplate('one two', 4, t)).toEqual({ text: '---\na: 1\nb: 2\n---\none New\ntwo', pos: 26 })
    expect(insertTemplate('---\na: 9\n---\nx', 2, t).text).toBe('---\na: 9\nb: 2\n---\nNew\nx')
    expect(insertTemplate('x\r\ny', 4, 'a\nb').text).toBe('x\r\nya\r\nb')
  })
  it('puts attachments where Obsidian does', () => {
    expect(['', '/', './', './img', 'Files/x'].map(f => attachmentFolder(f, 'a/b'))).toEqual(['', '', 'a/b', 'a/b/img', 'Files/x'])
  })
})

describe('formulas and diagrams in the editor', () => {
  const rich = (doc: string, sep = '\n') => {
    const state = EditorState.create({ doc, extensions: EditorState.lineSeparator.of(sep) })
    return findRich(state).map(r => [r.kind, r.block, state.doc.sliceString(r.from, r.to)])
  }
  it('finds them, but not in code, properties or prices', () => {
    expect(rich('---\na: $x$\n---\n$a$ and `$b$` or $5 and $6\n\n$$\nc\n$$\n\ninline $$d$$ here\n\n```mermaid\ngraph TD\n```\n\n```js\n$e$\n```')).toEqual([
      ['math', false, '$a$'], ['display', true, '$$\nc\n$$'], ['display', false, '$$d$$'], ['diagram', true, '```mermaid\ngraph TD\n```'],
    ])
  })
  it('gets positions right in CRLF files', () => {
    expect(rich('one\r\ntwo\r\n$a$', '\r\n')).toEqual([['math', false, '$a$']])
    const text = 'one\r\ntwo'
    const state = EditorState.create({ doc: text, extensions: EditorState.lineSeparator.of('\r\n') })
    expect(toEditorPos(state, text, 5)).toBe(4)
    expect(toTextPos(state, 4)).toBe(5)
  })
})
