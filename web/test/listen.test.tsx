// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Listen } from '../src/cards/Listen.tsx'
import { DEFAULTS } from '../src/cards/settings.ts'
import { LinkIndex } from '../src/links.ts'
import type { Vault } from '../src/vault.ts'
import { voiceFor } from '../src/voice.ts'

interface Said { text: string; lang: string; voice?: { lang: string }; onstart: () => void; onend: () => void; onerror: () => void }
let root: Root
let box: HTMLElement
let said: Said[]
/** What the browser does with something to say. */
let speak: (u: Said) => void
const works = (u: Said) => { setTimeout(() => { u.onstart?.(); setTimeout(() => u.onend?.(), 200) }, 20) }
const TEXT = '#flashcards\n\nOne::First\n\nTwo::Second\n'
const vault = { notes: new Map([['a.md', { path: 'a.md', text: TEXT }]]), files: new Map(), links: new LinkIndex(['a.md']), findFile: () => null, fileUrl: () => '' } as unknown as Vault
let voices = [{ lang: 'en-US', default: false }, { lang: 'de_DE', default: false }, { lang: 'de-AT', default: true }]

beforeEach(async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  vi.useFakeTimers()
  localStorage.clear()
  said = []
  speak = works
  const synth = { getVoices: () => voices, cancel() {}, speak: (u: Said) => { if (!u.text) return; said.push(u); speak(u) } }
  vi.stubGlobal('speechSynthesis', synth)
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true })
  vi.stubGlobal('SpeechSynthesisUtterance', class { text: string; constructor(t: string) { this.text = t } })
  root = createRoot(document.body.appendChild(box = document.createElement('div')))
  await act(async () => { root.render(<Listen vault={vault} dbName="v" config={{ settings: DEFAULTS, problem: null }} day="2026-12-27" onOpen={() => {}} />) })
})
afterEach(async () => { await act(async () => root.unmount()); box.remove(); vi.unstubAllGlobals(); vi.useRealTimers() })
// In small steps, because the page is only drawn again after each.
const wait = async (ms: number) => { for (let left = ms; left > 0; left -= 500) await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(500, left)) }) }
const button = (name: string) => [...box.querySelectorAll('button')].find(b => b.textContent === name || b.getAttribute('aria-label') === name)!
const press = (name: string) => act(async () => button(name).click())
const start = () => act(async () => { box.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
const texts = () => said.map(u => u.text)

it('waits for a click before the answer and before the next card', async () => {
  await start()
  await wait(60_000)
  expect(texts()).toEqual(['One'])
  expect(box.querySelector('.answer')).toBeNull()
  await press('Show answer')
  await wait(60_000)
  expect(texts()).toEqual(['One', 'First'])
  expect(box.querySelector('.answer')!.textContent).toContain('First')
  await press('Read aloud again')
  expect(texts()).toEqual(['One', 'First', 'First'])
  await act(async () => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true })) })
  expect(texts().at(-1)).toBe('Two')
  expect(box.querySelector('.answer')).toBeNull()
  expect(box.querySelector('.no-voice')).toBeNull()
})
const byItself = () => act(async () => { const s = [...box.querySelectorAll('select')].find(x => x.querySelector('[value=time]'))!; s.value = 'time'; s.dispatchEvent(new Event('change', { bubbles: true })) })
it('goes on by itself if that is chosen', async () => {
  expect(box.textContent).not.toContain('Time to think')
  await byItself()
  expect(box.textContent).toContain('Time to think')
  await start()
  await wait(3000)
  expect(texts()).toEqual(['One'])
  await wait(15_000)
  expect(texts()).toEqual(['One', 'First', 'Two', 'Second'])
})
it.each([['fails', (u: Said) => { setTimeout(() => u.onerror()) }], ['ends at once', (u: Said) => { setTimeout(() => u.onend()) }], ['never answers', () => {}]])('stops and says why if the voice %s', async (_, how) => {
  speak = how
  await byItself()
  await start()
  await wait(60_000)
  expect(texts()).toEqual(['One'])
  expect(box.querySelector('.answer')).toBeNull()
  expect(box.querySelector('.no-voice')!.textContent).toContain('does not read aloud')
  // With a voice, it goes on from there.
  speak = works
  await press('Continue')
  await wait(1000)
  expect(box.querySelector('.no-voice')).toBeNull()
})
it('can still be used by hand without a voice', async () => {
  speak = u => { setTimeout(() => u.onerror()) }
  await start()
  await wait(100)
  expect(box.querySelector('.no-voice')).not.toBeNull()
  await press('Show answer')
  expect(box.querySelector('.answer')!.textContent).toContain('First')
})
it('takes a voice for the same language of another country', () => {
  expect([voiceFor('de-CH')?.lang, voiceFor('de-DE')?.lang, voiceFor('en')?.lang, voiceFor('fr-FR')]).toEqual(['de-AT', 'de_DE', 'en-US', undefined])
})
it('says before the start that there is no voice', async () => {
  const old = voices
  voices = []
  await act(async () => { root.render(null) })
  await act(async () => { root.render(<Listen vault={vault} dbName="v" config={{ settings: DEFAULTS, problem: null }} day="2026-12-27" onOpen={() => {}} />) })
  expect(box.querySelector('.no-voice')).toBeNull()
  await wait(2500)
  expect(box.querySelector('.no-voice')).not.toBeNull()
  voices = old
})
