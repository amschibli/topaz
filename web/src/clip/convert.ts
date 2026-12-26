/** Turns a web page into a clean note. Loaded only when a page is saved. */
import { Readability } from '@mozilla/readability'
import TurndownService from 'turndown'

/** What the button in the browser sends. The HTML is foreign and is only ever read, never shown. */
export interface Page { url: string; title: string; html: string; /** HTML of the selected part, or empty. */ selection: string }
export interface Article { title: string; author: string; published: string; description: string; markdown: string }

const one = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()
const web = (href: string, base: string): string | null => {
  try { const u = new URL(href, base); return /^(https?|mailto):$/.test(u.protocol) ? u.href.replace(/[()\s<>]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase()) : null } catch { return null }
}
/** The language of a code block, from the many ways in which pages say it. */
function languageOf(pre: Element): string {
  for (const el of [pre.querySelector('code'), pre, pre.parentElement, pre.parentElement?.parentElement]) {
    const given = el?.getAttribute('data-lang') ?? el?.getAttribute('data-language') ?? /(?:^|\s)(?:language|lang|highlight-source|highlight|brush:)[-\s]?([\w+#-]+)/.exec(el?.getAttribute('class') ?? '')?.[1]
    if (given && /^[\w+#-]{1,20}$/.test(given) && !/^(source|text|none|plaintext|default|wrapper|block)$/i.test(given)) return given.toLowerCase()
  }
  return ''
}

/** Makes the parts simple that would otherwise get lost: code, formulas, addresses and pictures. */
function prepare(doc: Document, url: string) {
  const base = web(doc.querySelector('base[href]')?.getAttribute('href') ?? '', url) ?? url
  for (const el of doc.querySelectorAll('base, script:not([type^="math/tex"]), style, noscript, template, dialog, [aria-hidden=true].anchor, .headerlink')) el.remove()
  const formula = (el: Element, tex: string, block: boolean) => {
    const code = doc.createElement('code')
    code.setAttribute('data-math', block ? 'block' : 'inline')
    code.textContent = tex.trim().replace(/^\{\\(?:displaystyle|textstyle) ?([^]*)\}$/, '$1').trim()
    el.replaceWith(code)
  }
  for (const el of doc.querySelectorAll('.katex-display, .katex, .mwe-math-element, math, script[type^="math/tex"]')) {
    if (!doc.contains(el)) continue
    const math = el.matches('math') ? el : el.querySelector('math')
    const tex = el.matches('script') ? el.textContent : el.querySelector('annotation[encoding="application/x-tex"]')?.textContent ?? math?.getAttribute('alttext')
    if (tex) formula(el, tex, el.matches('.katex-display, script[type*="display"]') || math?.getAttribute('display') === 'block')
  }
  for (const pre of doc.querySelectorAll('pre')) {
    const language = languageOf(pre)
    for (const el of pre.querySelectorAll('button, .lineno, .linenos, .line-number, .line-numbers-rows, .gutter')) el.remove()
    for (const br of pre.querySelectorAll('br')) br.replaceWith('\n')
    // Some pages put each line into an element of its own.
    if (!pre.textContent?.includes('\n')) for (const line of pre.querySelectorAll('div, .line, .code-line, li')) line.append('\n')
    const code = doc.createElement('code')
    if (language) code.setAttribute('data-lang', language)
    code.textContent = pre.textContent!.replace(/\n+$/, '')
    pre.replaceChildren(code)
  }
  for (const a of doc.querySelectorAll('h1 a, h2 a, h3 a, h4 a, h5 a, h6 a')) if (/^[#¶§🔗\s]*$/u.test(a.textContent ?? '') && !a.querySelector('img')) a.remove()
  for (const a of doc.querySelectorAll('a[href]')) { const to = web(a.getAttribute('href')!, base); if (to) a.setAttribute('href', to); else a.removeAttribute('href') }
  for (const img of doc.querySelectorAll('img')) {
    const src = [img.getAttribute('data-src'), img.getAttribute('data-original'), img.getAttribute('src'), img.getAttribute('srcset')?.trim().split(/\s/)[0]].find(s => s && !s.startsWith('data:'))
    const to = src && web(src, base)
    // Single pixels only count visitors.
    if (to && !['0', '1'].includes(img.getAttribute('width') ?? '')) { img.setAttribute('src', to); img.removeAttribute('srcset') } else img.remove()
  }
}

const turndown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '*', hr: '---' })
const escape = turndown.escape.bind(turndown)
// Text of a page must not turn into HTML, tags, formulas or comments of the note.
turndown.escape = s => escape(s).replace(/<(?=[\w/!?])/g, '\\<').replace(/(^|\s)#(?=[\p{L}\p{N}_/-])/gu, '$1\\#').replace(/\$(?=\S)/g, '\\$').replace(/%%/g, '\\%\\%')
turndown.remove(['button', 'input', 'select', 'textarea', 'form'] as never)
const cell = (s: string) => s.trim().replace(/\s*\n+\s*/g, ' ').replace(/(?<!\\)\|/g, '\\|')
turndown.addRule('formula', { filter: n => n.nodeName === 'CODE' && n.hasAttribute('data-math'), replacement: (_c, n) => { const tex = n.textContent ?? ''; return (n as Element).getAttribute('data-math') === 'block' ? `\n\n$$\n${tex}\n$$\n\n` : `$${tex}$` } })
turndown.addRule('code', { filter: n => n.nodeName === 'PRE', replacement: (_c, n) => {
  const text = n.textContent ?? ''
  const fence = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map(m => m[0].length + 1)))
  return text.trim() ? `\n\n${fence}${(n as Element).querySelector('code')?.getAttribute('data-lang') ?? ''}\n${text}\n${fence}\n\n` : ''
} })
turndown.addRule('link', { filter: 'a', replacement: (content, n) => {
  const href = (n as Element).getAttribute('href')
  const text = content.trim().replace(/\s*\n+\s*/g, ' ')
  // A picture that leads to a larger one stays a picture.
  return !text || !href || (n as Element).querySelector('img') ? content : `[${text}](${href})`
} })
turndown.addRule('picture', { filter: 'img', replacement: (_c, n) => `![${one((n as Element).getAttribute('alt')).replace(/[[\]|]/g, '')}](${(n as Element).getAttribute('src')})` })
turndown.addRule('video', { filter: ['iframe', 'video'], replacement: (_c, n) => { const to = web((n as Element).getAttribute('src') ?? '', 'invalid:'); return to ? `\n\n[Video](${to})\n\n` : '' } })
turndown.addRule('strike', { filter: ['del', 's'], replacement: c => (c.trim() ? `~~${c}~~` : '') })
turndown.addRule('mark', { filter: 'mark', replacement: c => (c.trim() ? `==${c}==` : '') })
turndown.addRule('item', { filter: 'li', replacement: (content, n) => {
  const list = n.parentNode as Element | null
  const sign = list?.nodeName === 'OL' ? `${Number(list.getAttribute('start') ?? 1) + [...list.children].indexOf(n as Element)}. ` : '- '
  return sign + content.trim().replace(/\n{3,}/g, '\n\n').replace(/\n(?=[^\n])/g, '\n' + ' '.repeat(sign.length)) + (n.nextSibling ? '\n' : '')
} })
turndown.addRule('cell', { filter: ['td', 'th'], replacement: (content, n) => ` ${cell(content)} |` + '  |'.repeat(Math.min(20, Number((n as Element).getAttribute('colspan') ?? 1) || 1) - 1) })
turndown.addRule('row', { filter: 'tr', replacement: (content, n) => {
  const row = n as HTMLTableRowElement
  if (!content.trim()) return ''
  const first = row.closest('table')?.querySelector('tr') === row
  return `\n|${content}` + (first ? '\n|' + ' --- |'.repeat(content.match(/(?<!\\)\|/g)?.length ?? 1) : '')
} })
turndown.addRule('rows', { filter: ['thead', 'tbody', 'tfoot'], replacement: c => c })
turndown.addRule('caption', { filter: 'caption', replacement: c => (c.trim() ? `\n\n${c.trim()}\n\n` : '') })
turndown.addRule('table', { filter: 'table', replacement: c => `\n\n${c.trim()}\n\n` })

const meta = (doc: Document, ...names: string[]) => { for (const n of names) { const v = one(doc.querySelector(`meta[property="${n}"], meta[name="${n}"], meta[itemprop="${n}"]`)?.getAttribute('content')); if (v) return v } return '' }

export function convert(page: Page, onlySelection: boolean): Article {
  // A document made like this runs no scripts and loads no pictures.
  const doc = new DOMParser().parseFromString(page.html, 'text/html')
  const heading = one(doc.querySelector('h1')?.textContent)
  const site = meta(doc, 'og:site_name')
  let title = meta(doc, 'og:title') || one(page.title) || heading
  // "Install Debian - The Example Blog"
  if (heading && title.startsWith(heading)) title = heading
  else if (site && new RegExp(`\\s[-–—|·:]\\s*${site.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i').test(title)) title = title.slice(0, -site.length).replace(/\s[-–—|·:]\s*$/, '')
  const date = meta(doc, 'article:published_time', 'datePublished', 'date') || doc.querySelector('time[datetime]')?.getAttribute('datetime') || ''
  const info = { title, author: meta(doc, 'author', 'article:author'), published: /^\d{4}-\d\d-\d\d/.exec(date)?.[0] ?? '', description: meta(doc, 'og:description', 'description') }
  if (/^https?:/.test(info.author)) info.author = ''
  let body: Element
  if (onlySelection && page.selection) {
    const part = new DOMParser().parseFromString(page.selection, 'text/html')
    prepare(part, page.url)
    body = part.body
  } else {
    prepare(doc, page.url)
    const whole = doc.querySelector('article, main, [role=main]') ?? doc.body
    const spare = whole.cloneNode(true) as Element
    const found = new Readability(doc, { serializer: n => n as Element, keepClasses: false, charThreshold: 200 }).parse()
    info.author ||= one(found?.byline).replace(/^(by|von)\s+/i, '').slice(0, 100)
    body = found?.content ?? spare
  }
  let markdown = turndown.turndown(body as HTMLElement).replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim()
  // The title is already the name of the note.
  const first = /^#{1,2} (.+)\n*/.exec(markdown)
  if (first && one(first[1]!.replace(/\\/g, '')).toLowerCase() === title.toLowerCase()) markdown = markdown.slice(first[0].length)
  return { ...info, markdown }
}
