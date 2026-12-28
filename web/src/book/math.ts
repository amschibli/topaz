/** Formulas for Word. KaTeX also writes them as MathML, and that is close to what Word wants. */
export const xml = (s: string) => s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const run = (text: string, plain = false) => (text ? `<m:r>${plain ? '<m:rPr><m:sty m:val="p"/></m:rPr>' : ''}<w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/></w:rPr><m:t xml:space="preserve">${xml(text)}</m:t></m:r>` : '')
const OPEN = '([{⟨⌈⌊|‖∣∥'
const CLOSE: Record<string, string> = { '(': ')', '[': ']', '{': '}', '⟨': '⟩', '⌈': '⌉', '⌊': '⌋', '|': '|', '‖': '‖', '∣': '∣', '∥': '∥' }
const BIG = /^[∑∏∐∫∬∭∮⋃⋂⨁⨂⋁⋀]$/
const text = (e: Element | undefined) => (e?.textContent ?? '').trim()

function all(list: Element[]): string {
  let out = ''
  for (let i = 0; i < list.length; i++) {
    const e = list[i]!
    // A sum or an integral takes what follows it.
    const base = e.localName === 'mrow' && e.children.length === 1 ? e.children[0]! : e
    if (/^(munderover|munder|mover|msubsup|msub|msup)$/.test(base.localName) && BIG.test(text(base.children[0]))) {
      const [sign, a, b] = [...base.children]
      const low = /^(munderover|munder|msubsup|msub)$/.test(base.localName) ? a : undefined
      const high = /^(munderover|msubsup)$/.test(base.localName) ? b : low ? undefined : a
      const next = list[i + 1]
      const rest = next && next.localName !== 'mo' ? (i++, one(next)) : ''
      out += `<m:nary><m:naryPr><m:chr m:val="${xml(text(sign))}"/><m:limLoc m:val="${/^mu|^mo/.test(base.localName) ? 'undOvr' : 'subSup'}"/>${low ? '' : '<m:subHide m:val="1"/>'}${high ? '' : '<m:supHide m:val="1"/>'}</m:naryPr><m:sub>${low ? one(low) : ''}</m:sub><m:sup>${high ? one(high) : ''}</m:sup><m:e>${rest}</m:e></m:nary>`
      continue
    }
    // Brackets that grow with what is in them.
    if (e.localName === 'mo' && e.getAttribute('fence') === 'true' && OPEN.includes(text(e)) && text(e)) {
      let depth = 0
      const end = list.findIndex((x, n) => {
        if (n <= i || x.localName !== 'mo' || x.getAttribute('fence') !== 'true') return false
        if (text(x) === CLOSE[text(e)] || (!text(x) && n === list.length - 1)) return depth-- === 0
        if (text(x) === text(e)) depth++
        return false
      })
      if (end > 0) {
        out += `<m:d><m:dPr><m:begChr m:val="${xml(text(e))}"/><m:endChr m:val="${xml(text(list[end]))}"/></m:dPr><m:e>${all(list.slice(i + 1, end))}</m:e></m:d>`
        i = end
        continue
      }
    }
    out += one(e)
  }
  return out
}
const box = (tag: string, e: Element | undefined) => `<m:${tag}>${e ? one(e) : ''}</m:${tag}>`
function one(e: Element): string {
  const c = [...e.children]
  switch (e.localName) {
    case 'mi': return run(e.textContent ?? '', e.getAttribute('mathvariant') === 'normal' || (e.textContent ?? '').length > 1)
    case 'mn': case 'mo': return run((e.textContent ?? '').replace(/[\u2061-\u2064]/g, ''), true)
    case 'mtext': case 'ms': return run(e.textContent ?? '', true)
    case 'mspace': return /^(0|-)/.test(e.getAttribute('width') ?? '0') && !/^0\.[3-9]/.test(e.getAttribute('width') ?? '') ? '' : run(' ', true)
    case 'annotation': case 'mphantom': return ''
    case 'mfrac': return `<m:f>${e.getAttribute('linethickness') === '0px' ? '<m:fPr><m:type m:val="noBar"/></m:fPr>' : ''}${box('num', c[0])}${box('den', c[1])}</m:f>`
    case 'msqrt': return `<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e>${all(c)}</m:e></m:rad>`
    case 'mroot': return `<m:rad>${box('deg', c[1])}${box('e', c[0])}</m:rad>`
    case 'msup': return `<m:sSup>${box('e', c[0])}${box('sup', c[1])}</m:sSup>`
    case 'msub': return `<m:sSub>${box('e', c[0])}${box('sub', c[1])}</m:sSub>`
    case 'msubsup': return `<m:sSubSup>${box('e', c[0])}${box('sub', c[1])}${box('sup', c[2])}</m:sSubSup>`
    case 'munder': return text(c[1]) === '\u23df' ? `<m:groupChr><m:groupChrPr><m:chr m:val="\u23df"/></m:groupChrPr>${box('e', c[0])}</m:groupChr>` : /^[_\u0332\u203e\u2015]$/.test(text(c[1])) ? `<m:bar><m:barPr><m:pos m:val="bot"/></m:barPr>${box('e', c[0])}</m:bar>` : `<m:limLow>${box('e', c[0])}${box('lim', c[1])}</m:limLow>`
    case 'mover': {
      const sign = text(c[1])
      const accent: Record<string, string> = { '^': '\u0302', 'ˆ': '\u0302', '~': '\u0303', '˜': '\u0303', '→': '\u20d7', '⃗': '\u20d7', '˙': '\u0307', '¨': '\u0308', '´': '\u0301', '`': '\u0300', 'ˇ': '\u030c', '˘': '\u0306' }
      if (/^[¯ˉ‾―_\u0304\u0305]$/.test(sign)) return `<m:bar><m:barPr><m:pos m:val="top"/></m:barPr>${box('e', c[0])}</m:bar>`
      if (accent[sign]) return `<m:acc><m:accPr><m:chr m:val="${accent[sign]}"/></m:accPr>${box('e', c[0])}</m:acc>`
      if (sign === '\u23de') return `<m:groupChr><m:groupChrPr><m:chr m:val="\u23de"/><m:pos m:val="top"/></m:groupChrPr>${box('e', c[0])}</m:groupChr>`
      return `<m:limUpp>${box('e', c[0])}${box('lim', c[1])}</m:limUpp>`
    }
    case 'munderover': return `<m:limUpp><m:e><m:limLow>${box('e', c[0])}${box('lim', c[1])}</m:limLow></m:e>${box('lim', c[2])}</m:limUpp>`
    case 'mtable': {
      const rows = c.filter(x => x.localName === 'mtr' || x.localName === 'mlabeledtr')
      const width = Math.max(1, ...rows.map(r => r.children.length))
      return `<m:m><m:mPr><m:mcs><m:mc><m:mcPr><m:count m:val="${width}"/><m:mcJc m:val="center"/></m:mcPr></m:mc></m:mcs></m:mPr>${rows.map(r => `<m:mr>${Array.from({ length: width }, (_, i) => `<m:e>${r.children[i] ? all([...r.children[i].children]) : ''}</m:e>`).join('')}</m:mr>`).join('')}</m:m>`
    }
    default: return c.length ? all(c) : run(e.textContent ?? '', true)
  }
}

/** A formula that KaTeX has drawn into `el`. Null if it has a mistake. */
export function omml(el: Element): string | null {
  const math = el.querySelector('semantics')
  if (!math) return null
  const inner = all([...math.children])
  return inner && `<m:oMath>${inner}</m:oMath>`
}
