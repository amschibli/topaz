// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { App } from '../src/App.tsx'

it('keeps what is on the device when the session has ended', async () => {
  const vault = { url: 'https://cloud.example.org/notes/' }
  const name = 'topaz:ana:' + vault.url
  await new Promise<void>(done => { const r = indexedDB.open(name); r.onupgradeneeded = () => r.result.createObjectStore('unsent'); r.onsuccess = () => { r.result.close(); done() } })
  localStorage.setItem('topaz-session', JSON.stringify({ state: 'ready', username: 'ana', vault }))
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ state: 'login' }), { headers: { 'Content-Type': 'application/json' } }))
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  root.render(createElement(App))
  await vi.waitFor(() => expect(document.querySelector('input[type=password]')).not.toBeNull())
  expect((await indexedDB.databases()).map(d => d.name)).toContain(name)
  root.unmount()
})
