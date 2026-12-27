import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
// @ts-expect-error It is a script without types.
import { german } from '../../scripts/website/german.mjs'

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
  const same = /^(?:a|\(hover: hover\).*|Topaz|GitHub|Topaz ·|·|Chloroplast|10 min|10\s+min|\d.*|6 CO₂.*|[\s\u0001·.]+)$/
  expect([...shown, ...written].map(s => s.trim()).filter(s => s && !same.test(s.replaceAll('\u0001', '').trim()) && s.replaceAll('\u0001', '').trim())).toEqual([])
})
