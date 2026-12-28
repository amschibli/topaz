// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { SharedPage } from '../src/share/SharedPage.tsx'

const SECRET = 'x'.repeat(43)
let root: Root
let box: HTMLElement
let answers: Record<string, object>
const asked: string[] = []
beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  Element.prototype.scrollTo = () => {}
  asked.length = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: { headers: Record<string, string> }) => {
    asked.push(url)
    expect(init.headers.Authorization).toBe('Bearer ' + SECRET)
    return answers[url] ? Response.json(answers[url]) : new Response('', { status: 404 })
  }))
  location.hash = '#shared/' + SECRET
  root = createRoot(document.body.appendChild(box = document.createElement('div')))
})
afterEach(async () => { await act(async () => root.unmount()); box.remove(); vi.unstubAllGlobals() })
const show = () => act(async () => { root.render(<SharedPage secret={SECRET} />) })
const go = (hash: string) => act(async () => { location.hash = hash; window.dispatchEvent(new Event('hashchange')) })
const note = (title: string, text: string) => ({ title, text, expires: 2e12, files: [] })

it('lists the notes of a folder in order, and follows links between them only', async () => {
  answers = {
    '/api/shared': { title: 'Biology', expires: 2e12, notes: ['10 End.md', '2 Cells.md', 'Lab/Test.md'], text: '', files: [] },
    '/api/shared?note=2%20Cells.md': note('2 Cells', 'See [[Test]] and [[Diary]]'),
    '/api/shared?note=Lab%2FTest.md': note('Test', '**done**'),
  }
  await show()
  expect([...box.querySelectorAll('nav a')].map(a => a.textContent)).toEqual(['2 Cells', '10 End', 'Test'])
  expect(box.querySelector('nav h2')!.textContent).toBe('Lab')
  await go(box.querySelector('nav a')!.getAttribute('href')!)
  expect([...box.querySelectorAll('article a')].map(a => [a.textContent, a.getAttribute('href')])).toEqual([['Test', `#shared/${SECRET}/Lab/Test.md`]])
  expect(box.querySelector('article')!.textContent).toContain('Diary')
  await go(`#shared/${SECRET}/Lab/Test.md`)
  expect(box.querySelector('article strong')!.textContent).toBe('done')
  expect(document.title).toBe('Test')
  await go(`#shared/${SECRET}/Gone.md`)
  expect(box.querySelector('[role=alert]')!.textContent).toMatch(/no longer part/)
  await go('#shared/' + SECRET)
  expect(box.querySelectorAll('nav a')).toHaveLength(3)
  expect(asked.filter(u => u === '/api/shared')).toHaveLength(1)
})
it('still shows a single note, and says when a link has ended', async () => {
  answers = { '/api/shared': note('Plan', 'Hello [[Other]]') }
  await show()
  expect(box.querySelector('header strong')!.textContent).toBe('Plan')
  expect(box.querySelector('article')!.textContent).toContain('Hello Other')
  expect(box.querySelector('article a')).toBeNull()
  await act(async () => root.unmount())
  answers = {}
  root = createRoot(box)
  await show()
  expect(box.querySelector('[role=alert]')!.textContent).toMatch(/no longer valid/)
})
it('goes through the cards of a deck until each was known once', async () => {
  const card = (front: string, back: string) => ({ front, back, cloze: false, files: {} })
  answers = { '/api/shared': { title: 'Biology', expires: 2e12, text: '', files: [], cards: [card('Q1', 'A1'), card('Q2', 'A2')] } }
  await show()
  const press = (name: string) => act(async () => { [...box.querySelectorAll('button')].find(b => b.textContent === name)!.click() })
  await press('Study')
  const first = box.querySelector('.question')!.textContent
  expect(box.querySelector('.answer')).toBeNull()
  await press('Show answer')
  expect(box.querySelector('.answer')!.textContent!.trim()).toBe(first!.trim().replace('Q', 'A'))
  await press('Not known')
  for (let i = 0; i < 2; i++) { await press('Show answer'); await press('Known') }
  expect(box.textContent).toContain('You knew 1 of 2 at the first try')
  await press('Study again')
  expect(box.querySelector('.flashcard')).not.toBeNull()
})
