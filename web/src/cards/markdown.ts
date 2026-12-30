import { t } from '../i18n.ts'
import MarkdownIt from 'markdown-it'
import footnotes from 'markdown-it-footnote'
import { calloutOf } from '../callouts.ts'
import { readOcclusion } from './occlusion.ts'
import { CLOZE } from './parse.ts'
import { isAttachment, isPage, mediaKind } from '../links.ts'
import { findMathSpans } from './math.ts'

/** Raw HTML in notes and AI answers is shown as text, never run. */
const md = new MarkdownIt({ html: false, breaks: true, linkify: true })

// Footnotes jump by script (Html.tsx), because an address like "#fn1" would be taken for a page of the app.
md.use(footnotes)
const noteNumber = (t: { meta: { id: number; subId?: number } }) => t.meta.id + 1
md.renderer.rules.footnote_ref = (tokens, i) => `<sup class="footnote-ref"><a role="button" tabindex="0" data-footnote="${noteNumber(tokens[i]! as never)}">${noteNumber(tokens[i]! as never)}</a></sup>`
md.renderer.rules.footnote_block_open = () => '<section class="footnotes"><ol>\n'
md.renderer.rules.footnote_block_close = () => '</ol></section>\n'
md.renderer.rules.footnote_open = (tokens, i) => `<li data-footnote-text="${noteNumber(tokens[i]! as never)}">`
md.renderer.rules.footnote_close = () => '</li>\n'
md.renderer.rules.footnote_anchor = (tokens, i) => ((tokens[i]!.meta as { subId?: number }).subId ? '' : ` <a role="button" tabindex="0" aria-label="${t`Back to the text`}" data-footnote-back="${noteNumber(tokens[i]! as never)}">↩</a>`)

