import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
// @ts-expect-error It is a script without types.
import { german } from '../../scripts/website/german.mjs'
// @ts-expect-error It is a script without types.
import { guide } from '../../scripts/website/guide.mjs'

const read = (name: string) => readFileSync(new URL('../../website/' + name, import.meta.url), 'utf8')
const { page, missing, left } = german(read('index.html')) as { page: string; missing: string[]; left: string }

it('the German page is made from the English one as it is now. If not: npm run website', () => {
  expect(missing).toEqual([])
  expect(read('de/index.html') === page).toBe(true)
  expect(page).not.toContain('ß')
})
it('nothing on it is still English', () => {
  const body = left.slice(left.indexOf('<body')).replace(/<!--[\s\S]*?-->/g, '')
  const [html, script] = [body.slice(0, body.indexOf('<script>')), body.slice(body.indexOf('<script>')).replace(/^\s*\/\/.*$/gm, '')]
  const shown = [...html.replace(/<(symbol|pre)[\s\S]*?<\/\1>/g, '').matchAll(/>([^<>]+)<|(?:aria-label|alt|title)="([^"]+)"/g)].map(m => (m[1] ?? m[2])!)
  const written = [...script.matchAll(/'([^'\n]*)'|`([^`]*)`/g)].map(m => (m[1] ?? m[2])!).filter(s => /\b(?:the|a|an|your|you|with|of|and|it|is|in|to)\b/i.test(s.replace(/<[^>]*>|\$\{[^}]*\}/g, ' ')))
  const same = /^(?:a|\(hover: hover\).*|Topaz|GitHub|Windows|Mac|Linux|Android|Ubuntu, Debian, Mint|Fedora, openSUSE|Topaz ·|·|Chloroplast|10 min|10\s+min|\d.*|[\s\u0001·.]+)$/
  expect([...shown, ...written].map(s => s.trim()).filter(s => s && !same.test(s.replaceAll('\u0001', '').trim()) && s.replaceAll('\u0001', '').trim())).toEqual([])
})
it('the guides are made from scripts/website/guide.mjs as it is now, with names that the app has. If not: npm run website', () => {
  expect(read('guide/index.html') === guide(0)).toBe(true)
  expect(read('de/anleitung/index.html') === guide(1)).toBe(true)
  for (const page of [guide(0), guide(1)] as string[]) {
    expect(page).not.toMatch(/undefined|[{}]\w+ \w+[{}]/)
    const ids = [...page.matchAll(/ id="([^"]+)"/g)].map(m => m[1])
    expect(ids).toHaveLength(10)
    expect([...page.matchAll(/href="#([^"]+)"/g)].map(m => m[1]).filter(id => !ids.includes(id))).toEqual([])
  }
})
it('the pages about contact and privacy say the same, and their links on the website lead somewhere', () => {
  const pages = { 'index.html': read('index.html'), 'de/index.html': read('de/index.html'), 'contact/index.html': read('contact/index.html'), 'de/kontakt/index.html': read('de/kontakt/index.html'), 'guide/index.html': read('guide/index.html'), 'de/anleitung/index.html': read('de/anleitung/index.html') }
  for (const [name, html] of Object.entries(pages)) {
    for (const [, to] of html.matchAll(/(?:href|src|srcset)="([^":#]+)(?:#[^"]*)?"|url\(([^)]+\.woff2)\)/g)) {
      if (to) expect(() => read(new URL(to.endsWith('/') ? to + 'index.html' : to, 'https://x/' + name).pathname.slice(1)), `${to} in ${name}`).not.toThrow()
    }
    expect(html).not.toContain('ß')
  }
  const [en, de] = [pages['contact/index.html'], pages['de/kontakt/index.html']]
  const shape = (s: string) => [...s.slice(s.indexOf('<main')).matchAll(/<(h2|p)>/g)].map(m => m[1])
  expect(shape(en)).toEqual(shape(de))
})

it('offers the files that a release has', () => {
  const read = (path: string) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8')
  const files = (text: string, pattern: RegExp) => [...new Set([...text.matchAll(pattern)].map(m => m[1]!))].sort()
  const offered = files(read('website/index.html'), /releases\/latest\/download\/([\w.-]+)/g)
  expect(offered).toHaveLength(7)
  expect(offered).toEqual(files(read('.github/workflows/publish.yml'), /take '[^']+' (\S+)/g))
})
