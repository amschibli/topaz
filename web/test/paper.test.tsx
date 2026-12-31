// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../src/api.ts'
import { parseNote } from '../src/cards/parse.ts'
import { DEFAULTS } from '../src/cards/settings.ts'
import type { FileTexts } from '../src/fileTexts.ts'
import { OldExam } from '../src/learn/OldExam.tsx'
import { again, cardsNote, clock, paperOf, paperText, scoreOf, setPaper, timeLeft, type Paper } from '../src/learn/paper.ts'
import type { Vault } from '../src/vault.ts'

const T0 = Date.UTC(2026, 11, 31, 12)
const paper = (o: Partial<Paper> = {}): Paper => ({
  title: 'Biology: Cells', files: ['Exam.pdf'], minutes: 45, started: null, ended: null, checks: null, answers: ['', ''],
  tasks: [{ number: '1', text: 'Explain osmosis.', points: 4, solution: 'Water moves.' }, { number: '', text: 'Which gas?', points: 1, solution: '' }], ...o,
})

describe('an old exam', () => {
  it('knows the time that is left', () => {
    expect(timeLeft(paper())).toBeNull()
    expect(timeLeft(paper({ started: T0, minutes: null }), T0)).toBeNull()
    expect(timeLeft(paper({ started: T0 }), T0 + 46 * 60_000)).toBe(-60_000)
    expect([clock(3_909_000), clock(309_000), clock(9_000), clock(-5)]).toEqual(['1:05:09', '5:09', '0:09', '0:00'])
  })
  it('counts only what was assessed', () => {
    expect(scoreOf(paper({ checks: [{ points: 2.5, good: '', missing: '', cards: [] }, null] }))).toEqual({ points: 2.5, most: 4, open: 1 })
    expect(again(paper({ started: 1, ended: 2, answers: ['a', 'b'], checks: [null, null] }))).toEqual(paper())
  })
  it('becomes a note, with its cards in another', () => {
    const p = paper({ answers: ['a::b\n\nc', ' '], checks: [{ points: 2, good: 'Yes', missing: 'More', cards: [] }, null] })
    const text = paperText(p, { about: 'About', files: ['[[Exam.pdf]]'] })
    expect(text).toContain('# Biology: Cells\n\n*About*\n\n[[Exam.pdf]]\n\n## Task 1 (2 of 4 points)\n\nExplain osmosis.\n\n**My answer**\n\n> a::b\n>\n> c\n\n**Right:** Yes\n\n**Missing:** More\n\n**Solution**\n\n> Water moves.\n\n## Task 2 (Not checked)')
    expect(text).toContain('**No answer**')
    const cards = cardsNote('Old/X Flashcards.md', 'C::B', '[[X]]', [{ front: 'Q', back: 'A' }, { front: 'Q2', back: 'one\n\ntwo' }], DEFAULTS)
    const found = parseNote('Old/X Flashcards.md', cards, DEFAULTS)
    expect(found.map(q => [q.cards[0]!.front, q.decks[0]])).toEqual([['Q', 'flashcards/C-B'], ['Q2', 'flashcards/C-B']])
  })
  it('is only read if it is whole', () => {
    for (const bad of ['{', 'null', '{"tasks":[]}', JSON.stringify(paper({ answers: [] }))]) { localStorage.setItem('topaz-paper:bad', bad); expect(paperOf('bad')).toBeNull() }
  })
})

