// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { ApiError } from '../src/api.ts'
import { LocalDb } from '../src/localDb.ts'
import { StorageNotice } from '../src/StorageNotice.tsx'
import { Vault } from '../src/vault.ts'

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
afterEach(() => vi.restoreAllMocks())
const offline = async () => { throw new ApiError(0, 'offline') }
const remote = new Proxy({}, { get: () => offline }) as Parameters<typeof Vault.open>[1]

it('says so for as long as the device cannot store anything, and hands out the text', async () => {
  const vault = await Vault.open('storage-notice', remote, 100_000)
  const box = document.createElement('div')
  const root = createRoot(box)
  await act(async () => root.render(<StorageNotice vault={vault} />))
  const copied = vi.fn(async (_: string) => {})
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: copied } })
  const copy = () => act(async () => box.querySelector('button')!.click())

  vault.create('A.md', 'first')
  await act(() => vault.persist())
  expect(box.textContent).toBe('')

  const write = vi.spyOn(LocalDb.prototype, 'write').mockRejectedValue(new DOMException('full', 'QuotaExceededError'))
  vault.edit('A.md', 'typed while the storage is full')
  await act(() => vault.persist())
  expect(box.querySelector('[role=alert]')!.textContent).toContain('cannot be stored on this device')
  await copy()
  expect(copied).toHaveBeenLastCalledWith('typed while the storage is full')

  vault.create('B.md', 'second')
  await act(() => vault.persist())
  await copy()
  expect(copied.mock.lastCall![0]).toContain('typed while the storage is full')
  expect(copied.mock.lastCall![0]).toContain('second')

  write.mockRestore()
  await act(() => vault.persist())
  expect(box.textContent).toBe('')
  expect(vault.unstored).toEqual([])
  await act(async () => root.unmount())
  await vault.close()
})
