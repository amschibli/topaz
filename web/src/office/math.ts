/** Formulas of Word and PowerPoint, as TeX. */
import { attr, kid, kids, on } from './package.ts'

const SIGNS: Record<string, string> = { '\\': '\\backslash ', '{': '\\{', '}': '\\}', $: '\\$', '%': '\\%', '&': '\\&', '#': '\\#', _: '\\_', '^': '\\hat{}', '~': '\\sim ', '−': '-', '⋅': '\\cdot ', '×': '\\times ', '÷': '\\div ' }
const plain = (s: string) => s.replace(/[\\{}$%&#_^~−⋅×÷]/g, c => SIGNS[c]!)
const LARGE: Record<string, string> = { '∑': '\\sum', '∏': '\\prod', '∐': '\\coprod', '∫': '\\int', '∬': '\\iint', '∭': '\\iiint', '∮': '\\oint', '⋃': '\\bigcup', '⋂': '\\bigcap', '⋁': '\\bigvee', '⋀': '\\bigwedge' }
const ACCENTS: Record<string, string> = { '\u0302': '\\hat', '\u0303': '\\tilde', '\u0304': '\\bar', '\u0305': '\\overline', '\u0307': '\\dot', '\u0308': '\\ddot', '\u20D7': '\\vec', '\u20D6': '\\overleftarrow', '\u030C': '\\check', '\u0306': '\\breve' }
const FUNCTIONS = /^(sin|cos|tan|cot|sec|csc|sinh|cosh|tanh|coth|arcsin|arccos|arctan|log|ln|lg|exp|lim|min|max|sup|inf|det|dim|gcd|ker|arg)$/
const EDGES: Record<string, string> = { '{': '\\{', '}': '\\}', '‖': '\\|', '⌈': '\\lceil', '⌉': '\\rceil', '⌊': '\\lfloor', '⌋': '\\rfloor', '⟨': '\\langle', '⟩': '\\rangle', '〈': '\\langle', '〉': '\\rangle', '': '.' }

const all = (e: Element | null): string => kids(e).map(tex).join('')
const part = (e: Element, name: string) => `{${all(kid(e, name))}}`
const chr = (e: Element, props: string, name: string, otherwise: string) => { const c = kid(e, props, name); return c ? attr(c, 'val') ?? '' : otherwise }

export function tex(e: Element): string {
  switch (e.localName) {
    case 'r': {
      const text = kids(e, 't').map(x => x.textContent ?? '').join('')
      if (kid(e, 'rPr', 'nor')) return `\\text{${plain(text)}}`
      return FUNCTIONS.test(text.trim()) ? `\\${text.trim()} ` : plain(text)
    }
    case 'f': return chr(e, 'fPr', 'type', 'bar') === 'lin' ? `${part(e, 'num')}/${part(e, 'den')}` : `\\frac${part(e, 'num')}${part(e, 'den')}`
    case 'sSup': return `${part(e, 'e')}^${part(e, 'sup')}`
    case 'sSub': return `${part(e, 'e')}_${part(e, 'sub')}`
    case 'sSubSup': return `${part(e, 'e')}_${part(e, 'sub')}^${part(e, 'sup')}`
    case 'sPre': return `{}_${part(e, 'sub')}^${part(e, 'sup')}${part(e, 'e')}`
    case 'rad': return on(kid(e, 'radPr', 'degHide')) || !kid(e, 'deg')?.children.length ? `\\sqrt${part(e, 'e')}` : `\\sqrt[${all(kid(e, 'deg'))}]${part(e, 'e')}`
    case 'nary': {
      const sign = chr(e, 'naryPr', 'chr', '∫')
      const [low, high] = [all(kid(e, 'sub')), all(kid(e, 'sup'))]
      return `${LARGE[sign] ?? plain(sign)}${low && `_{${low}}`}${high && `^{${high}}`}${part(e, 'e')}`
    }
    case 'd': {
      const edge = (s: string) => EDGES[s] ?? s
      return `\\left${edge(chr(e, 'dPr', 'begChr', '('))}${kids(e, 'e').map(all).join(`\\middle${edge(chr(e, 'dPr', 'sepChr', '|')) || '|'}`)}\\right${edge(chr(e, 'dPr', 'endChr', ')'))}`
    }
    case 'func': return `${all(kid(e, 'fName'))}${part(e, 'e')}`
    case 'acc': return `${ACCENTS[chr(e, 'accPr', 'chr', '\u0302')] ?? '\\hat'}${part(e, 'e')}`
    case 'bar': return `${chr(e, 'barPr', 'pos', 'bot') === 'top' ? '\\overline' : '\\underline'}${part(e, 'e')}`
    case 'limLow': return /^\\(lim|min|max|sup|inf) $/.test(all(kid(e, 'e'))) ? `${all(kid(e, 'e')).trim()}_${part(e, 'lim')}` : `\\underset${part(e, 'lim')}${part(e, 'e')}`
    case 'limUpp': return `\\overset${part(e, 'lim')}${part(e, 'e')}`
    case 'm': return `\\begin{matrix}${kids(e, 'mr').map(r => kids(r, 'e').map(all).join('&')).join('\\\\')}\\end{matrix}`
    case 'eqArr': return `\\begin{aligned}${kids(e, 'e').map(all).join('\\\\')}\\end{aligned}`
    default: return /Pr$/.test(e.localName) ? '' : all(e)
  }
}
