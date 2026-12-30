// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { api, remoteOf, setOtherVaultHandler, showVault } from '../src/api.ts'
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

it('does not mix the notes of two vaults', async () => {
  const sent: (string | undefined)[] = []
  let status = 200
  vi.stubGlobal('fetch', async (_url: string, init: { headers: Record<string, string> }) => { sent.push(init.headers['X-Topaz-Vault']); return Response.json(status === 200 ? [] : { error: 'Another vault is connected now' }, { status }) })
  const other = vi.fn()
  setOtherVaultHandler(other)
  const [a, b] = [remoteOf('topaz:ana:https://a/ä/'), remoteOf('topaz:ana:https://b/')]
  showVault('topaz:ana:https://a/ä/')
  await a.tree(false)
  expect(sent).toEqual([encodeURIComponent('topaz:ana:https://a/ä/')])
  // Changed on another device. For the sync it is as if there were no connection, so nothing is given up.
  status = 412
  await expect(a.save({ path: 'x.md', content: 'x', baseEtag: null, baseContent: '' })).rejects.toMatchObject({ status: 0 })
  expect(other).toHaveBeenCalledOnce()
  // The window shows the other one now. A sync that was still running sends nothing there.
  status = 200
  showVault('topaz:ana:https://b/')
  await expect(a.createFolder('x')).rejects.toMatchObject({ status: 0 })
  await b.tree(false)
  showVault(null)
  await api.tree(false)
  expect(sent.slice(2)).toEqual([encodeURIComponent('topaz:ana:https://b/'), undefined])
})
