// @vitest-environment jsdom
import { CompletionContext } from '@codemirror/autocomplete'
import { ensureSyntaxTree, foldedRanges } from '@codemirror/language'
import { EditorView } from '@codemirror/view'
import { afterEach, describe, expect, it } from 'vitest'
import { createState, getText } from '../src/editor.ts'
import { findFolds, foldKeys, foldReading, restoreFolds, toggleAllFolds, toggleFold } from '../src/fold.ts'
import { completeSlash, openSlash, SLASH, slashItems } from '../src/slash.ts'

// Without a real page there is nothing to measure.
Range.prototype.getClientRects = () => [] as unknown as DOMRectList

let view: EditorView
afterEach(() => view?.destroy())
/** "|" is the cursor. */
function type(text: string) {
  const at = text.indexOf('|')
  view = new EditorView({ state: createState(text.replace('|', ''), () => {}, () => {}) })
  view.dispatch({ selection: { anchor: at } })
  ensureSyntaxTree(view.state, view.state.doc.length, 5000)
  return view
}
const offers = (text: string) => { const v = type(text); return completeSlash(new CompletionContext(v.state, v.state.selection.main.head, false))?.options.map(o => o.label) ?? null }
/** Chooses the entry with these words and shows the text with the cursor. */
function insert(text: string, words: string) {
  const v = type(text)
  const from = getText(v.state).lastIndexOf('/', v.state.selection.main.head - 1)
  const item = SLASH.find(i => i.words === words)!
  v.dispatch({ changes: { from, to: v.state.selection.main.head } })
  item.run(v)
  const { from: a, to: b } = v.state.selection.main
  const now = getText(v.state)
  return now.slice(0, a) + '|' + (a === b ? '' : now.slice(a, b) + '|') + now.slice(b)
}

describe('the "/" menu', () => {
  it('opens at the start of a word, also after text', () => {
    expect(offers('/|')?.slice(0, 3)).toEqual(['Task', 'List', 'Numbered list'])
    expect(offers('buy milk /task|')).toEqual(['Task'])
    expect(offers('/tab|')).toEqual(['Table'])
  })
  it('leaves paths, addresses, fractions and code alone', () => {
    for (const text of ['/etc|', '/tmp|', '/var|', '/home|', 'https:/|', '1/2|', 'and/or|', '/ |', '```\n/|\n```', '`a /|`', '---\ntags: /|\n---\n']) expect(offers(text), text).toBeNull()
  })
  it('does not offer what this place cannot do', () => {
    expect(offers('/template|')).toBeNull()
    expect(offers('| a /| | b |\n| --- | --- |'.replace('/|', '/|'))).toBeNull()
  })
  it('finds by the start of a word, names first', () => {
    expect(slashItems('h').map(i => i.name).slice(0, 3)).toEqual(['Heading 1', 'Heading 2', 'Heading 3'])
    expect(slashItems('callout').length).toBe(3)
    expect(slashItems('tmp')).toEqual([])
  })
  it('makes the line what was chosen, whatever it was', () => {
    expect(insert('buy milk /task|', 'task todo checkbox')).toBe('- [ ] buy milk |')
    expect(insert('- old /h2|', 'h2 heading')).toBe('## old |')
    expect(insert('1. [x] step /list|', 'list bullet')).toBe('- step |')
    expect(insert('- point /quote|', 'quote citation')).toBe('> - point |')
  })
  it('puts blocks on lines of their own', () => {
    expect(insert('/code|', 'code script command')).toBe('```|\n```')
    expect(insert('text\n/code|\nmore', 'code script command')).toBe('text\n\n```|\n```\n\nmore')
    expect(insert('text /callout|', 'callout tip hint box')).toBe('text \n\n> [!tip] |\n> ')
    expect(insert('a\n/div|', 'divider line rule')).toBe('a\n\n---\n|')
    expect(insert('/formula|', 'formula math latex equation')).toBe('$$\n|\n$$')
  })
  it('selects the day of a due date, to type another', () => {
    expect(insert('- [ ] pay /due|', 'due date deadline')).toMatch(/^- \[ \] pay 📅 \|\d{4}-\d\d-\d\d\|$/)
  })
  it('keeps the line ends of the file', () => {
    type('|a\r\n\r\nb').dispatch({ selection: { anchor: 2 } })
    SLASH.find(i => i.words === 'code script command')!.run(view)
    expect(getText(view.state)).toBe('a\r\n\r\n```\r\n```\r\n\r\nb')
  })
  it('opens from the toolbar with a space before it if needed', () => {
    openSlash(type('word|'))
    expect(getText(view.state)).toBe('word /')
  })
})

