// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { exportNotes } from '../src/cards/convert.ts'
import { listenQueue } from '../src/cards/listen.ts'
import { render } from '../src/cards/markdown.ts'
import { OcclusionDialog } from '../src/cards/OcclusionDialog.tsx'
import { boxesOf, readOcclusion, type Box } from '../src/cards/occlusion.ts'
import { putBoxes } from '../src/cards/occlusionEdit.ts'
import { parseNote, writeSchedule } from '../src/cards/parse.ts'
import { DEFAULTS as S } from '../src/cards/settings.ts'
import { expectedAnswer } from '../src/cards/typed.ts'
import { readingHtml } from '../src/Reading.tsx'
import type { Vault } from '../src/vault.ts'

const LIST = '- ==Aorta== %%box 12 30 20 8%%\n- ==Left ventricle== %%box 40 55 15 10.5%%'
const NOTE = `#flashcards/bio\n\n![[heart.png]]\n${LIST}\n`
const read = (text: string) => parseNote('a.md', text, S)
const links = { file: (x: string) => '/f/' + x }
const dom = (html: string) => { const d = document.createElement('div'); d.innerHTML = html; return d }

describe('a picture with hidden parts', () => {
  it('is one card per box, also for the plugin', () => {
    const [q] = read(NOTE)
    expect([q!.type, q!.cards.map(expectedAnswer)]).toEqual(['cloze', ['Aorta', 'Left ventricle']])
    expect(boxesOf(q!)!.boxes.map(b => [b.label, b.x, b.y, b.w, b.h])).toEqual([['Aorta', 12, 30, 20, 8], ['Left ventricle', 40, 55, 15, 10.5]])
  })
  it('covers everything, asks for one, and gives nothing away', () => {
    const [q] = read(NOTE)
    const front = dom(render(q!.cards[1]!.front, links))
    expect(front.querySelector('.occlusion img')!.getAttribute('src')).toBe('/f/heart.png')
    expect([...front.querySelectorAll('.box')].map(b => b.className)).toEqual(['box other', 'box ask'])
    expect(front.querySelector<HTMLElement>('.ask')!.style.left).toBe('40%')
    expect(front.textContent!.trim()).toBe('?')
    const back = dom(render(q!.cards[1]!.back, links))
    expect([...back.querySelectorAll('.box')].map(b => b.className)).toEqual(['box other', 'box answer'])
    expect(back.textContent!.trim()).toBe('Left ventricle')
  })
  it('shows a hint and the text above the picture', () => {
    const [q] = read('#flashcards\n\n**Name it**\n![](pics/a%20b.png)\n- ==Aorta;;large vessel== %%box 1 1 5 5%%\n')
    const front = dom(render(q!.cards[0]!.front, links))
    expect(front.querySelector('strong')!.textContent).toBe('Name it')
    expect(front.querySelector('img')!.getAttribute('src')).toBe('/f/pics/a b.png')
    expect(front.textContent).toContain('large vessel')
    expect(front.textContent).not.toContain('Aorta')
  })
  it('leaves everything else as it was', () => {
    for (const other of ['![[a.png]]\nThe ==x== here', '![[a.png]]\n- ==x==', '- ==x== %%box 1 1 5 5%%', '![[a.pdf]]\n- ==x== %%box 1 1 5 5%%', '![[a.png]]\n- ==x== %%box 90 1 50 5%%', '![[a.png]]\n- ==x== %%box 1 1 0 5%%', '![[a.png]]\n- ==x== %%box 1 1 5 "%%']) expect(readOcclusion(other), other).toBeNull()
    // Without the file, the blanks are still there to answer.
    expect(render(read(NOTE)[0]!.cards[0]!.front, { file: () => null })).toContain('cloze ask')
    const reading = readingHtml(NOTE, links)
    expect(reading).toContain('Aorta')
    expect(reading).not.toContain('box 12')
  })
  it('is not read aloud, and goes to Anki with the picture covered', () => {
    const qs = read(NOTE)
    expect(listenQueue(qs, '', '2026-12-20', 'all', 9)).toEqual([])
    const { notes, media } = exportNotes(qs, S, t => 'Files/' + t)
    expect(notes.map(n => n.kind)).toEqual(['basic', 'basic'])
    expect(new Set(notes.map(n => n.id)).size).toBe(2)
    expect(notes[0]!.front).toContain('<img src="heart.png"')
    expect(notes[0]!.front).toContain('position:absolute')
    expect(notes[0]!.front).not.toContain('Aorta')
    expect(notes[0]!.back).toContain('Aorta')
    expect(notes[0]!.back).not.toContain('Left ventricle')
    expect(media).toEqual([{ name: 'heart.png', path: 'Files/heart.png' }])
  })
})

