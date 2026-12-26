// @vitest-environment jsdom
import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { Package, textOf } from '../src/office/package.ts'
import { officeTexts } from '../src/office/read.ts'
import { readSlides, slideText } from '../src/office/slides.ts'
import { partText, readWord } from '../src/office/word.ts'
import { marksIn, pdfLink } from '../src/pdf/place.ts'

const zip = (files: Record<string, string>) => new Package(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))))
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const rels = (list: [id: string, type: string, target: string, external?: boolean][]) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target, ext]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"${ext ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`
const W = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"`
const word = (body: string, more: Record<string, string> = {}) => readWord(zip({
  '_rels/.rels': rels([['a', 'officeDocument', 'word/document.xml']]),
  'word/document.xml': `<w:document ${W}><w:body>${body}</w:body></w:document>`,
  'word/_rels/document.xml.rels': rels([['s', 'styles', 'styles.xml'], ['n', 'numbering', 'numbering.xml'], ['f', 'footnotes', 'footnotes.xml'], ['web', 'hyperlink', 'https://example.org/a', true], ['bad', 'hyperlink', 'javascript:alert(1)', true]]),
  'word/styles.xml': `<w:styles ${W}><w:style w:styleId="berschrift1"><w:name w:val="heading 1"/></w:style><w:style w:styleId="berschrift2"><w:name w:val="heading 2"/><w:basedOn w:val="berschrift1"/></w:style><w:style w:styleId="Mine"><w:name w:val="Mine"/><w:basedOn w:val="berschrift2"/></w:style></w:styles>`,
  'word/numbering.xml': `<w:numbering ${W}><w:abstractNum w:abstractNumId="7"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/><w:lvlText w:val="%1.%2)"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="8"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="x"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="7"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="8"/></w:num></w:numbering>`,
  'word/footnotes.xml': `<w:footnotes ${W}><w:footnote w:type="separator" w:id="-1"><w:p/></w:footnote><w:footnote w:id="2"><w:p><w:r><w:t>See the manual</w:t></w:r></w:p></w:footnote></w:footnotes>`,
  ...more,
}))
const p = (text: string, props = '') => `<w:p><w:pPr>${props}</w:pPr><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`
const style = (id: string) => `<w:pStyle w:val="${id}"/>`
const item = (num: number, level: number) => `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${num}"/></w:numPr>`

describe('Word', () => {
  it('starts a part at each large heading, in every language', () => {
    const { parts } = word(p('Before') + p('Backups', style('berschrift1')) + p('Every night.') + p('Restore', style('Mine')) + p('Test it.'))
    expect(parts.map(x => x.title)).toEqual(['', 'Backups', 'Restore'])
    expect(parts.map(partText)).toEqual(['Before', 'Backups\nEvery night.', 'Restore\nTest it.'])
  })
  it('splits a long text without headings', () => {
    const { parts } = word(Array.from({ length: 10 }, () => p('x'.repeat(1000))).join(''))
    expect(parts.length).toBe(3)
  })
  it('counts lists as Word does', () => {
    const { parts } = word(p('A', item(1, 0)) + p('B', item(1, 1)) + p('C', item(1, 1)) + p('D', item(1, 0)) + p('E', item(1, 1)) + p('F', item(2, 0)))
    expect(partText(parts[0]!)).toBe('1. A\n  1.a) B\n  1.b) C\n2. D\n  2.a) E\n- F')
  })
  it('joins what Word cuts up, and leaves out what was deleted', () => {
    const { parts } = word('<w:p><w:r><w:t>Ser</w:t></w:r><w:proofErr/><w:r><w:t>ver </w:t></w:r><w:del><w:r><w:delText>old</w:delText><w:t>old</w:t></w:r></w:del><w:ins><w:r><w:rPr><w:b/></w:rPr><w:t>new</w:t></w:r></w:ins><w:r><w:rPr><w:vanish/></w:rPr><w:t>secret</w:t></w:r></w:p>')
    expect(parts[0]!.blocks).toEqual([{ kind: 'p', level: 0, runs: [{ text: 'Server ' }, { text: 'new', bold: true }] }])
  })
  it('keeps web links, and no others', () => {
    const { parts } = word('<w:p><w:hyperlink r:id="web"><w:r><w:t>site</w:t></w:r></w:hyperlink><w:hyperlink r:id="bad"><w:r><w:t>trap</w:t></w:r></w:hyperlink></w:p>')
    expect(parts[0]!.blocks[0]).toMatchObject({ runs: [{ text: 'site', link: 'https://example.org/a' }, { text: 'trap' }] })
    expect(JSON.stringify(parts)).not.toContain('javascript')
  })
  it('reads tables with merged cells, footnotes and formulas', () => {
    const cell = (text: string, props = '') => `<w:tc><w:tcPr>${props}</w:tcPr>${p(text)}</w:tc>`
    const { parts } = word(`<w:tbl><w:tr><w:trPr><w:tblHeader/></w:trPr>${cell('Port', '<w:gridSpan w:val="2"/>')}</w:tr><w:tr>${cell('22', '<w:vMerge w:val="restart"/>')}${cell('ssh')}</w:tr><w:tr>${cell('', '<w:vMerge/>')}${cell('sftp')}</w:tr></w:tbl>`
      + '<w:p><w:r><w:t>Area</w:t><w:footnoteReference w:id="2"/></w:r><m:oMath><m:r><m:t>a=</m:t></m:r><m:sSup><m:e><m:r><m:t>r</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup><m:f><m:num><m:r><m:t>1</m:t></m:r></m:num><m:den><m:rad><m:radPr><m:degHide/></m:radPr><m:deg/><m:e><m:r><m:t>x</m:t></m:r></m:e></m:rad></m:den></m:f></m:oMath></w:p>')
    const [table] = parts[0]!.blocks
    expect(table).toMatchObject({ kind: 'table', head: true, rows: [[{ cols: 2 }], [{ rows: 2 }, { rows: 1 }], [{ rows: 1 }]] })
    expect(partText(parts[0]!)).toBe('Port\n22 | ssh\nsftp\nArea1$a={r}^{2}\\frac{1}{\\sqrt{x}}$\n1: See the manual')
  })
  it('says what is wrong with other files', async () => {
    expect(() => new Package(new Uint8Array([0xD0, 0xCF, 0x11, 0xE0]))).toThrow(/password or an old format/)
    expect(() => new Package(strToU8('hello'))).toThrow(/damaged/)
    expect(() => readWord(zip({ 'a.txt': 'x' }))).toThrow(/damaged/)
    expect(await officeTexts('a.docx', new Blob(['hello']))).toEqual([])
  })
})

