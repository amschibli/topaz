// @vitest-environment jsdom
import { strFromU8, unzipSync } from 'fflate'
import katex from 'katex'
import { describe, expect, it } from 'vitest'
import { fillBook, withoutDecks } from '../src/book/book.ts'
import { omml } from '../src/book/math.ts'
import { notesIn } from '../src/book/order.ts'
import { wordFile, type Picture } from '../src/book/word.ts'
import { LinkIndex } from '../src/links.ts'
import { tex } from '../src/office/math.ts'
import { Package } from '../src/office/package.ts'
import { partText, readWord } from '../src/office/word.ts'

const vault = (texts: Record<string, string>) => ({
  notes: new Map(Object.entries(texts).map(([path, text]) => [path, { path, text, base: null }])), links: new LinkIndex(Object.keys(texts)),
  findFile: (target: string) => (target.endsWith('.png') ? 'pic.png' : null), fileUrl: (p: string) => '/f/' + p,
}) as never
const book = (texts: Record<string, string>, plan = {}) => {
  const root = document.createElement('div')
  document.body.append(root)
  fillBook(root, vault(texts), { title: 'My <book>', paths: Object.keys(texts), titlePage: true, contents: true, tags: ['#flashcards'], ...plan })
  return root
}
const parts = (root: Element, pictures = new Map<Element, Picture>()) => { const data = wordFile(root, 'My <book>', pictures, 'de'); return { files: Object.fromEntries(Object.entries(unzipSync(data)).map(([k, v]) => [k, k.includes('media') ? '' : strFromU8(v)])), word: readWord(new Package(data)) } }

describe('several notes as one document', () => {
  it('takes them in the order of the sidebar', () => {
    expect(notesIn(['F/b 10.md', 'F/b 2.md', 'F/z/x.md', 'F/a/1.md', 'G/n.md', 'Fa/n.md'], 'F')).toEqual(['F/a/1.md', 'F/z/x.md', 'F/b 2.md', 'F/b 10.md'])
    expect(notesIn(['a.md', 'F/b.md'], '')).toEqual(['F/b.md', 'a.md'])
  })
  it('leaves out the tags of decks, but not in code', () => {
    expect(withoutDecks('a::b #flashcards/bio #exam\n#flashcards\n`#flashcards` #flashcardsx', ['#flashcards'])).toBe('a::b #exam\n\n`#flashcards` #flashcardsx')
  })
  it('makes chapters, contents, and links between them', () => {
    const root = book({
      'Cell.md': '---\ntags: [x]\n---\n# Cell\n\nsee [[Nucleus#DNA|here]], [[Nucleus]], [[Missing]] and [[#Parts]]\n\n## Parts\n\n<!--SR:!2026-12-28,3,250-->end\n',
      'Nucleus.md': 'text\n\n## DNA\n\n[[Cell]] ![[Cell#Parts]]\n',
    })
    expect([...root.querySelectorAll('h1, h2, h3')].map(h => [h.tagName, h.id, h.textContent])).toEqual([['H1', 'book-0', 'Cell'], ['H2', 'book-0-1', 'Parts'], ['H1', 'book-1', 'Nucleus'], ['H2', 'book-1-0', 'DNA']])
    expect([...root.querySelectorAll('.book-contents a')].map(a => a.getAttribute('href'))).toEqual(['#book-0', '#book-0-1', '#book-1', '#book-1-0'])
    expect([...root.querySelectorAll('.book-chapter a')].map(a => a.getAttribute('href')).slice(0, 4)).toEqual(['#book-1-0', '#book-1', '#book-0-1', '#book-0'])
    for (const a of root.querySelectorAll('a[href^="#"]')) expect(root.querySelector(a.getAttribute('href')!)).not.toBeNull()
    expect(root.textContent).not.toContain('SR:')
    expect(root.querySelector('.book-name')!.textContent).toBe('My <book>')
    // A link to a note that is not in it is only text.
    expect(book({ 'A.md': '[[B]]', 'B.md': '' }, { paths: ['A.md'], titlePage: false, contents: false }).innerHTML).toContain('<p>B</p>')
  })
})

