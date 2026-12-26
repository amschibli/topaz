import { describe, expect, it } from 'vitest'
import { render } from '../src/cards/markdown.ts'
import { parseNote } from '../src/cards/parse.ts'
import { DEFAULTS as CARDS } from '../src/cards/settings.ts'
import { niceMax, statsOf } from '../src/cards/stats.ts'
import { linksFor } from '../src/embeds.ts'
import { LinkIndex } from '../src/links.ts'
import { sectionOf } from '../src/outline.ts'
import type { Note } from '../src/vault.ts'

describe('embedded notes', () => {
  const vaultOf = (texts: Record<string, string>) => ({
    notes: new Map(Object.entries(texts).map(([path, text]) => [path, { path, text, base: null, rev: 0, seen: 0 } as unknown as Note])), links: new LinkIndex(Object.keys(texts)), findFile: () => null, fileUrl: (p: string) => p,
  })
  const show = (texts: Record<string, string>, text: string) => render(text, linksFor(vaultOf(texts), 'Main.md'))
  it('shows a note on its own line, and a link within a sentence', () => {
    const texts = { 'Main.md': '', 'F/A.md': '---\nx: 1\n---\n**hi** <!-- no -->' }
    const html = show(texts, 'before\n![[A]]\nafter ![[A]].')
    expect(html).toMatch(/<p>before<\/p>\s*<div class="note-embed"><a class="embed-title" href="#\/F\/A\.md">A<\/a><p><strong>hi<\/strong>/)
    expect(html).toMatch(/after <a href="#\/F\/A.md">A<\/a>\./)
    expect(html).not.toMatch(/x: 1|no --/)
  })
  it('stops when a note contains itself', () => {
    expect(show({ 'Main.md': '', 'A.md': 'a\n\n![[A]]' }, '![[A]]').match(/note-embed/g)).toHaveLength(3)
  })
  it('shows nothing dangerous and keeps missing notes as text', () => {
    expect(show({ 'Main.md': '', 'A.md': '<img src=x onerror=1>' }, '![[A]]')).not.toMatch(/<img/)
    expect(show({ 'Main.md': '' }, '![[Nope]]')).toMatch(/\[Nope\]/)
    expect(show({ 'Main.md': '', 'A.md': '# B' }, '![[A#C]]')).not.toMatch(/note-embed/)
  })
  it('leaves code alone and renders formulas', () => {
    expect(show({ 'Main.md': '', 'A.md': 'x' }, '```\n![[A]]\n```')).not.toMatch(/note-embed/)
    expect(show({ 'Main.md': '', 'A.md': '$a_1$' }, '$b_2$\n\n![[A]]').match(/data-tex="(a_1|b_2)"/g)).toHaveLength(2)
  })
  it('finds sections and blocks', () => {
    const t = '# A\nx\n## B\ny\n### C\nz\n## D\nw ^one\n\n- p\n- q ^two\n\npara\nmore\n\n^three'
    expect(sectionOf(t, 'b')).toBe('## B\ny\n### C\nz\n')
    expect(sectionOf(t, 'A#D')).toMatch(/^## D/)
    expect(sectionOf(t, 'B#D#A')).toBeNull()
    expect(sectionOf(t, '^one')).toBe('w')
    expect(sectionOf(t, '^two')).toBe('- q')
    expect(sectionOf(t, '^three')?.trim()).toBe('para\nmore')
    expect(sectionOf(t, '^none')).toBeNull()
  })
})

describe('statistics', () => {
  const text = '#flashcards\n\na::1\n<!--SR:!2026-01-01,4,250-->\n\nb::1\n<!--SR:!2026-01-12,30,250-->\n\nc::1\n\nd::1\n<!--SR:!2027-01-01,300,250-->\n'
  it('counts cards and days', () => {
    const s = statsOf(parseNote('N.md', text, CARDS), { '2026-01-10': [5, 1], '2026-01-09': [5, 0], '2026-01-07': [3, 3] }, '2026-01-11')
    expect(s).toMatchObject({ fresh: 1, young: 1, mature: 2, streak: 2 })
    expect(s.ahead.slice(0, 3).map(x => x.count)).toEqual([1, 1, 0])
    expect(s.behind.at(-2)).toEqual({ day: '2026-01-10', count: 5 })
    expect(s.remembered).toBeCloseTo(1 - 4 / 13)
  })
  it('has no share without answers', () => { expect(statsOf([], {}, '2026-01-11')).toMatchObject({ remembered: null, streak: 0 }) })
  it('ends the axis at a round, even number', () => { expect([0, 1, 3, 7, 11, 95, 130].map(niceMax)).toEqual([2, 2, 4, 8, 20, 100, 200]) })
})
