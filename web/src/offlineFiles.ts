import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { afterRename, isInside } from './files.ts'
import type { Vault } from './vault.ts'

/** The service worker answers from here, see sw.js. */
export const CACHE = 'topaz-files'
const KEY = 'topaz-offline:'
export interface KeptFiles { done: number; total: number; bytes: number; loading: boolean; problem: 'space' | 'connection' | null }
type Source = Pick<Vault, 'files' | 'fileUrl' | 'sizes'>

const readFolders = (dbName: string): string[] => { try { const v: unknown = JSON.parse(localStorage.getItem(KEY + dbName) ?? '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : [] } catch { return [] } }

/** Keeps images, PDFs and other files of the chosen folders on this device. */
export class OfflineFiles {
  folders: readonly string[]
  state: KeptFiles = { done: 0, total: 0, bytes: 0, loading: false, problem: null }
  #dbName: string
  #listeners = new Set<() => void>()
  #running: Promise<void> | null = null
  #again: Source | null = null
  constructor(dbName: string) { this.#dbName = dbName; this.folders = readFolders(dbName) }

  /** Only the built app has a service worker, and browsers allow it only over HTTPS or on localhost. */
  static possible = () => 'caches' in globalThis && !!globalThis.navigator?.serviceWorker?.controller
  subscribe = (fn: () => void) => { this.#listeners.add(fn); return () => { this.#listeners.delete(fn) } }
  #set(state: Partial<KeptFiles>) { this.state = { ...this.state, ...state }; for (const fn of this.#listeners) fn() }

  has(path: string) { return this.folders.some(f => isInside(path, f)) }
  /** "" stands for everything. */
  setFolders(folders: string[], vault: Source) {
    // A folder in another one is covered by that one.
    this.folders = [...new Set(folders)].filter(f => !folders.some(o => o !== f && isInside(f, o))).sort()
    localStorage.setItem(KEY + this.#dbName, JSON.stringify(this.folders))
    this.#set({})
    return this.update(vault)
  }
  toggle(folder: string, vault: Source) { return this.setFolders(this.folders.includes(folder) ? this.folders.filter(f => f !== folder) : [...this.folders, folder], vault) }
  renamed(from: string, to: string, vault: Source) { if (this.folders.some(f => f === from || isInside(f, from))) void this.setFolders(this.folders.map(f => afterRename(f, from, to)), vault) }

  /** Fetches what is missing and forgets what is not wanted any more. */
  update(vault: Source): Promise<void> {
    this.#again = vault
    return this.#running ??= (async () => {
      while (this.#again) { const v = this.#again; this.#again = null; await this.#run(v).catch(() => { /* storage is blocked */ }) }
    })().finally(() => { this.#running = null })
  }
  async #run(vault: Source) {
    if (!('caches' in globalThis) || (!this.folders.length && !this.state.total && !await caches.has(CACHE))) return
    const cache = await caches.open(CACHE)
    const origin = location.origin
    // Without a version nobody could tell later whether it is still the same file.
    const wanted = new Map([...vault.files].filter(([path, etag]) => etag && this.has(path)).map(([path]) => [origin + vault.fileUrl(path), path]))
    const there = new Set((await cache.keys()).map(r => r.url))
    for (const url of there) if (!wanted.has(url)) await cache.delete(url)
    const missing = [...wanted].filter(([url]) => !there.has(url))
    const bytes = [...wanted.values()].reduce((n, path) => n + (vault.sizes.get(path) ?? 0), 0)
    this.#set({ total: wanted.size, done: wanted.size - missing.length, bytes, loading: missing.length > 0, problem: null })
    const next = async () => {
      for (let m = missing.shift(); m && !this.#again; m = missing.shift()) {
        const [url] = m
        try {
          const res = await fetch(url)
          // One that was deleted or changed in the meantime comes with the next sync.
          if (res.status === 404) continue
          if (!res.ok) { missing.length = 0; return this.#set({ problem: 'connection' }) }
          await cache.put(url, res)
          this.#set({ done: this.state.done + 1 })
        } catch (e) {
          missing.length = 0
          return this.#set({ problem: e instanceof DOMException && e.name === 'QuotaExceededError' ? 'space' : 'connection' })
        }
      }
    }
    await Promise.all([next(), next(), next()])
    this.#set({ loading: false })
  }
  async erase() {
    localStorage.removeItem(KEY + this.#dbName)
    this.folders = []
    if ('caches' in globalThis) await caches.delete(CACHE)
  }
}

/** A file that is kept here has a new version, which was made on this device and need not be loaded again. */
export async function savedHere(before: string, now: string, bytes: Uint8Array<ArrayBuffer>) {
  try {
    if (!('caches' in globalThis) || !await caches.has(CACHE)) return
    const cache = await caches.open(CACHE)
    const old = await cache.match(location.origin + before)
    if (!old) return
    const headers = new Headers(old.headers)
    for (const h of ['content-length', 'content-encoding', 'etag', 'last-modified', 'accept-ranges']) headers.delete(h)
    await cache.put(location.origin + now, new Response(bytes, { headers }))
  } catch { /* it is loaded with the next sync instead */ }
}

/** Follows the vault: what is new in the chosen folders is fetched after each sync. */
export function useOfflineFiles(vault: Vault, dbName: string): OfflineFiles {
  const files = useMemo(() => new OfflineFiles(dbName), [dbName])
  const version = useSyncExternalStore(vault.subscribe, () => (vault.state.kind === 'synced' ? vault.listVersion : -1))
  useEffect(() => { if (version >= 0) void files.update(vault) }, [files, vault, version])
  return files
}