// "> [!tip] Title" becomes a box.
md.core.ruler.after('block', 'callouts', state => {
  const { tokens } = state
  for (let i = 0; i < tokens.length - 2; i++) {
    const [open, paragraph, inline] = [tokens[i]!, tokens[i + 1]!, tokens[i + 2]!]
    if (open.type !== 'blockquote_open' || paragraph.type !== 'paragraph_open' || inline.type !== 'inline') continue
    const [first = '', ...rest] = inline.content.split('\n')
    const c = calloutOf(first)
    if (!c) continue
    const close = tokens.findIndex((t, n) => n > i && t.type === 'blockquote_close' && t.level === open.level)
    open.tag = tokens[close]!.tag = c.fold ? 'details' : 'div'
    open.attrSet('class', `callout callout-${c.kind}`)
    if (c.fold === '+') open.attrSet('open', '')
    const tag = c.fold ? 'summary' : 'div'
    const title = [new state.Token('callout_title_open', tag, 1), new state.Token('inline', '', 0), new state.Token('callout_title_close', tag, -1)]
    title[0]!.attrSet('class', 'callout-title')
    title[0]!.block = title[2]!.block = true
    title[1]!.content = c.title
    title[1]!.children = []
    inline.content = rest.join('\n')
    if (rest.length) tokens.splice(i + 1, 0, ...title)
    else tokens.splice(i + 1, 3, ...title)
  }
})
md.inline.ruler.before('autolink', 'br', (state, silent) => {
  const m = /^<br\s*\/?>/i.exec(state.src.slice(state.pos, state.pos + 8))
  if (!m) return false
  if (!silent) state.push('hardbreak', 'br', 0)
  state.pos += m[0].length
  return true
})
md.inline.ruler.before('link', 'wikilink', (state, silent) => {
  const m = /^!?\[\[([^[\]\n]+)\]\]/.exec(state.src.slice(state.pos, state.pos + 500))
  if (!m) return false
  if (!silent) {
    const [target = '', alias] = m[1]!.split('|')
    const env = state.env as Env
    const embedded = m[0].startsWith('!') ? env.embed?.(target.trim(), Number(/^\d+/.exec(alias ?? '')?.[0] ?? 0)) : null
    if (embedded) {
      state.push('html_inline', '', 0).content = alias === 'ink' ? embedded.replace(/^<img /, '<img class="ink" ') : embedded
      state.pos += m[0].length
      return true
    }
    const [name = '', ...heading] = target.split('#')
    const link = !(m[0].startsWith('!') && isAttachment(name) && !isPage(name)) && env.note?.(name.trim(), heading.join('#'))
    if (link) state.push('link_open', 'a', 1).attrs = [['href', link]]
    state.push('text', '', 0).content = m[0].startsWith('!') && !link ? `[${target}]` : alias ?? target
    if (link) state.push('link_close', 'a', -1)
  }
  state.pos += m[0].length
  return true
})
// A note on a line of its own is shown in place. Within a sentence it is only a link.
md.block.ruler.before('paragraph', 'note_embed', (state, line, _end, silent) => {
  const m = /^!\[\[([^[\]\n|]+)(?:\|[^[\]\n]*)?\]\]\s*$/.exec(state.src.slice(state.bMarks[line]! + state.tShift[line]!, state.eMarks[line]))
  if (!m) return false
  const [target = '', ...heading] = m[1]!.split('#')
  const found = (state.env as Env).embedNote?.(target.trim(), heading.join('#').trim())
  if (!found) return false
  if (!silent) {
    const t = state.push('html_block', '', 0)
    t.content = `<div class="note-embed"><a class="embed-title" href="${md.utils.escapeHtml(found.href)}">${md.utils.escapeHtml(found.title)}</a>${found.html}</div>\n`
    t.map = [line, line + 1]
    state.line = line + 1
  }
  return true
}, { alt: ['paragraph', 'blockquote'] })
md.inline.ruler.before('emphasis', 'highlight', (state, silent) => {
  if (!state.src.startsWith('==', state.pos)) return false
  const end = state.src.indexOf('==', state.pos + 3)
  if (end < 0 || end > state.posMax) return false
  if (!silent) {
    const max = state.posMax
    state.push('mark_open', 'mark', 1)
    state.pos += 2
    state.posMax = end
    state.md.inline.tokenize(state)
    state.push('mark_close', 'mark', -1)
    state.posMax = max
  }
  state.pos = end + 2
  return true
})
// Images from the internet are never loaded, because that would tell their server about you.
md.renderer.rules.image = (tokens, i, _options, env: Env = {}) => {
  let src = String(tokens[i]!.attrGet('src'))
  try { src = decodeURIComponent(src) } catch { /* a plain % sign */ }
  const local = !/^[a-z][a-z0-9+.-]*:|^\/\//i.test(src)
  const shown = local && env.embed?.(src, Number(/\|(\d+)/.exec(tokens[i]!.content)?.[1] ?? 0))
  if (shown) return shown
  const name = md.utils.escapeHtml(`[${tokens[i]!.content || 'image'}]`)
  // Whoever wants to see it can open it. A link cannot be inside another one.
  const inLink = tokens.slice(0, i).reduce((n, x) => n + (x.type === 'link_open' ? 1 : x.type === 'link_close' ? -1 : 0), 0) > 0
  return /^https?:\/\//i.test(src) && !inLink ? `<a href="${md.utils.escapeHtml(String(tokens[i]!.attrGet('src')))}" target="_blank" rel="noopener noreferrer">${name}</a>` : name
}
md.renderer.rules.link_open = (tokens, i, options, _env, self) => {
  const t = tokens[i]!
  if (!String(t.attrGet('href')).startsWith('#/')) { t.attrSet('target', '_blank'); t.attrSet('rel', 'noopener noreferrer') }
  return self.renderToken(tokens, i, options)
}

interface Env extends Record<PropertyKey, unknown> {
  /** Address of the note or PDF a wikilink points to, or null. */
  note?: (target: string, heading: string) => string | null
  embedNote?: Links['embedNote']
  /** HTML for an embedded file, or null. */
  embed?: (target: string, width: number) => string | null
}
export interface Links {
  note?: (target: string, heading: string) => string | null
  /** Address of a file in the vault, or null. */
  file?: (target: string) => string | null
  /** An embedded note, or the part under a heading, as finished HTML. */
  embedNote?: (target: string, heading: string) => { href: string; title: string; html: string } | null
}

const escape = md.utils.escapeHtml
function mediaHtml(url: string, target: string, width: number): string | null {
  const kind = mediaKind(target)
  const size = width ? ` width="${width}"` : ''
  if (kind === 'image') return `<img src="${escape(url)}" alt="${escape(target.split('/').at(-1)!)}"${size}>`
  return kind && `<${kind} controls preload="metadata" src="${escape(url)}"${size}></${kind}>`
}

