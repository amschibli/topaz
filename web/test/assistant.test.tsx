// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { act, type ComponentProps } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Assistant } from '../src/ai/Assistant.tsx'
import { api, type Turn } from '../src/api.ts'
import { DEFAULTS } from '../src/cards/settings.ts'
import type { Vault } from '../src/vault.ts'

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
let root: Root
let box: HTMLElement
/** What the AI was sent, question by question. */
let sent: Turn[][]
const create = vi.fn()
const vault = { notes: new Map(), files: new Map(), folders: [], subscribe: () => () => {}, create, sync: async () => true } as unknown as Vault
const PROPOSES = { answer: { role: 'assistant', content: [] }, calls: [{ id: 'c1', name: 'propose_note', input: { path: 'New.md', content: 'Hello' } }] }
const ANSWERS = { answer: { role: 'assistant', content: [] }, calls: [] }

beforeEach(async () => {
  sent = []
  create.mockClear()
  vi.spyOn(api, 'mcpServers').mockResolvedValue([])
  vi.spyOn(api, 'ai').mockResolvedValue({ ai: { provider: 'mock', model: 'mock' }, saved: [] } as never)
  vi.spyOn(api, 'assistant').mockImplementation((async (turns: Turn[], _style: unknown, _own: unknown, onText: (t: string) => void) => {
    sent.push(turns)
    if (sent.length === 1) return PROPOSES
    onText('Fine.')
    return ANSWERS
  }) as never)
  const props = {
    vault, meaning: null, dbName: 'assistant', tab: 'one', chat: null, taken: [], tabs: null, onChat() {}, onState() {}, texts: { docs: () => [] }, cards: { settings: DEFAULTS, problem: null },
    context: () => ({}), openName: null, openPath: null, start: null, onStarted() {}, onChange() {}, onOpen() {}, onSave() {}, onClose() {}, hidden: false, onGoesOn() {}, onNews() {}, onAiSettings() {},
  } as unknown as ComponentProps<typeof Assistant>
  root = createRoot(document.body.appendChild(box = document.createElement('div')))
  await act(async () => root.render(<Assistant {...props} />))
  await until(() => !!box.querySelector('textarea'))
})
afterEach(async () => { await act(async () => root.unmount()); box.remove(); vi.restoreAllMocks() })
const until = (ok: () => boolean) => vi.waitFor(async () => { await act(async () => { await new Promise(r => setTimeout(r, 5)) }); expect(ok()).toBe(true) })
const press = (name: string) => act(async () => [...box.querySelectorAll('button')].find(b => b.textContent === name)!.click())
async function ask(text: string) {
  const field = box.querySelector('textarea')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, text)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => { field.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
}

it('takes nothing along into a new chat that begins while a change waits for an answer', async () => {
  await ask('Write a note')
  await until(() => box.textContent!.includes('New.md') || box.textContent!.includes('Hello'))
  await press('New chat')
  await act(async () => { await new Promise(r => setTimeout(r, 20)) })
  await ask('Something else')
  await until(() => box.textContent!.includes('Fine.'))
  expect(sent[1]!.map(x => x.role)).toEqual(['user'])
  expect(create).not.toHaveBeenCalled()
})
it('still sends a result for each tool after "Stop"', async () => {
  await ask('Write a note')
  await until(() => box.textContent!.includes('Hello'))
  await press('Stop')
  await until(() => ![...box.querySelectorAll('button')].some(b => b.textContent === 'Stop'))
  await ask('Go on')
  await until(() => sent.length === 2)
  expect(sent[1]!.map(x => x.role)).toEqual(['user', 'assistant', 'tools', 'user'])
})
