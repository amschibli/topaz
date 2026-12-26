import { expect, it } from 'vitest'
import { batchesOf, blocksOf, partOf, sortOut, wanted, type Problem } from '../src/grammar/text.ts'

const texts = (s: string) => blocksOf(s).map(b => b.text)
/** What LanguageTool reads. */
const seen = (s: string) => partOf(s).pieces.map(p => ('text' in p ? p.text : p.interpretAs ?? '')).join('')
const whole = (s: string) => partOf(s).pieces.map(p => ('text' in p ? p.text : p.markup)).join('')

it('splits a note into what is checked by itself', () => {
  const note = '---\ntitle: Some thing\n---\n# A heading\nThe first line\nand the second.\n\n- [ ] a task\n  that goes on\n- another\n\n```sh\nrm -rf thing\n```\n\n| Name | Some value |\n|---|---|\n| one two | three |\n\n> [!note] A callout\n> with text\n\n    indented code\n\n---\n12 34\n'
  expect(texts(note)).toEqual(['A heading', 'The first line\nand the second.', 'a task\n  that goes on', 'another', 'Name', 'Some value', 'one two', 'three', '[!note] A callout\n> with text'])
  for (const b of blocksOf(note)) expect(note.slice(b.from, b.from + b.text.length)).toBe(b.text)
  expect(blocksOf(note).map(b => b.prose)).toEqual([false, true, false, false, false, false, false, false, true])
  // Not closed: everything after it is code.
  expect(texts('One thing\n~~~\ncode here')).toEqual(['One thing'])
  expect(texts('$$\nx = y\n$$\nText after')).toEqual(['Text after'])
  expect(texts('')).toEqual([])
})
it('leaves out signs, code and addresses', () => {
  expect(seen('This is **bold**, _soft_ and ==marked== snake_case.')).toBe('This is bold, soft and marked snake_case.')
  expect(seen('Run `ls -la` in [[Notes/Linux|my note]], see [[Other]] or [the page](https://example.com/a_(b)).')).toBe('Run X1 in my note, see X1 or the page.')
  expect(seen('Write to ana@example.com #todo now 📅 2026-12-26')).toBe('Write to X1  now ')
  expect(seen('Question here::Answer here <!--SR:!2026-01-01,3,250-->')).toBe('Question here\n\nAnswer here ')
  expect(seen('It costs $5 and $6. The sum $a+b$ is right.[^1]')).toBe('It costs $5 and $6. The sum X1 is right.')
  expect(seen('[!note] A callout\n> with text ^abc')).toBe(' A callout\nwith text')
  expect(seen('Edit /etc/nginx/nginx.conf and notes.md')).toBe('Edit X1 and X1')
  expect(seen('1 < 2, <b>fat</b> ![[a.png]] ![alt](b.png)')).toBe('1 < 2, fat  ')
})
it('never sends a secret, nor what is in code', () => {
  const sent = (s: string) => JSON.stringify(partOf(s).pieces)
  expect(sent('The password: hunter2-Xy9! is old')).not.toContain('hunter2')
  expect(sent('Use `curl -u me:topsecret1` for it')).not.toContain('topsecret1')
  expect(sent('Open https://me:pw12345@example.com/private now')).not.toContain('pw12345')
  // Every place stays where it is.
  for (const s of ['The password: hunter2-Xy9! is old', 'Use `curl` and [[a|b]] **c**', 'x']) expect(whole(s)).toHaveLength(s.length)
})
const problem = (from: number, to: number, extra: Partial<Problem> = {}): Problem => ({ from, to, message: 'm', short: '', rule: 'R', kind: 'grammar', instead: [], ...extra })
it('puts several blocks into one request and finds each place again', () => {
  const list = ['He go home.', 'Run `x` now.', 'The the end.']
  const [b, ...more] = batchesOf(list)
  expect(more).toEqual([])
  const all = b!.pieces.map(p => ('text' in p ? p.text : p.markup)).join('')
  const at = (word: string) => { const i = all.indexOf(word); return problem(i, i + word.length) }
  const found = sortOut(b!, [at('go'), at('The the'), problem(all.indexOf('Run'), all.indexOf('now')), problem(9, 15)])
  // One of them was about the code, one about two blocks.
  expect(found.map((f, i) => f.map(p => list[i]!.slice(p.from, p.to)))).toEqual([['go'], [], ['The the']])
  expect(batchesOf(['a'.repeat(9000), 'b'.repeat(9000), 'c'.repeat(20_000)]).map(x => x.blocks.length)).toEqual([1, 1])
})
it('follows the wishes of the user', () => {
  const block = { from: 0, text: '', prose: false }
  const ok = (p: Partial<Problem>, word: string, prose = false) => wanted(problem(0, 1, p), word, { ...block, prose }, new Set(['topaz']), new Set(['OFF']))
  expect([ok({ rule: 'OFF' }, 'x'), ok({}, 'x')]).toEqual([false, true])
  expect(['Topaz', 'eth0', 'camelCase', 'NGINX', 'my_var', 'Speling'].map(w => ok({ kind: 'spelling' }, w))).toEqual([false, false, false, false, false, true])
  // A point of a list may begin with a small letter.
  expect([ok({ rule: 'UPPERCASE_SENTENCE_START' }, 'a'), ok({ rule: 'UPPERCASE_SENTENCE_START' }, 'a', true)]).toEqual([false, true])
})