describe('changing boxes', () => {
  const box = (label: string, x = 1): Box => ({ label, x, y: 2, w: 10, h: 4.04 })
  it('adds cards at the end, with a tag if there is none', () => {
    const next = putBoxes('a.md', '# Heart\n\n![[heart.png]]\n', null, 'heart.png', [box('Aorta'), box('Vein', 50)], S)
    expect(next).toBe('# Heart\n\n![[heart.png]]\n\n#flashcards\n\n![[heart.png]]\n- ==Aorta== %%box 1 2 10 4%%\n- ==Vein== %%box 50 2 10 4%%\n')
  })
  it('keeps each date with its own box', () => {
    const due = (d: string) => ({ due: d, interval: 5, ease: 250 })
    let text = writeSchedule(NOTE, read(NOTE)[0]!, 0, due('2027-01-01'), S)
    text = writeSchedule(text, read(text)[0]!, 1, due('2027-02-02'), S) + '\nafter\n'
    const q = read(text)[0]!
    const [, second] = boxesOf(q)!.boxes
    const next = putBoxes('a.md', text, q, 'heart.png', [box('New'), { ...second!, x: 41 }], S)
    expect(read(next)[0]!.cards.map(c => [expectedAnswer(c), c.schedule?.due])).toEqual([['New', undefined], ['Left ventricle', '2027-02-02']])
    expect(next.endsWith('-->\n\nafter\n')).toBe(true)
    // Another name for the same place is still the same card.
    const renamed = putBoxes('a.md', text, q, 'heart.png', boxesOf(q)!.boxes.map(b => ({ ...b, label: b.label + ' 1' })), S)
    expect(read(renamed)[0]!.cards.map(c => c.schedule?.due)).toEqual(['2027-01-01', '2027-02-02'])
  })
  it('keeps hints, tags, ids and line breaks', () => {
    const text = '#flashcards\r\n\r\n#flashcards/x ![[heart.png]]\r\n- ==A;;hint== %%box 1 1 5 5%% ^abc\r\n\r\nend'
    const q = read(text)[0]!
    expect(q.decks).toEqual(['flashcards/x'])
    expect(putBoxes('a.md', text, q, 'heart.png', [...boxesOf(q)!.boxes, box('B')], S)).toBe('#flashcards\r\n\r\n#flashcards/x ![[heart.png]]\r\n- ==A;;hint== %%box 1 1 5 5%%\r\n- ==B== %%box 1 2 10 4%% ^abc\r\n\r\nend')
  })
  it('takes any name', () => {
    for (const label of ['a::b', 'x == y', '50 %% of it', 'a ;; b', 'std:::string', '#tag', '<!-- x -->', '1;;x', 'a\nb', '{{c}}', '[[Heart]]', 'Vein']) {
      const next = putBoxes('a.md', NOTE, null, 'heart.png', [box(label), box('Vein')], S)
      expect(read(next).map(q => q.cards.length), label).toEqual([2, 2])
    }
    for (const label of ['', '  ', '==']) expect(() => putBoxes('a.md', NOTE, null, 'heart.png', [box(label)], S)).toThrow(/needs an answer/)
  })
  it('says so if the plugin does not know such blanks', () => {
    expect(() => putBoxes('a.md', NOTE, null, 'heart.png', [box('A')], { ...S, clozePatterns: ['{{[123;;]answer[;;hint]}}'] })).toThrow()
  })
})

describe('the window', () => {
  let root: Root
  let box: HTMLElement
  let text: string
  const vault = () => ({ notes: new Map([['a.md', { path: 'a.md', text }]]), files: new Map([['heart.png', 'e'], ['x.pdf', 'e']]), fileUrl: (p: string) => '/f/' + p, update: (_: string, f: () => string) => { text = f() } }) as unknown as Vault
  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    HTMLDialogElement.prototype.showModal ??= function () { this.open = true }
    root = createRoot(document.body.appendChild(box = document.createElement('div')))
  })
  afterEach(async () => { await act(async () => root.unmount()); box.remove() })
  const open = () => act(async () => { root.render(<OcclusionDialog vault={vault()} path="a.md" config={{ settings: S, problem: null }} onClose={() => {}} onSaved={() => {}} />) })
  const save = () => act(async () => { box.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
  const type = (el: HTMLInputElement, v: string) => act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) })
  const point = (el: Element, kind: string, x: number, y: number) => act(async () => { el.dispatchEvent(Object.assign(new MouseEvent(kind, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }), { pointerId: 1 })) })

  it('draws a box, asks for its name and saves', async () => {
    text = '# Heart\n\n![[heart.png]]\n'
    await open()
    const stage = box.querySelector('.occlusion-stage')!
    stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100 }) as DOMRect
    await point(stage, 'pointerdown', 60, 50); await point(stage, 'pointermove', 20, 10); await point(stage, 'pointerup', 20, 10)
    // A click alone is no box.
    await point(stage, 'pointerdown', 150, 50); await point(stage, 'pointerup', 150, 50)
    expect(box.querySelectorAll('.box')).toHaveLength(1)
    await save()
    expect(box.querySelector('[role=alert]')!.textContent).toMatch(/needs an answer/)
    await type(box.querySelector('li input')!, 'Aorta')
    await point(box.querySelector('.box')!, 'pointerdown', 30, 20); await point(stage, 'pointermove', 40, 20); await point(stage, 'pointerup', 40, 20)
    await save()
    expect(text).toContain('- ==Aorta== %%box 15 10 20 40%%')
  })
  it('opens boxes that are there, and works with keys alone', async () => {
    text = NOTE
    await open()
    expect([...box.querySelectorAll<HTMLInputElement>('li input')].map(i => i.value)).toEqual(['Aorta', 'Left ventricle'])
    const key = (k: string, shiftKey = false) => act(async () => { box.querySelector('.box')!.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey, bubbles: true })) })
    await key('ArrowRight'); await key('ArrowDown', true)
    await act(async () => box.querySelectorAll<HTMLElement>('li button')[1]!.click())
    await save()
    expect(text).toBe('#flashcards/bio\n\n![[heart.png]]\n- ==Aorta== %%box 13 30 20 9%%\n')
  })
  it('says when there is no picture', async () => {
    text = 'x ![[x.pdf]]'
    await open()
    expect(box.textContent).toContain('There is no picture')
    expect(box.querySelector('.primary')).toBeNull()
  })
})