describe('the page of an old exam', () => {
  let root: Root
  let box: HTMLElement
  let n = 0
  let db: string
  let notes: Map<string, { path: string; text: string }>
  let opened: string[]
  const show = async () => {
    const vault = { notes, files: new Map([['Exam.pdf', 'e']]), create: (path: string, text: string) => notes.set(path, { path, text }) } as unknown as Vault
    const texts = { state: { reading: false, done: 0, total: 0 }, subscribe: () => () => {}, of: () => ['1. Explain osmosis.'], docs: () => [{ path: 'Exam.pdf', text: '1. Explain osmosis.', starts: [0] }], stop() {} } as unknown as FileTexts
    root = createRoot(document.body.appendChild(box = document.createElement('div')))
    await act(async () => { root.render(<OldExam vault={vault} texts={texts} dbName={db} cards={DEFAULTS} attachments="" onPick={(_, paths, run) => run(paths[0]!)} onOpen={p => opened.push(p)} onAiSettings={() => {}} />) })
  }
  const close = async () => { await act(async () => root.unmount()); box.remove() }
  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.useFakeTimers({ now: T0 })
    vi.stubGlobal('confirm', () => true)
    db = `v${n++}`
    notes = new Map()
    opened = []
  })
  afterEach(async () => { await close(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers() })
  const button = (name: string) => [...box.querySelectorAll('button')].find(b => b.textContent === name)!
  const press = (name: string) => act(async () => button(name).click())
  const submit = () => act(async () => { box.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
  const fields = () => [...box.querySelectorAll('textarea')]
  const type = (el: HTMLTextAreaElement | HTMLInputElement, value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })

  it('leads from the file to a note with cards', async () => {
    const read = vi.spyOn(api, 'paper').mockResolvedValue({ title: 'Cells', minutes: 45, tasks: [{ number: '1', text: 'Explain osmosis.', points: 4, solution: 'SECRET' }, { number: '2', text: 'Which gas?', points: null, solution: '' }] })
    const check = vi.spyOn(api, 'checkPaper').mockResolvedValue({ checks: [{ points: 2, good: 'Fine', missing: 'Membrane', cards: [{ front: 'What is osmosis?', back: 'Water moving' }] }, null] })
    await show()
    await press('From my notes and files…')
    await submit()
    expect(read.mock.calls[0]![0]).toEqual([{ name: 'Exam.pdf', text: '1. Explain osmosis.' }])
    // Nobody wants to see the solutions before.
    expect(box.innerHTML).not.toContain('SECRET')
    await submit()
    expect(box.innerHTML).not.toContain('SECRET')
    expect(box.querySelector('[role=timer]')!.textContent).toBe('45:00')
    await type(fields()[0]!, 'Water moves')
    await press('Hand in')
    expect(check.mock.calls[0]![0]).toEqual([{ text: 'Explain osmosis.', points: 4, solution: 'SECRET', answer: 'Water moves' }, { text: 'Which gas?', points: 1, solution: '', answer: '' }])
    expect(box.querySelector('.paper-score')!.textContent).toContain('2 of 4 points')
    expect(box.textContent).toContain('left out 1 task')
    await type(box.querySelector<HTMLInputElement>('[aria-label="Points for task 2"]')!, '0.5')
    expect(box.querySelector('.paper-score')!.textContent).toContain('2.5 of 5 points')
    await submit()
    expect([...notes.keys()]).toEqual(['Old exams/Cells.md', 'Old exams/Cells Flashcards.md'])
    expect(notes.get('Old exams/Cells Flashcards.md')!.text).toContain('What is osmosis?')
    expect(opened).toEqual(['Old exams/Cells.md'])
    expect(paperOf(db)).toBeNull()
  })
  it('goes on after a restart, and ends when the time is over', async () => {
    setPaper(db, paper({ started: T0, answers: ['half', ''] }))
    await show()
    await act(async () => { await vi.advanceTimersByTimeAsync(41 * 60_000) })
    expect(box.textContent).toContain('Less than 5 minutes left.')
    await close()
    await show()
    expect(fields()[0]!.value).toBe('half')
    expect(fields()[0]!.readOnly).toBe(false)
    await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60_000) })
    expect(fields()[0]!.readOnly).toBe(true)
    await press('10 more minutes')
    expect(fields()[0]!.readOnly).toBe(false)
    expect(box.querySelector('[role=timer]')!.textContent).toBe('10:00')
  })
  it('keeps the answers if the AI does not answer', async () => {
    const check = vi.spyOn(api, 'checkPaper').mockRejectedValue(new Error('The AI is away'))
    setPaper(db, paper({ started: T0, ended: T0 + 1, answers: ['a', 'b'] }))
    await show()
    expect(box.querySelector('[role=alert]')!.textContent).toContain('The AI is away')
    expect(paperOf(db)!.answers).toEqual(['a', 'b'])
    check.mockResolvedValue({ checks: [null, null] })
    await press('Check my answers')
    expect(box.textContent).toContain('left out 2 tasks')
  })
  it('says so if the answers cannot be kept', async () => {
    setPaper(db, paper({ started: T0 }))
    await show()
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full') })
    await type(fields()[0]!, 'a')
    expect(box.querySelector('[role=alert]')!.textContent).toContain('no room left')
    expect(fields()[0]!.value).toBe('a')
  })
})
