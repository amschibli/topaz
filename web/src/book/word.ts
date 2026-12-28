/** Writes a Word file from finished text, so that it looks the same as in the reading view and can be edited. */
import { strToU8, zipSync } from 'fflate'
import { t } from '../i18n.ts'
import { omml, xml } from './math.ts'

export interface Picture { data: Uint8Array; type: 'png' | 'jpeg' | 'gif'; /** In pixels, as it is shown. */ width: number; height: number }

const NAMES = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"'
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/'
/** The room between the margins of an A4 page, in pixels and in the units of Word. */
const [WIDE, TALL, TWIPS] = [604, 830, 9070]

const INLINE = new Set(['A', 'ABBR', 'B', 'BR', 'CODE', 'DEL', 'EM', 'I', 'IMG', 'INPUT', 'INS', 'KBD', 'LABEL', 'MARK', 'S', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'U', 'BUTTON'])
interface Look { bold?: boolean; italic?: boolean; strike?: boolean; under?: boolean; code?: boolean; mark?: boolean; up?: 'superscript' | 'subscript'; link?: boolean; small?: boolean }
/** Where a paragraph stands. */
interface Spot { style?: string; indent: number; list?: { id: number; level: number }; box?: string; props?: string; center?: boolean; bold?: boolean; tight?: boolean }

const COLORS: Record<string, [line: string, fill: string]> = {
  info: ['3B82C4', 'EBF3FA'], summary: ['1C93A5', 'E8F4F6'], good: ['2E9563', 'EAF5EF'], warn: ['C9791A', 'FAF2E8'], bad: ['B3261E', 'F8E9E8'], example: ['8A63D2', 'F3EFFB'], quote: ['6B7280', 'F1F2F3'],
}

class Writer {
  #rels: string[] = []
  #links = new Map<string, string>()
  #media: { name: string; picture: Picture }[] = []
  #names = new Map<Element, string>()
  #footnotes: string[] = []
  /** One for each numbered list, with the number it starts at. */
  #lists: number[] = []
  #marks = new Map<string, number>()
  #id = 0
  readonly pictures: ReadonlyMap<Element, Picture>
  readonly root: Element
  constructor(pictures: ReadonlyMap<Element, Picture>, root: Element) { this.pictures = pictures; this.root = root }

