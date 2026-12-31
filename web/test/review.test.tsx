// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { ApiError } from '../src/api.ts'
import { Review } from '../src/cards/Review.tsx'
import { DEFAULTS } from '../src/cards/settings.ts'
import { settings } from '../src/settings/store.ts'
import { Vault } from '../src/vault.ts'

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
const remote = new Proxy({}, { get: () => async () => { throw new ApiError(0, 'offline') } }) as Parameters<typeof Vault.open>[1]

it('stops after the new cards of one session, says how many are left, and goes on if wanted', async () => {
  const vault = await Vault.open('review', remote, 100_000)
  vault.create('a.md', '#flashcards\n\n' + Array.from({ length: 7 }, (_, i) => `Question ${i}::Answer\n`).join('\n'))
  settings.set('newCards', '5')
  const box = document.body.appendChild(document.createElement('div'))
  const root = createRoot(box)
  await act(async () => root.render(<Review vault={vault} dbName="review" config={{ settings: DEFAULTS, problem: null }} deck="" day="2026-12-25" onOpen={() => {}} onAiSettings={() => {}} onAsking={() => {}} />))
  const press = (name: string) => act(async () => [...box.querySelectorAll('button')].find(b => b.textContent!.startsWith(name))!.click())
  const learn = async (n: number) => { for (let i = 0; i < n; i++) { await press('Show answer'); await press('Good') } }
  await learn(5)
  expect(box.textContent).toContain('You answered 5 cards.')
  expect(box.textContent).toContain('2 new cards are left')
  await press('Learn more')
  await learn(2)
  expect(box.textContent).toContain('You answered 7 cards.')
  expect(box.textContent).not.toContain('left for another time')
  await act(async () => root.unmount())
  box.remove()
  await vault.close()
})