const A = `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="${REL}"`
const sheet = (kind: string, shapes: string, more = '') => `<p:${kind} ${A}><p:cSld><p:spTree>${shapes}</p:spTree></p:cSld>${more}</p:${kind}>`
const frame = (x: number, y: number, w: number, h: number) => `<a:xfrm><a:off x="${x * 9525}" y="${y * 9525}"/><a:ext cx="${w * 9525}" cy="${h * 9525}"/></a:xfrm>`
const shape = (ph: string, props: string, text: string) => `<p:sp><p:nvSpPr><p:cNvPr id="1" name="x"/><p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:spPr>${props}</p:spPr><p:txBody><a:bodyPr/>${text}</p:txBody></p:sp>`
const line = (text: string, props = '', run = '') => `<a:p>${props}<a:r><a:rPr${run}/><a:t>${text}</a:t></a:r></a:p>`
const show = () => zip({
  '_rels/.rels': rels([['a', 'officeDocument', 'ppt/presentation.xml']]),
  'ppt/presentation.xml': `<p:presentation ${A}><p:sldIdLst><p:sldId id="256" r:id="two"/><p:sldId id="257" r:id="one"/></p:sldIdLst><p:sldSz cx="9144000" cy="6858000"/></p:presentation>`,
  'ppt/_rels/presentation.xml.rels': rels([['one', 'slide', 'slides/slide1.xml'], ['two', 'slide', 'slides/slide2.xml']]),
  'ppt/slides/slide1.xml': sheet('sld', shape('<p:ph type="title"/>', '', line('Last')), '').replace('<p:sld ', '<p:sld show="0" '),
  'ppt/slides/slide2.xml': sheet('sld', shape('<p:ph idx="1"/>', '', line('One') + line('Two', '<a:pPr lvl="1"/>') + line('Three', '<a:pPr><a:buNone/></a:pPr>', ' b="1" sz="1200"')) + shape('<p:ph type="title"/>', '', line('Networks')) + shape('<p:ph type="sldNum" idx="9"/>', '', line('2'))
    + `<p:grpSp><p:nvGrpSpPr/><p:grpSpPr><a:xfrm><a:off x="952500" y="0"/><a:ext cx="1905000" cy="952500"/><a:chOff x="0" y="0"/><a:chExt cx="952500" cy="952500"/></a:xfrm></p:grpSpPr>${shape('', frame(10, 20, 30, 40) + '<a:prstGeom prst="ellipse"/><a:solidFill><a:schemeClr val="accent1"><a:lumMod val="50000"/></a:schemeClr></a:solidFill>', '')}</p:grpSp>`),
  'ppt/slides/_rels/slide2.xml.rels': rels([['l', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['n', 'notesSlide', '../notesSlides/notesSlide1.xml']]),
  'ppt/slideLayouts/slideLayout1.xml': sheet('sldLayout', shape('<p:ph type="title"/>', frame(5, 6, 700, 80), line('Click to edit')) + shape('<p:ph idx="1"/>', frame(5, 100, 700, 400), line('Click')) + shape('', frame(0, 700, 100, 20), line('My school'))),
  'ppt/slideLayouts/_rels/slideLayout1.xml.rels': rels([['m', 'slideMaster', '../slideMasters/slideMaster1.xml']]),
  'ppt/slideMasters/slideMaster1.xml': sheet('sldMaster', shape('<p:ph type="body" idx="1"/>', frame(0, 0, 1, 1), ''), '<p:clrMap tx1="dk1" bg1="lt1"/><p:txStyles><p:titleStyle><a:lvl1pPr algn="ctr"><a:defRPr sz="4400"/></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr><a:buChar char="•"/><a:defRPr sz="3000"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill></a:defRPr></a:lvl1pPr><a:lvl2pPr><a:buAutoNum type="alphaLcParenR"/><a:defRPr sz="2400"/></a:lvl2pPr></p:bodyStyle></p:txStyles>'),
  'ppt/slideMasters/_rels/slideMaster1.xml.rels': rels([['t', 'theme', '../theme/theme1.xml']]),
  'ppt/theme/theme1.xml': `<a:theme ${A}><a:themeElements><a:clrScheme><a:dk1><a:srgbClr val="112233"/></a:dk1><a:accent1><a:srgbClr val="0000FF"/></a:accent1></a:clrScheme></a:themeElements></a:theme>`,
  'ppt/notesSlides/notesSlide1.xml': sheet('notes', shape('<p:ph type="body" idx="1"/>', '', line('Say hello first'))),
})

describe('PowerPoint', () => {
  const file = readSlides(show())
  it('keeps the order of the slides, also the hidden ones', () => {
    expect(file).toMatchObject({ width: 960, height: 720 })
    expect(file.slides.map(s => [s.title, s.hidden])).toEqual([['Networks', false], ['Last', true]])
  })
  it('takes the place and look from the layout and the master', () => {
    const [static_, body, title, , circle] = file.slides[0]!.boxes
    expect(static_).toMatchObject({ x: 0, y: 700, quiet: true })
    expect(body).toMatchObject({ x: 5, y: 100, w: 700, h: 400 })
    expect(body!.blocks).toMatchObject([
      { list: { depth: 0, marker: '•' }, runs: [{ text: 'One', size: 40, color: 'rgb(17 34 51)' }] },
      { list: { depth: 1, marker: 'a)' }, runs: [{ text: 'Two', size: 32 }] },
      { runs: [{ text: 'Three', size: 16, bold: true }] },
    ])
    expect((body!.blocks[2] as { list?: unknown }).list).toBeUndefined()
    expect(title).toMatchObject({ y: 6, blocks: [{ align: 'center' }] })
    // In a group that is twice as wide as what it holds.
    expect(circle).toMatchObject({ x: 120, y: 20, w: 60, h: 40, shape: 'ellipse', fill: 'rgb(0 0 128)' })
  })
  it('gives the text with the title first and the notes, without the design', () => {
    expect(slideText(file.slides[0]!)).toBe('Networks\n- One\n  a) Two\nThree\nSay hello first')
    expect(textOf(file.slides[0]!.notes)).toBe('Say hello first')
  })
})

it('links to slides and parts, and finds these links again', () => {
  expect(pdfLink('Net.pptx', { page: 3, selection: null })).toBe('[[Net.pptx#page=3|Net, slide 3]]')
  expect(pdfLink('a/Plan.docx', { page: 2, selection: null }, 'Backups [new] | #1')).toBe('[[a/Plan.docx#page=2|Plan, Backups new 1]]')
  expect(pdfLink('Plan.docx', { page: 2, selection: null })).toBe('[[Plan.docx#page=2|Plan, part 2]]')
  expect(marksIn([{ path: 'n.md', text: 'x [[Net.pptx#page=3|Net]] [[Net.pdf#page=1]]' }], 'Net.pptx', t => t)).toMatchObject([{ place: { page: 3 }, note: 'n.md' }])
})
