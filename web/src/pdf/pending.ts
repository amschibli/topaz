/** Marks in PDFs that are not on the server yet. They wait on this device, also when the app is closed. Loads nothing of the PDF viewer. */
import { useEffect, useSyncExternalStore } from 'react'
import type { FileTexts } from '../fileTexts.ts'
import { smallDb, type SmallDb } from '../smallDb.ts'
import type { Vault } from '../vault.ts'
import type { Ops } from './markup.ts'

export interface Waiting extends Ops { path: string }
class Pending {
  #db: SmallDb<Waiting> | null = null
  #name = ''
  #all = new Map<string, Waiting>()
  #ready: Promise<void> = Promise.resolve()
  loaded = false
  #listeners = new Set<() => void>()
  /** Files that are open, and how often. They save by themselves. */
  #open = new Map<string, number>()

  start(dbName: string) {
    if (this.#name === dbName) return this.#ready
    this.#name = dbName
    this.#db = smallDb<Waiting>(dbName + '-marks', 'marks', 'path')
    this.#all.clear()
    this.loaded = false
    return (this.#ready = this.#db.all().catch(() => /* storage is blocked */ []).then(list => { for (const w of list) if (!this.#all.has(w.path)) this.#all.set(w.path, w); this.loaded = true; this.#tell() }))
  }
  subscribe = (fn: () => void) => { this.#listeners.add(fn); return () => { this.#listeners.delete(fn) } }
  #tell() { for (const fn of this.#listeners) fn() }
  opened(path: string) { this.#open.set(path, (this.#open.get(path) ?? 0) + 1) }
  closed(path: string) { const n = this.#open.get(path)! - 1; if (n) this.#open.set(path, n); else this.#open.delete(path) }
  isOpen(path: string) { return this.#open.has(path) }
  get count() { return this.#all.size }
  paths() { return [...this.#all.keys()] }
  async of(path: string): Promise<Ops | null> { await this.#ready; return this.#all.get(path) ?? null }
  /** Null once everything is on the server. */
  async set(path: string, ops: Ops | null) {
    const before = this.#all.size
    if (ops) this.#all.set(path, { ...ops, path })
    else if (!this.#all.delete(path)) return
    if (this.#all.size !== before) this.#tell()
    await this.#db?.use('readwrite', s => { if (ops) s.put({ ...ops, path }); else s.delete(path) }).catch(() => { /* it is still in memory */ })
  }
  renamed(moves: ReadonlyMap<string, string>) {
    for (const [from, to] of moves) { const w = this.#all.get(from); if (w) { void this.set(from, null); void this.set(to, { add: w.add, remove: w.remove }) } }
  }
  async erase() { this.#all.clear(); this.#name = ''; await this.#db?.drop().catch(() => {}); this.#tell() }
}
export const pending = new Pending()

/** Sends what was marked without a connection, once there is one again. */
export function usePendingMarks(vault: Vault, dbName: string, texts: FileTexts): number {
  const count = useSyncExternalStore(pending.subscribe, () => pending.count)
  const loaded = useSyncExternalStore(pending.subscribe, () => pending.loaded)
  const synced = useSyncExternalStore(vault.subscribe, () => vault.state.kind === 'synced')
  useEffect(() => { void pending.start(dbName) }, [dbName])
  useEffect(() => {
    // Only when a sync has just ended well. A file that is closed without a connection waits for the next one.
    if (synced && loaded && pending.paths().some(p => !pending.isOpen(p))) void import('./marking.ts').then(m => m.sendPending(vault, texts), () => { /* offline after all */ })
  }, [vault, texts, synced, loaded])
  return count
}
