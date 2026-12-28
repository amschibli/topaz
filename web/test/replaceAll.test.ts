import { describe, expect, it } from 'vitest'
import { around, findAll, insteadOf, MOST, patternOf, placesIn, replaced, type Look } from '../src/replaceAll.ts'

const look = (find: string, more: Partial<Look> = {}): Look => ({ find, replace: '', matchCase: false, words: false, keepCase: false, folder: '', ...more })
const all = (text: string, l: Look) => replaced(text, placesIn(text, patternOf(l)!), l)

describe('replacing in all notes', () => {
  it('takes every sign as it is', () => {
    expect(all('a.b axb (a.b)', look('a.b', { replace: '$1$&\\n' }))).toBe('$1$&\\n axb ($1$&\\n)')
    for (const sign of ['[', '\\', '^', '$', '*', '+', '?', '{', '}', '|', '/', '-', '#']) expect(all(`x${sign}y`, look(sign, { replace: '_' }))).toBe('x_y')
    expect(patternOf(look(''))).toBeNull()
  })
  it('knows whole words, also with umlauts, and upper case', () => {
    expect(all('Rat, Raten, Vorrat, Rat', look('rat', { replace: 'Tipp', words: true }))).toBe('Tipp, Raten, Vorrat, Tipp')
    expect(all('über überall Über', look('über', { replace: 'x', words: true, matchCase: true }))).toBe('x überall Über')
    expect(all('ÜBER', look('über', { replace: 'x' }))).toBe('x')
  })
  it('keeps capital letters if asked to', () => {
    const l = look('apfel', { replace: 'birne', keepCase: true })
    expect(all('apfel Apfel APFEL', l)).toBe('birne Birne BIRNE')
    expect(insteadOf('Apfel', { ...l, replace: '' })).toBe('')
    expect(all('1a A', look('1a', { replace: 'x', keepCase: true }))).toBe('x A')
  })
  it('never touches the times of flashcards', () => {
    const card = '2026::Year\n<!--SR:!2026-12-28,3,250-->\r\n'
    expect(all(card, look('2026', { replace: '2027' }))).toBe('2027::Year\n<!--SR:!2026-12-28,3,250-->\r\n')
    expect(all(card, look('SR:!', { replace: '' }))).toBe(card)
  })
  it('knows what is in a link', () => {
    const links = (text: string) => placesIn(text, patternOf(look('plan'))!).map(p => p.link)
    expect(links('plan [[Plan]] [[Plan|the plan]] [[Other#Plan b]]')).toEqual([false, true, true, false, true])
    expect(links('[plan](files/plan_(1).pdf) https://example.com/plan and plan')).toEqual([false, true, true, false])
    expect(links('![[plan.png]] `[[plan]]`')).toEqual([true, false])
  })
  it('stays in the folder, sorts, and stops when it is too much', () => {
    const notes = [{ path: 'B/x.md', text: 'one one' }, { path: 'A.md', text: 'one' }, { path: 'Bb/y.md', text: 'one' }, { path: 'C.md', text: 'two' }]
    expect(findAll(notes, look('one')).found.map(f => [f.path, f.places.length])).toEqual([['A.md', 1], ['B/x.md', 2], ['Bb/y.md', 1]])
    expect(findAll(notes, look('one', { folder: 'B' })).count).toBe(2)
    const many = findAll([{ path: 'a.md', text: 'e'.repeat(MOST * 3) }, ...notes], look('e'))
    expect([many.tooMany, many.count]).toEqual([true, MOST + 1])
  })
  it('shows the line around a place', () => {
    const text = 'first\n  before word after\r\nlast'
    const p = { from: text.indexOf('word'), to: text.indexOf('word') + 4, link: false }
    expect(around(text, p)).toEqual({ before: 'before ', after: ' after' })
    expect(around('word', { from: 0, to: 4, link: false })).toEqual({ before: '', after: '' })
    expect(around('x'.repeat(200) + 'w' + 'y'.repeat(200), { from: 200, to: 201, link: false })).toEqual({ before: '…' + 'x'.repeat(50), after: 'y'.repeat(80) + '…' })
  })
})