describe('a Word file', () => {
  const text = [
    'A **bold** *word*, ==marked==, `code` and [web](https://example.org/?a=1&b=2) < & >', 'line one\nline two', '- one\n  - two\n- three', '3. third\n4. fourth', '- [x] done\n- [ ] open',
    '| a | b |\n| --- | ---: |\n| 1 | **2** |', '> quote', '> [!warning] Careful\n> hot', '```js\nif (a < b) {\n\treturn\n}\n```', 'fact[^1]\n\n[^1]: the *source* [w](https://example.org/n)', '![[x.png|300]]',
  ].join('\n\n')
  const root = book({ 'Note.md': text, 'Next.md': '[[Note]]' })
  const pictures = new Map<Element, Picture>([[root.querySelector('img')!, { data: new Uint8Array([1, 2, 3]), type: 'png', width: 300, height: 150 }]])
  const { files, word } = parts(root, pictures)
  it('can be read again', () => {
    expect(word.parts.map(x => x.title)).toEqual(['My <book>', 'Note', 'Next'])
    const said = partText(word.parts[1]!)
    for (const x of ['A bold word, marked, code and web < & >', 'if (a < b) {', 'one', 'fourth', '☑ done', '☐ open', 'Careful', 'the source w']) expect(said).toContain(x)
    const blocks = word.parts[1]!.blocks
    const flat = JSON.stringify(blocks)
    expect(flat).toContain('"link":"https://example.org/?a=1&b=2"')
    expect(flat).toContain('"marker":"3."')
    expect(flat).toContain('"width":300')
    expect(blocks.some(b => b.kind === 'table')).toBe(true)
  })
  it('has whole XML, and links that lead somewhere', () => {
    for (const [name, x] of Object.entries(files)) if (!name.includes('media')) expect(new DOMParser().parseFromString(x, 'text/xml').getElementsByTagName('parsererror').length, name).toBe(0)
    const doc = files['word/document.xml']!
    const marks = [...doc.matchAll(/w:bookmarkStart w:id="\d+" w:name="([^"]+)"/g)].map(m => m[1])
    for (const m of doc.matchAll(/w:anchor="([^"]+)"/g)) expect(marks).toContain(m[1])
    for (const part of ['document', 'footnotes']) for (const m of files[`word/${part}.xml`]!.matchAll(/r:(?:id|embed)="([^"]+)"/g)) expect(files[`word/_rels/${part}.xml.rels`]).toContain(`Id="${m[1]}"`)
    expect(doc.match(/<w:footnoteReference /g)).toHaveLength(1)
  })
  it('keeps the parts of a paragraph in the order that Word wants', () => {
    const wanted = ['pStyle', 'keepNext', 'pageBreakBefore', 'numPr', 'pBdr', 'shd', 'tabs', 'spacing', 'ind', 'jc', 'outlineLvl']
    for (const name of ['word/document.xml', 'word/styles.xml', 'word/numbering.xml']) for (const p of new DOMParser().parseFromString(files[name]!, 'text/xml').getElementsByTagName('w:pPr')) {
      const at = [...p.children].map(c => wanted.indexOf(c.localName))
      expect(at).not.toContain(-1)
      expect(at).toEqual([...at].sort((a, b) => a - b))
    }
    // A cell must end with a paragraph.
    for (const c of new DOMParser().parseFromString(files['word/document.xml']!, 'text/xml').getElementsByTagName('w:tc')) expect(c.lastElementChild!.localName).toBe('p')
  })
})

it('writes formulas as Word does', () => {
  const NS = 'xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
  const back = (source: string) => {
    const el = document.createElement('div')
    katex.render(source, el, { throwOnError: false, strict: false })
    const made = omml(el)
    if (!made) return null
    const doc = new DOMParser().parseFromString(made.replace('<m:oMath>', `<m:oMath ${NS}>`), 'text/xml')
    expect(doc.getElementsByTagName('parsererror').length, source).toBe(0)
    return tex(doc.documentElement).replace(/\s+/g, '')
  }
  expect(back('\\frac{a}{b}')).toBe('\\frac{a}{b}')
  expect(back('x_1^2 + \\sqrt{y}')).toContain('\\sqrt{y}')
  for (const [source, has] of [['\\sum_{i=1}^{n} i^2', '\\sum'], ['\\int_0^1 x\\,dx', '\\int'], ['\\left(\\frac{1}{2}\\right)', '\\frac{1}{2}'], ['\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}', '4'], ['\\vec{v} \\cdot \\bar{x}', 'v'], ['\\sin\\alpha', 'sin']] as const) expect(back(source), source).toContain(has)
  expect(back('\\notacommand{')).toBeNull()
})