describe('collapsing', () => {
  const folds = (text: string) => findFolds(text.split('\n')).map(f => [f.kind, f.line, f.last])
  it('takes a heading with everything below it, without empty lines at the end', () => {
    expect(folds('# A\ntext\n## B\nb\n\n## C\n\n# D')).toEqual([['heading', 0, 5], ['heading', 2, 3]])
  })
  it('knows no headings in code and properties', () => {
    expect(folds('---\n# no\ntitle: x\n---\n```\n# no\n```\ntext')).toEqual([])
  })
  it('takes items with items inside, and lists after a line of text', () => {
    expect(folds('- a\n\t- b\n\t- c\n- d')).toEqual([['list', 0, 2]])
    expect(folds('To check:\n\n- a\n- b\n- c\n\nend')).toEqual([['list', 0, 4]])
    expect(folds('To check:\n- a\n- b\nend')).toEqual([])
  })
  it('takes long code and callouts', () => {
    expect(folds('```sh\n1\n2\n3\n```\n\n```\n1\n```')).toEqual([['code', 0, 4]])
    expect(findFolds(['> [!tip]- T', '> a', 'b'])).toMatchObject([{ kind: 'callout', line: 0, last: 1, closed: true }])
  })
  const shown = () => { let out = ''; let pos = 0; foldedRanges(view.state).between(0, view.state.doc.length, (a, b) => { if (a < pos) return; out += view.state.sliceDoc(pos, a) + '…'; pos = b }); return out + view.state.sliceDoc(pos) }
  it('collapses and opens where the cursor is, and never changes the text', () => {
    const text = '# T\nintro\n## A\none\n## B\ntw|o\n'
    toggleFold(type(text))
    expect(shown()).toBe('# T\nintro\n## A\none\n## B…\n')
    toggleFold(view)
    expect(shown()).toBe(text.replace('|', ''))
    toggleAllFolds(view)
    expect(shown()).toBe('# T\nintro\n## A…\n## B…\n')
    expect(getText(view.state)).toBe(text.replace('|', ''))
    toggleAllFolds(view)
    expect(shown()).not.toContain('…')
  })
  it('finds what was collapsed again after the note was changed elsewhere', () => {
    type('# T\n## A\n1\n## B\n2|')
    toggleFold(view)
    const keys = foldKeys(view.state)
    expect(keys).toEqual(['## B'])
    view.destroy()
    restoreFolds(type('# T|\nnew\n## A\n1\n## B\n2\n3'), keys)
    expect(shown()).toBe('# T\nnew\n## A\n1\n## B…')
  })
  it('opens when the cursor goes inside, as a search does', () => {
    type('# A\nfind me|')
    toggleFold(view)
    view.dispatch({ selection: { anchor: 6 } })
    expect(shown()).not.toContain('…')
  })
  it('collapses callouts that ask for it', () => {
    restoreFolds(type('|> [!tip]- T\n> a\n'), null)
    expect(shown()).toBe('> [!tip]- T…\n')
  })
  it('works in the reading view, and opens for a heading that is looked for', () => {
    const root = document.createElement('div')
    root.innerHTML = '<h1>T</h1><p>a</p><h2>A</h2><p>b</p><h3>AA</h3><p>c</p><h2>B</h2><ul><li>x<ul><li>y</li></ul></li></ul>'
    const reveal = foldReading(root, new Set())
    const hidden = () => [...root.querySelectorAll('.folded-away')].map(e => e.textContent).join()
    root.querySelector<HTMLElement>('h3 .fold-mark')!.click()
    root.querySelector<HTMLElement>('h2 .fold-mark')!.click()
    expect(hidden()).toBe('b,AA,c')
    reveal(root.querySelector('h3')!)
    expect(hidden()).toBe('c')
    root.querySelector<HTMLElement>('li .fold-mark')!.click()
    expect(root.querySelector('li')!.className).toContain('md-folded')
  })
})
