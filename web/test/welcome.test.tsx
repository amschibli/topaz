// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Packs } from '../src/settings/AreasPart.tsx'
import { Welcome } from '../src/Welcome.tsx'

let root: Root
const added = vi.fn()
const show = (empty: boolean, onExample: (() => void) | null = added) => act(async () => root.render(<Welcome onClose={() => {}} onRestore={() => {}} onExample={onExample} empty={empty} />))
const press = (name: RegExp) => act(async () => [...document.querySelectorAll('button')].find(b => name.test(b.textContent))!.click())
const box = () => document.querySelector<HTMLInputElement>('input[type=checkbox]')
beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
  added.mockClear()
  root = createRoot(document.body.appendChild(document.createElement('div')))
})
afterEach(async () => { await act(async () => root.unmount()); document.body.replaceChildren() })

it('adds the example by itself only once it is certain that there are no notes', async () => {
  await show(false)
  await press(/^School/)
  expect(box()!.checked).toBe(false)
  await show(true)
  expect(box()!.checked).toBe(true)
  await press(/^Let’s go/)
  expect(added).toHaveBeenCalledOnce()
})
it('keeps what the user chose', async () => {
  await show(true)
  await press(/^School/)
  await act(async () => box()!.click())
  await show(false)
  await show(true)
  expect(box()!.checked).toBe(false)
  await press(/^Let’s go/)
  expect(added).not.toHaveBeenCalled()
})
it('offers no example without flashcards', async () => {
  await show(true, null)
  await press(/^School/)
  expect(box()).toBeNull()
})
it('recommends school and studies first, and only here', async () => {
  await show(true)
  const packs = [...document.querySelectorAll('.packs button')].map(b => b.textContent!)
  expect(packs[0]).toMatch(/^School and studies.*Recommended/)
  expect(packs.filter(x => x.includes('Recommended'))).toHaveLength(1)
  await act(async () => root.render(<Packs />))
  expect(document.body.textContent).not.toContain('Recommended')
})
