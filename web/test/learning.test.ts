import { afterEach, describe, expect, it, vi } from 'vitest'
import { render } from '../src/cards/markdown.ts'
import { CLOZE } from '../src/cards/parse.ts'
import { compareAnswer, expectedAnswer } from '../src/cards/typed.ts'
import { LinkIndex, relink } from '../src/links.ts'
import { aliasesOf } from '../src/meta.ts'
import { listen, Speaker, speakable } from '../src/voice.ts'

describe('callouts and footnotes', () => {
  it('shows callouts as boxes', () => {
    expect(render('> [!tip] **Good** idea\n> text\n> - a')).toMatch(/<div class="callout callout-good">\s*<div class="callout-title"><strong>Good<\/strong> idea<\/div>\s*<p>text<\/p>\s*<ul>/)
    expect(render('> [!faq]-\n> hidden')).toMatch(/<details class="callout callout-warn">\s*<summary class="callout-title">Faq<\/summary>\s*<p>hidden<\/p>\s*<\/details>/)
    expect(render('> [!note]+ Only a title')).toMatch(/<details class="callout callout-info" open="">\s*<summary class="callout-title">Only a title<\/summary>\s*<\/details>/)
    expect(render('> [!note] a\n>\n> > [!bug] b\n> > c').match(/class="callout /g)).toHaveLength(2)
    expect(render('> [!<img src=x>] a')).not.toMatch(/<img|callout/)
    expect(render('> plain')).toBe('<blockquote>\n<p>plain</p>\n</blockquote>\n')
  })
  it('numbers footnotes without addresses', () => {
    const html = render('a[^x] b[^y] c[^x]\n\n[^y]: Y\n[^x]: **X**')
    expect(html).toMatch(/a<sup class="footnote-ref"><a role="button" tabindex="0" data-footnote="1">1<\/a><\/sup> b<sup[^]*data-footnote="2">2/)
    expect(html).toMatch(/data-footnote-text="1"><p><strong>X<\/strong>/)
    expect(html).not.toMatch(/href|id="/)
    expect(render('x[^none]')).toContain('[^none]')
  })
})

describe('aliases', () => {
  const note = (path: string, text: string) => ({ path, text })
  it('reads them from the properties', () => {
    expect(aliasesOf(note('A.md', '---\naliases: [ATP, "Adenosine: x"]\n---\n'))).toEqual(['ATP', 'Adenosine: x'])
    expect(aliasesOf(note('A.md', '---\r\nalias: one, two\r\n---\r\n'))).toEqual(['one', 'two'])
    expect(aliasesOf(note('A.md', '---\naliases:\n  - Zelle\n  - 5\n---\n'))).toEqual(['Zelle', '5'])
    expect(aliasesOf(note('A.md', '---\naliases:\n---\naliases: no'))).toEqual([])
  })
  it('finds notes by alias, but a real name wins', () => {
    const ix = new LinkIndex(['Energy.md', 'b/Cell.md'], [['ATP', 'Energy.md'], ['cell', 'Energy.md']])
    expect(ix.resolve('atp', 'x.md')).toBe('Energy.md')
    expect(ix.resolve('Cell', 'x.md')).toBe('b/Cell.md')
    expect(ix.linkText('b/Cell.md', '')).toBe('Cell')
  })
  it('leaves links by alias alone when the note is renamed', () => {
    expect(relink([note('A.md', '---\naliases: [X]\n---\n'), note('B.md', '[[X]] [[A]]')], new Map([['A.md', 'C.md']]))).toEqual(new Map([['B.md', '[[X]] [[C]]']]))
  })
})

describe('typed answers', () => {
  const v = (typed: string, expected: string) => compareAnswer(typed, expected).verdict
  it('judges short answers', () => {
    expect([v(' the  Cat.', 'The cat'), v('car', 'car, automobile'), v('chlorophyl', 'chlorophyll'), v('', 'x'), v('ano', 'año'), v('x', '$x$')]).toEqual(['right', 'part', 'different', 'none', 'different', 'none'])
    const c = compareAnswer('chlorofyll', 'chlorophyll')
    expect(c.typed).toEqual([{ text: 'chloro', ok: true }, { text: 'f', ok: false }, { text: 'yll', ok: true }])
    expect(c.expected).toEqual([{ text: 'chloro', ok: true }, { text: 'ph', ok: false }, { text: 'yll', ok: true }])
  })
  it('takes the hidden words of a cloze, without formatting', () => {
    expect(expectedAnswer({ back: `The ${CLOZE.answer}**green**${CLOZE.end} and ${CLOZE.answer}red${CLOZE.end} one` })).toBe('green, red')
    expect(expectedAnswer({ back: 'see [[Note|this]] *or* a_1 and __b__' })).toBe('see this or a_1 and b')
    expect(expectedAnswer({ back: 'Oxygen [[School/Book 1.pdf#page=12&selection=1,0,4,3|Book 1, page 12]]' })).toBe('Oxygen')
  })
})

describe('voice', () => {
  afterEach(() => vi.unstubAllGlobals())
  function voices() {
    const said: { text: string; onend: () => void; onstart: () => void }[] = []
    vi.stubGlobal('window', { speechSynthesis: {} })
    vi.stubGlobal('speechSynthesis', { speak: (u: never) => said.push(u), cancel: vi.fn() })
    vi.stubGlobal('SpeechSynthesisUtterance', class { text: string; constructor(t: string) { this.text = t } })
    return said
  }
  it('reads whole sentences while the answer arrives', async () => {
    const said = voices()
    const s = new Speaker('en', () => {})
    s.update('Plants use li'); s.update('Plants use light. They'); s.update('Plants use light. They **grow**')
    expect(said.map(u => u.text)).toEqual(['Plants use light.'])
    let over = false
    void s.end().then(() => { over = true })
    expect(said.map(u => u.text)).toEqual(['Plants use light.', 'They grow'])
    said[0]!.onend(); await Promise.resolve(); expect(over).toBe(false)
    said[1]!.onend(); await s.finished; await Promise.resolve(); expect(over).toBe(true)
  })
  it('goes on after an interruption, and when there is nothing to say', async () => {
    voices()
    const s = new Speaker('en', () => {})
    s.update('One. Two. '); s.cancel(); s.update('One. Two. Three. ')
    await s.end()
    await new Speaker('en', () => {}).end()
  })
  it('says text, not markup', () => {
    expect(speakable('## Why\n- **a** [[N|note]] and [x](http://y)\n```js\ncode\n```\nend')).toBe('Why a note and x end')
  })
  it('explains why it cannot listen', async () => {
    let r: any
    vi.stubGlobal('window', { SpeechRecognition: class { constructor() { r = this } start() {} abort() { r.onend() } } })
    const ear = listen('de-DE', () => {})
    r.onresult({ results: [[{ transcript: 'hallo' }], [{ transcript: ' du' }]] }); r.onend()
    expect(await ear.text).toBe('hallo du')
    const second = listen('de-DE', () => {})
    r.onerror({ error: 'not-allowed' })
    await expect(second.text).rejects.toThrow(/microphone/)
    const third = listen('de-DE', () => {})
    third.stop()
    expect(await third.text).toBe('')
  })
})