  #relation(type: string, target: string, external = false) {
    const id = `rId${this.#rels.length + 10}`
    this.#rels.push(`<Relationship Id="${id}" Type="${REL}${type}" Target="${xml(target)}"${external ? ' TargetMode="External"' : ''}/>`)
    return id
  }
  #run(text: string, look: Look): string {
    if (!text) return ''
    const props = (look.link ? '<w:rStyle w:val="Hyperlink"/>' : '') + (look.code ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>' : '')
      + (look.bold ? '<w:b/>' : '') + (look.italic ? '<w:i/>' : '') + (look.strike ? '<w:strike/>' : '') + (look.small ? '<w:sz w:val="19"/>' : look.code ? '<w:sz w:val="20"/>' : '') + (look.mark ? '<w:highlight w:val="yellow"/>' : '') + (look.under ? '<w:u w:val="single"/>' : '')
      + (look.up ? `<w:vertAlign w:val="${look.up}"/>` : '')
    const parts = text.split('\n').map(l => l.split('\t').map(x => (x ? `<w:t xml:space="preserve">${xml(x)}</w:t>` : '')).join('<w:tab/>')).join('<w:br/>')
    return `<w:r>${props && `<w:rPr>${props}</w:rPr>`}${parts}</w:r>`
  }
  #picture(el: Element): string {
    const p = this.pictures.get(el)
    if (!p) return ''
    let name = this.#names.get(el)
    const same = this.#media.find(m => m.picture.data === p.data)
    if (!name) { name = same?.name ?? `image${this.#media.length + 1}.${p.type}`; this.#names.set(el, name); if (!same) this.#media.push({ name, picture: p }) }
    const id = this.#links.get(name) ?? this.#relation('image', 'media/' + name)
    this.#links.set(name, id)
    const scale = Math.min(1, WIDE / p.width, TALL / p.height)
    const [cx, cy, n] = [Math.max(1, Math.round(p.width * scale * 9525)), Math.max(1, Math.round(p.height * scale * 9525)), ++this.#id]
    const about = xml(el.getAttribute('alt') ?? '')
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="${name}" descr="${about}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
  }
  #bookmark(id: string, inner: string) {
    const n = this.#marks.size + 1
    this.#marks.set(id, n)
    return `<w:bookmarkStart w:id="${n}" w:name="${xml(id.replaceAll('-', '_'))}"/>${inner}<w:bookmarkEnd w:id="${n}"/>`
  }
  #footnote(el: Element): string {
    const number = el.getAttribute('data-footnote')!
    const text = [...el.closest('.book-chapter, .note-embed')?.querySelectorAll(`[data-footnote-text="${number}"]`) ?? []].find(x => x.closest('.note-embed, .book-chapter') === el.closest('.note-embed, .book-chapter'))
    if (!text) return this.#run(number, { up: 'superscript' })
    const id = this.#footnotes.length + 1
    this.#footnotes.push('')
    const mark = '<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r>'
    const inner = this.blocks([...text.childNodes], { style: 'FootnoteText', indent: 0 }) || '<w:p><w:pPr><w:pStyle w:val="FootnoteText"/></w:pPr></w:p>'
    this.#footnotes[id - 1] = `<w:footnote w:id="${id}">${inner.replace(/<\/w:pPr>/, m => m + mark)}</w:footnote>`
    return `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="${id}"/></w:r>`
  }

  #inline(nodes: Node[], look: Look): string {
    let out = ''
    for (const n of nodes) {
      // Lines in the HTML mean nothing, as in a browser. Hard ones are <br>.
      if (n.nodeType === 3) { out += this.#run((n.nodeValue ?? '').replace(/[ \t\r\n]+/g, ' '), look); continue }
      if (n.nodeType !== 1) continue
      const el = n as HTMLElement
      const inside = (more: Look) => this.#inline([...el.childNodes], { ...look, ...more })
      if (el.classList.contains('math')) { out += omml(el) ?? this.#run(el.dataset.tex ?? el.textContent ?? '', { ...look, code: true }); continue }
      if (el.hasAttribute('data-footnote')) { out += this.#footnote(el); continue }
      if (el.classList.contains('footnote-ref')) { out += inside({}); continue }
      switch (el.tagName.toUpperCase()) {
        case 'STRONG': case 'B': out += inside({ bold: true }); break
        case 'EM': case 'I': out += inside({ italic: true }); break
        case 'S': case 'DEL': out += inside({ strike: true }); break
        case 'U': case 'INS': out += inside({ under: true }); break
        case 'CODE': case 'KBD': out += inside({ code: true }); break
        case 'MARK': out += inside({ mark: true }); break
        case 'SUP': out += inside({ up: 'superscript' }); break
        case 'SUB': out += inside({ up: 'subscript' }); break
        case 'SMALL': out += inside({ small: true }); break
        case 'BR': out += '<w:r><w:br/></w:r>'; break
        case 'INPUT': out += this.#run((el as HTMLInputElement).hasAttribute('checked') || (el as HTMLInputElement).checked ? '☑' : '☐', look); break
        case 'BUTTON': case 'STYLE': case 'SCRIPT': break
        case 'IMG': out += this.#picture(el) || this.#run(`[${el.getAttribute('alt') ?? ''}]`, look); break
        case 'A': {
          const href = el.getAttribute('href') ?? ''
          const inner = inside({ link: true })
          if (href.startsWith('#book-')) out += `<w:hyperlink w:anchor="${xml(href.slice(1).replaceAll('-', '_'))}">${inner}</w:hyperlink>`
          else if (/^(https?|mailto):/i.test(href) && !inner.includes('<w:hyperlink')) {
            const id = this.#links.get(href) ?? this.#relation('hyperlink', href, true)
            this.#links.set(href, id)
            out += `<w:hyperlink r:id="${id}">${inner}</w:hyperlink>`
          } else out += inside({})
          break
        }
        default: out += this.pictures.has(el) ? this.#picture(el) : inside({})
      }
    }
    return out
  }
  #paragraph(inner: string, s: Spot): string {
    const [line, fill] = COLORS[s.box ?? ''] ?? []
    // In the order the format asks for, or Word calls the file damaged.
    const props = (s.style ? `<w:pStyle w:val="${s.style}"/>` : '') + (s.props ?? '')
      + (s.list ? `<w:numPr><w:ilvl w:val="${Math.min(8, s.list.level)}"/><w:numId w:val="${s.list.id}"/></w:numPr>` : '')
      + (line ? `<w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="${line}"/></w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : '')
      + (s.tight ? '<w:spacing w:after="60"/>' : '') + (s.indent && !s.list ? `<w:ind w:left="${s.indent}"/>` : s.list ? `<w:ind w:left="${s.indent + 360}" w:hanging="360"/>` : '') + (s.center ? '<w:jc w:val="center"/>' : '')
    return `<w:p>${props && `<w:pPr>${props}</w:pPr>`}${inner}</w:p>`
  }

  blocks(nodes: Node[], spot: Spot): string {
    let out = ''
    let line: Node[] = []
    let first = true
    // Only the first paragraph of an item has its number.
    const here = (): Spot => { const s = first || !spot.list ? spot : { ...spot, list: undefined, indent: spot.indent + 360 }; first = false; return s }
    const flush = () => {
      const filled = line.some(n => n.nodeType === 1 || n.nodeValue?.trim())
      if (filled) {
        while (line[0]?.nodeType === 3 && !line[0].nodeValue!.trim()) line.shift()
        const inner = this.#inline(line, { bold: spot.bold }).replace(/^((?:<w:hyperlink[^>]*>)?<w:r>(?:<w:rPr>.*?<\/w:rPr>)?<w:t xml:space="preserve">) /, '$1')
        if (inner) out += this.#paragraph(inner, here())
      }
      line = []
    }
    for (const n of nodes) {
      const el = n.nodeType === 1 ? n as HTMLElement : null
      const display = el?.classList.contains('math') && el.dataset.display !== undefined
      if (!el || (INLINE.has(el.tagName.toUpperCase()) && !display)) { line.push(n); continue }
      flush()
      if (display) { const m = omml(el); out += m ? this.#paragraph(`<m:oMathPara>${m}</m:oMathPara>`, here()) : this.#paragraph(this.#run(el.dataset.tex ?? '', { code: true }), here()); continue }
      const inside = (more: Partial<Spot> = {}) => { const s = here(); return this.blocks([...el.childNodes], { ...s, ...more }) }
      if (el.classList.contains('footnotes') || el.classList.contains('book-title') || el.classList.contains('book-contents')) continue
      if (this.pictures.has(el)) { out += this.#paragraph(this.#picture(el), { ...here(), center: true }); continue }
      const callout = /(?:^|\s)callout-(info|summary|good|warn|bad|example|quote)(?:\s|$)/.exec(el.className)?.[1]
      const tag = el.tagName.toUpperCase()
      if (/^H[1-6]$/.test(tag)) {
        const inner = this.#inline([...el.childNodes], {})
        const embedded = el.closest('.note-embed')
        out += this.#paragraph(el.id ? this.#bookmark(el.id, inner) : inner, embedded ? { ...here(), style: 'Embedded' } : { style: 'Heading' + tag[1], indent: 0 })
      } else if (callout) out += inside({ box: callout, indent: spot.indent + 240 }) + this.#paragraph('', { style: 'Gap', indent: 0 })
      else if (el.classList.contains('callout-title')) out += inside({ bold: true })
      else if (tag === 'BLOCKQUOTE') out += inside({ style: 'Quote', indent: spot.indent + 400 })
      else if (el.classList.contains('note-embed')) out += inside({ indent: spot.indent + 300 })
      else if (tag === 'PRE') out += this.#paragraph(this.#run((el.textContent ?? '').replace(/\r/g, '').replace(/\n$/, ''), {}), { ...here(), style: 'Code' })
      else if (tag === 'UL' || tag === 'OL') out += this.#list(el, here())
      else if (tag === 'TABLE') out += this.#table(el)
      else if (tag === 'HR') out += '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="BFBFBF"/></w:pBdr></w:pPr></w:p>'
      else out += inside()
    }
    flush()
    return out
  }
  #list(el: Element, spot: Spot): string {
    const level = spot.list ? spot.list.level + 1 : 0
    let id = 1
    if (el.tagName.toUpperCase() === 'OL') { this.#lists.push(Number(el.getAttribute('start') ?? 1)); id = this.#lists.length + 1 }
    const indent = spot.list ? spot.indent + 360 : spot.indent
    return [...el.children].map(li => {
      const task = li.classList.contains('task-item')
      return this.blocks([...li.childNodes], { ...spot, tight: true, indent: task ? indent + 360 : indent, list: task ? undefined : { id, level } }) || this.#paragraph('', { ...spot, indent, list: { id, level } })
    }).join('')
  }
  #table(el: Element): string {
    const rows = [...el.querySelectorAll('tr')].filter(r => r.closest('table') === el)
    const width = Math.max(1, ...rows.map(r => r.children.length))
    const cell = Math.floor(TWIPS / width)
    return `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="5000" w:type="pct"/></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${cell}"/>`.repeat(width)}</w:tblGrid>${rows.map(r => {
      const head = [...r.children].every(c => c.tagName.toUpperCase() === 'TH')
      const cells = [...r.children].map(c => {
        const align = /text-align:\s*(center|right)/.exec(c.getAttribute('style') ?? '')?.[1]
        const inner = this.blocks([...c.childNodes], { style: 'Cell', indent: 0, bold: head })
        return `<w:tc><w:tcPr><w:tcW w:w="${cell}" w:type="dxa"/>${head ? '<w:shd w:val="clear" w:color="auto" w:fill="F1F2F3"/>' : ''}</w:tcPr>${(inner || '<w:p><w:pPr><w:pStyle w:val="Cell"/></w:pPr></w:p>').replace(/<\/w:pPr>/g, m => (align ? `<w:jc w:val="${align}"/>` : '') + m)}</w:tc>`
      })
      while (cells.length < width) cells.push(`<w:tc><w:tcPr><w:tcW w:w="${cell}" w:type="dxa"/></w:tcPr><w:p/></w:tc>`)
      return `<w:tr>${head ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${cells.join('')}</w:tr>`
    }).join('')}</w:tbl>${this.#paragraph('', { style: 'Gap', indent: 0 })}`
  }

  file(title: string, lang: string): Uint8Array {
    const chapters = [...this.root.querySelectorAll('.book-chapter')]
    const body = chapters.map(c => this.blocks([...c.childNodes], { indent: 0 })).join('')
    let front = ''
    const cover = this.root.querySelector('.book-title')
    if (cover) front += this.#paragraph(this.#run(title, {}), { style: 'Title', indent: 0 }) + this.#paragraph(this.#run(cover.querySelector('.book-date')?.textContent ?? '', {}), { style: 'Subtitle', indent: 0 })
    const contents = [...this.root.querySelectorAll('.book-contents li')]
    if (contents.length) {
      // Word fills in the numbers of the pages when someone updates it. Until then the lines are there, and lead to their place.
      const lines = contents.map(li => {
        const a = li.querySelector('a')!
        return [Number(/book-level-(\d)/.exec(li.className)?.[1] ?? 1), `<w:hyperlink w:anchor="${xml(a.getAttribute('href')!.slice(1).replaceAll('-', '_'))}">${this.#run(a.textContent ?? '', {})}</w:hyperlink>`] as const
      })
      const begin = '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> TOC \\o "1-2" \\h \\z \\u </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>'
      front += this.#paragraph(this.#run(t`Contents`, {}), { style: 'ContentsTitle', indent: 0, props: cover ? '<w:pageBreakBefore/>' : '' })
        + lines.map(([level, inner], i) => this.#paragraph((i ? '' : begin) + inner, { style: `TOC${level}`, indent: 0 })).join('') + '<w:p><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>'
    }
    const numbers = '<w:sdt><w:sdtContent><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:sdtContent></w:sdt>'
    const section = `<w:sectPr><w:footerReference w:type="default" r:id="rId4"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1418" w:right="1418" w:bottom="1418" w:left="1418" w:header="709" w:footer="709" w:gutter="0"/>${cover ? '<w:titlePg/>' : ''}</w:sectPr>`
    const files: Record<string, Uint8Array> = {}
    const put = (name: string, text: string) => { files[name] = strToU8(HEAD + text) }
    const types = new Set(this.#media.map(m => m.picture.type))
    put('[Content_Types].xml', `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${[...types].map(x => `<Default Extension="${x}" ContentType="image/${x}"/>`).join('')}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>${['styles', 'numbering', 'footnotes', 'footer1'].map(x => `<Override PartName="/word/${x}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${x.replace(/\d/, '')}+xml"/>`).join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`)
    put('_rels/.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`)
    put('docProps/core.xml', `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xml(title)}</dc:title><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>`)
    put('word/document.xml', `<w:document ${NAMES}><w:body>${front}${body}${section}</w:body></w:document>`)
    put('word/footer1.xml', `<w:ftr ${NAMES}>${numbers}</w:ftr>`)
    put('word/_rels/document.xml.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${['styles', 'numbering', 'footnotes', 'footer'].map((x, i) => `<Relationship Id="rId${i + 1}" Type="${REL}${x}" Target="${x === 'footer' ? 'footer1' : x}.xml"/>`).join('')}${this.#rels.join('')}</Relationships>`)
    // Each part has links and pictures of its own.
    if (this.#footnotes.length) put('word/_rels/footnotes.xml.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${this.#rels.join('')}</Relationships>`)
    put('word/footnotes.xml', `<w:footnotes ${NAMES}><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>${this.#footnotes.join('')}</w:footnotes>`)
    put('word/numbering.xml', numbering(this.#lists))
    put('word/styles.xml', styles(lang))
    for (const m of this.#media) files['word/media/' + m.name] = m.picture.data
    return zipSync(files, { level: 6 })
  }
}

function numbering(starts: number[]): string {
  const levels = (of: (level: number) => string) => Array.from({ length: 9 }, (_, i) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/>${of(i)}<w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${360 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`).join('')
  const bullets = levels(i => `<w:numFmt w:val="bullet"/><w:lvlText w:val="${['•', '◦', '▪'][i % 3]}"/>`)
  const numbers = levels(i => `<w:numFmt w:val="${['decimal', 'lowerLetter', 'lowerRoman'][i % 3]}"/><w:lvlText w:val="%${i + 1}."/>`)
  return `<w:numbering ${NAMES}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${bullets}</w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${numbers}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${starts.map((n, i) => `<w:num w:numId="${i + 2}"><w:abstractNumId w:val="1"/>${Array.from({ length: 9 }, (_, l) => `<w:lvlOverride w:ilvl="${l}"><w:startOverride w:val="${n}"/></w:lvlOverride>`).join('')}</w:num>`).join('')}</w:numbering>`
}
function styles(lang: string): string {
  const style = (id: string, name: string, p: string, r = '', more = '<w:basedOn w:val="Normal"/>') => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/>${more}<w:qFormat/>${p && `<w:pPr>${p}</w:pPr>`}${r && `<w:rPr>${r}</w:rPr>`}</w:style>`
  const heading = (n: number, size: number, before: number) => style('Heading' + n, `heading ${n}`, `<w:keepNext/>${n === 1 ? '<w:pageBreakBefore/>' : ''}<w:spacing w:before="${before}" w:after="120"/><w:outlineLvl w:val="${n - 1}"/>`, `<w:b/><w:sz w:val="${size}"/>`, '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/>')
  return `<w:styles ${NAMES}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:lang w:val="${xml(lang)}"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>`
    + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
    + [[1, 36, 0], [2, 28, 320], [3, 24, 260], [4, 22, 220], [5, 22, 200], [6, 22, 200]].map(([n, size, before]) => heading(n!, size!, before!)).join('')
    + style('Title', 'Title', '<w:spacing w:before="4600" w:after="240"/><w:jc w:val="center"/>', '<w:b/><w:sz w:val="60"/>') + style('Subtitle', 'Subtitle', '<w:jc w:val="center"/>', '<w:color w:val="6B7280"/><w:sz w:val="26"/>')
    + style('ContentsTitle', 'TOC Heading', '<w:spacing w:after="200"/>', '<w:b/><w:sz w:val="36"/>')
    + style('TOC1', 'toc 1', `<w:tabs><w:tab w:val="right" w:leader="dot" w:pos="${TWIPS}"/></w:tabs><w:spacing w:before="80" w:after="40"/>`, '<w:b/>') + style('TOC2', 'toc 2', `<w:tabs><w:tab w:val="right" w:leader="dot" w:pos="${TWIPS}"/></w:tabs><w:spacing w:after="40"/><w:ind w:left="300"/>`)
    + style('Quote', 'Quote', '<w:pBdr><w:left w:val="single" w:sz="12" w:space="8" w:color="BFBFBF"/></w:pBdr>', '<w:color w:val="4B5563"/>') + style('Embedded', 'Embedded heading', '<w:spacing w:before="160" w:after="80"/>', '<w:b/>')
    + style('Code', 'Code', '<w:shd w:val="clear" w:color="auto" w:fill="F3F4F6"/><w:spacing w:before="80" w:after="160" w:line="250" w:lineRule="auto"/>', '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:noProof/><w:sz w:val="19"/>')
    + style('Cell', 'Table text', '<w:spacing w:before="30" w:after="30" w:line="250" w:lineRule="auto"/>') + style('Gap', 'Gap', '<w:spacing w:after="0" w:line="160" w:lineRule="exact"/>') + style('FootnoteText', 'footnote text', '<w:spacing w:after="40" w:line="240" w:lineRule="auto"/>', '<w:sz w:val="19"/>')
    + '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="1F5FBF"/><w:u w:val="single"/></w:rPr></w:style>'
    + `<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(x => `<w:${x} w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>`).join('')}</w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`
}

/** `root` is a finished book. `pictures` are its images and diagrams. */
export const wordFile = (root: Element, title: string, pictures: ReadonlyMap<Element, Picture>, lang = 'en'): Uint8Array => new Writer(pictures, root).file(title, lang)
