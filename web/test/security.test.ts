// @vitest-environment jsdom
/** Foreign text must never become a script, and never hold up the app. */
import MarkdownIt from 'markdown-it'
import { expect, it } from 'vitest'
import { withoutComments } from '../../shared/comments.ts'
import { htmlToMarkdown } from '../src/cards/convert.ts'
import { render } from '../src/cards/markdown.ts'
import { convert } from '../src/clip/convert.ts'
import { readingHtml } from '../src/Reading.tsx'

/** The same numbers each time, but spread well. */
function random(seed: number) {
  return (n: number) => {
    seed = (seed + 0x6D2B79F5) | 0
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return Math.floor((((x ^ (x >>> 14)) >>> 0) / 4294967296) * n)
  }
}
const some = (r: (n: number) => number, bits: string[], most: number) => Array.from({ length: 2 + r(most) }, () => bits[r(bits.length)]!).join('')

const BITS = ['<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '<svg onload=alert(1)>', '<a href="javascript:alert(1)">x</a>', '"', "'", '`', '```', '\n', '\n\n', ' ', '[', ']', '(', ')', '](', '![', '[[', ']]', '![[', '|', '#', '$', '$$', '\\', '<', '>',
  '&quot;', '&#34;', 'javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'java\tscript:alert(1)', '&#106;avascript:alert(1)', 'data:text/html,x', 'vbscript:x', 'https://a.example/', 'onmouseover=alert(1)', ' x=" onclick="alert(1)', '\uE000', '\uE001', '\uE002', '\uE003',
  '\uE0100\uE011', '\uE010', '\uE011', '> [!tip]', '> ', '- ', '| a | b |\n|---|---|\n| ', '[^1]', '\n[^1]: ', '==', '**', '<br>', '<!--', '-->', '%%', 'pic.png', 'Note', '```mermaid\n', '```base\n', 'title "', '|300', '\u0000', '::', '{{c1::', '}}', '#/x', 'mailto:a@b.c']
const links = {
  note: (n: string) => '#/' + encodeURIComponent(n), file: (n: string) => '/api/attachment?path=' + encodeURIComponent(n),
  embedNote: (n: string) => ({ href: '#/' + encodeURIComponent(n), title: n, html: render(n) }),
}
function harm(html: string): string | null {
  for (const el of new DOMParser().parseFromString(html, 'text/html').body.querySelectorAll('*')) {
    if (/^(script|iframe|object|embed|form|base|meta|link|style|svg|math|template)$/i.test(el.tagName)) return el.tagName
    for (const a of el.attributes) {
      if (/^(on|style$|srcdoc$|formaction$)/i.test(a.name)) return a.name
      if (/^(href|src|action)$/i.test(a.name) && /^[\s\x00-\x1f]*(javascript|vbscript|data|file):/i.test(a.value)) return a.value
      // Another server would learn when a note is read.
      if (a.name === 'src' && !a.value.startsWith('/api/attachment?')) return a.value
    }
  }
  return null
}
it('never makes a script or a foreign picture out of a note, a card or a web page', () => {
  const r = random(20261225)
  const by = [...['[a](https://x "t $" onmouseover=alert(1) x$")', '![[a" onerror="alert(1).png]]', '```x" onclick="alert(1)\na\n```', '![x](//evil.example/a.png)', '![a](data:image/svg+xml,<svg onload=alert(1)>)'], ...Array.from({ length: 1200 }, () => some(r, BITS, 14))]
  for (const text of by) {
    expect(harm(render(text, links)), text).toBeNull()
    expect(harm(readingHtml(text, links)), text).toBeNull()
    expect(harm(render(htmlToMarkdown(text), links)), text).toBeNull()
  }
  for (const text of by.slice(0, 250)) expect(harm(render(convert({ url: 'https://a.example/x', title: text, html: `<article>${text}</article>`, selection: '' }, false).markdown, links)), text).toBeNull()
  // Math placeholders inside link titles must not break out of title="..." or strip rel="noopener noreferrer".
  const a = new DOMParser().parseFromString(render('[text](https://example.com "$a$")', links), 'text/html').querySelector('a')!
  expect(a.getAttribute('rel')).toBe('noopener noreferrer')
  expect(a.getAttribute('target')).toBe('_blank')
}, 30_000)

it('hides a comment wherever a complete Markdown reader sees one', () => {
  const md = new MarkdownIt({ html: true })
  const hidden = (text: string) => {
    const found: string[] = []
    const walk = (tokens: ReturnType<typeof md.parse>) => { for (const x of tokens) { if (/^html_/.test(x.type)) for (const c of x.content.matchAll(/<!--([\s\S]*?)(?:-->|$)/g)) found.push(...c[1]!.match(/S\d+E/g) ?? []); if (x.children) walk(x.children) } }
    walk(md.parse(text, {}))
    return found
  }
  const r = random(7)
  const bits = ['`', '``', '```', '```\n', '~~~\n', '\n', '\n\n', ' ', 'word', '```js\n', '\n> ', '\n- ', '\n1. ', '\n  ', '\\', '\n```\n', '\n~~~\n', '\n````\n', '\n> ```\n', '\n- ```\n', '%%']
  let comments = 0
  const shown: string[] = []
  for (let i = 0; i < 20_000; i++) {
    let k = 0
    const text = Array.from({ length: 2 + r(9) }, () => (r(4) ? bits[r(bits.length)]! : `${r(3) ? '' : '\n'}<!-- S${++k}E${r(4) ? '' : '\nmore'} -->`)).join('')
    const [should, out] = [hidden(text), withoutComments(text)]
    comments += should.length
    if (should.some(s => out.includes(s))) shown.push(text)
  }
  expect(comments).toBeGreaterThan(10_000)
  // A few in nonsense such as "```js ``` <!-- a -->``` in one line". The writer sees them the same way when reading.
  expect(shown.length, shown.slice(0, 5).join('\n=====\n')).toBeLessThan(40)
}, 30_000)
it('hides comments, but not those in code', () => {
  for (const [text, left] of [
    ['a <!-- b --> c %% d %% e', 'a  c  e'], ['`<!-- a -->` <!-- b -->', '`<!-- a -->` '], ['```\n<!-- a -->\n```\n<!-- b -->', '```\n<!-- a -->\n```\n'], ['```\n<!-- a -->', '```\n<!-- a -->'],
    ['- ```\n  x\n  ```\n<!-- b -->', '- ```\n  x\n  ```\n'], ['> ```\n<!-- b -->', '> ```\n'], ['```text\n```js\n```\n<!-- b -->', '```text\n```js\n```\n'], ['```a``` b\n<!-- c -->', '```a``` b\n'],
    ['\\`<!-- b -->\\`', '\\`\\`'], ['a\n<!-- b\n\nc', 'a\n'], ['a\n%% b\n\nc', 'a\n'], ['use <!-- to begin', 'use <!-- to begin'], ['100 %% sure', '100 %% sure'], ['~~~\r\n%% a %%\r\n~~~\r\n%% b %%', '~~~\r\n%% a %%\r\n~~~\r\n'],
  ]) expect(withoutComments(text!), text).toBe(left)
})
it('takes no more time for text that was made to be slow', () => {
  for (const bit of ['<!--', 'a <!--', '`', '``x ', '%% ', '```\n', '> ```\n', '\\`', '- ```\nx\n', '$a ', 'x $a', '\\$', '$`']) {
    const text = bit.repeat(200_000 / bit.length)
    const from = performance.now()
    withoutComments(text)
    if (bit.includes('$')) render(text)
    expect(performance.now() - from, bit).toBeLessThan(1500)
  }
}, 30_000)