/** A picture with boxes over it. The answer takes away one of them, and the others stay. */
function occlusionHtml(text: string, img: (target: string) => string | null, inner: (text: string) => string, style: (state: 'ask' | 'answer' | 'other') => string): string | null {
  const o = readOcclusion(text)
  const picture = o?.boxes.some(b => b.state !== 'other') && img(o.target)
  if (!o || !picture) return null
  const boxes = o.boxes.map(b => `<span ${style(b.state)}left:${b.x}%;top:${b.y}%;width:${b.w}%;height:${b.h}%">${b.state === 'ask' ? '?' : ''}</span>`).join('')
  // A hint stands in the place of the hidden word. Without one there is nothing to say.
  const said = o.boxes.filter(b => b.state === 'answer' || (b.state === 'ask' && !b.text.includes('[...]'))).map(b => inner(b.text)).join('')
  return `${o.before && inner(o.before)}<div class="occlusion" style="position:relative;display:inline-block;max-width:100%">${picture}${boxes}</div>${said}`
}

const clozeHtml = (html: string, spans: Record<'ask' | 'answer' | 'hidden', string>) => html.replace(/(<[^>]*>)|([\uE000-\uE003])/g, (all, tag?: string, mark?: string) => {
  if (tag) return tag.replace(/[\uE000-\uE003]/g, '')
  return mark === CLOZE.ask ? spans.ask : mark === CLOZE.answer ? spans.answer : mark === CLOZE.hidden ? spans.hidden : '</span>'
})

/** Markdown to safe HTML. */
export function render(text: string, links: Links = {}): string {
  const embed: Env['embed'] = (target, width) => {
    const url = links.file?.(target)
    return url ? mediaHtml(url, target, width) : null
  }
  const math = (s: string) => {
    const display = s.startsWith('$$')
    const tex = escape(display ? s.slice(2, -2) : s.slice(1, -1))
    return `<span class="math" data-tex="${tex}"${display ? ' data-display' : ''}>${tex}</span>`
  }
  const inner = (x: string) => renderWithMath(x, { note: links.note, embedNote: links.embedNote, embed }, math)
  return clozeHtml(occlusionHtml(text, target => embed(target, 0), inner, state => `class="box ${state}" style="`) ?? inner(text),
    { ask: '<span class="cloze ask">', answer: '<span class="cloze answer">', hidden: '<span class="cloze">' })
}

/** HTML for Anki, with its notation for formulas. `file` gives the name of an embedded file in the package. */
export function renderForAnki(text: string, file: (target: string) => string | null = () => null): string {
  const embed: Env['embed'] = (target, width) => {
    const name = file(target)
    if (!name) return null
    return mediaKind(target) === 'image' ? mediaHtml(encodeURIComponent(name), target, width) : `[sound:${escape(name)}]`
  }
  const inner = (x: string) => renderWithMath(x, { embed }, s => escape(s.startsWith('$$') ? `\\[${s.slice(2, -2)}\\]` : `\\(${s.slice(1, -1)}\\)`))
  // Anki has none of the styles of Topaz.
  const colors = { ask: 'background:#e5533d;color:#fff;', answer: 'border:2px solid #2e9e5b;', other: 'background:#8a8f98;' }
  const html = occlusionHtml(text, target => embed(target, 0), inner, state => `style="position:absolute;box-sizing:border-box;overflow:hidden;font-weight:bold;${colors[state]}`) ?? inner(text)
  const bold = '<span style="font-weight:bold">'
  return clozeHtml(html, { ask: bold, answer: bold, hidden: '<span>' }).trim().replace(/^<p>((?:(?!<p>)[\s\S])*)<\/p>$/, '$1')
}

/** AI services often write \(...\) and \[...\] instead of dollar signs. */
export const dollarMath = (s: string) => s.replace(/\\\[([\s\S]+?)\\\]/g, (_, x) => `$$${x}$$`).replace(/\\\((.+?)\\\)/g, (_, x: string) => `$${x.trim()}$`)

/** Keeps Markdown from reading formulas like a_1 * b_1 as formatting. */
function renderWithMath(text: string, env: Env, math: (s: string) => string): string {
  const safe = text.replace(/[\uE010\uE011]/g, '')
  const kept: string[] = []
  let out = ''
  let at = 0
  for (const { start, end } of findMathSpans(safe)) {
    out += safe.slice(at, start) + `\uE010${kept.push(safe.slice(start, end)) - 1}\uE011`
    at = end
  }
  return md.render(out + safe.slice(at), env).replace(/(<[^>]*>)|\uE010(\d+)\uE011/g, (all, tag?: string, i?: string) =>
    tag ? all.replace(/\uE010(\d+)\uE011/g, (_, k) => escape(kept[Number(k)] ?? '')) : math(kept[Number(i)] ?? ''))
}
