// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api, type Session } from '../src/api.ts'
import { App } from '../src/App.tsx'

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
let logout: () => Promise<void>
vi.mock('../src/Workspace.tsx', () => ({ Workspace: (p: { onLogout: (close: () => Promise<void>) => Promise<void> }) => { logout = () => p.onLogout(async () => {}); return <p>Notes</p> } }))
const READY = { state: 'ready', username: 'sam', vault: { url: 'https://cloud.example.com/notes/' } } as unknown as Session
const KEY = 'topaz-session'
let root: Root
let box: HTMLElement
const reload = vi.fn()
beforeEach(async () => {
  localStorage.clear()
  reload.mockClear()
  vi.spyOn(api, 'session').mockResolvedValue(READY)
  vi.spyOn(api, 'logout').mockResolvedValue({} as never)
  root = createRoot(box = document.createElement('div'))
  await act(async () => root.render(<App reload={reload} />))
  await vi.waitFor(() => expect(box.textContent).toBe('Notes'))
})
afterEach(async () => { await act(async () => root.unmount()); vi.restoreAllMocks() })
/** What the browser tells this tab when another one changes something. */
const elsewhere = (key: string, newValue: string | null) => act(async () => { window.dispatchEvent(new StorageEvent('storage', { key, newValue })) })

it('starts again when another tab logs out, because the storage of this one is gone', async () => {
  await elsewhere('topaz-details', null)
  await elsewhere(KEY, JSON.stringify(READY))
  expect(reload).not.toHaveBeenCalled()
  await elsewhere(KEY, null)
  expect(reload).toHaveBeenCalledTimes(1)
})
it('tells the other tabs when it logs out, and does not listen on the page for the login', async () => {
  expect(localStorage.getItem(KEY)).not.toBeNull()
  vi.mocked(api.session).mockResolvedValue({ state: 'login' } as unknown as Session)
  await act(() => logout())
  // The browser makes the event for the others from this.
  expect(localStorage.getItem(KEY)).toBeNull()
  await vi.waitFor(() => expect(box.querySelector('form')).not.toBeNull())
  await elsewhere(KEY, null)
  expect(reload).not.toHaveBeenCalled()
})
