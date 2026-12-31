import { useSyncExternalStore } from 'react'
import { api, type DayCounts } from '../api.ts'

/** How many cards were answered each day. Every device keeps its own counts, so they simply add up. */
interface Log { device: string; own: DayCounts; others: DayCounts; pending: string[] }
const KEY = 'topaz-reviews:'
const listeners = new Set<() => void>()
const cache = new Map<string, Log>()
/** Could not be stored, so only this tab has them. */
const unstored = new Set<string>()

function stored(dbName: string): Log | null {
  try {
    const log = JSON.parse(localStorage.getItem(KEY + dbName) ?? 'null') as Log | null
    return log?.device && log.own && log.others && Array.isArray(log.pending) ? log : null
  } catch { return null }
}
/** What is shown. The same object until something changes. */
function read(dbName: string): Log {
  let log = cache.get(dbName) ?? stored(dbName)
  if (!log) {
    log = { device: Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join(''), own: {}, others: {}, pending: [] }
  }
  cache.set(dbName, log)
  return log
}
/** To change something: another tab may have counted since this one looked. */
function latest(dbName: string): Log {
  const log = unstored.has(dbName) ? null : stored(dbName)
  if (log) cache.set(dbName, log)
  return read(dbName)
}
function write(dbName: string, log: Log) {
  cache.set(dbName, log)
  try { localStorage.setItem(KEY + dbName, JSON.stringify(log)); unstored.delete(dbName) } catch { unstored.add(dbName) /* no space; only the statistics suffer */ }
  for (const fn of listeners) fn()
}
globalThis.window?.addEventListener('storage', e => {
  const dbName = e.key?.startsWith(KEY) ? e.key.slice(KEY.length) : null
  if (dbName === null || !cache.has(dbName) || unstored.has(dbName) || !stored(dbName)) return
  latest(dbName)
  for (const fn of listeners) fn()
})

/** Counts an answer and the time it took, or takes the answer back with -1. */
export function countReview(dbName: string, day: string, again: boolean, by: 1 | -1 = 1, seconds = 0) {
  const log = latest(dbName)
  const [n, a, time = 0] = log.own[day] ?? [0, 0]
  const count = Math.max(0, n + by)
  write(dbName, { ...log, own: { ...log.own, [day]: [count, Math.min(count, Math.max(0, a + (again ? by : 0))), time + seconds] }, pending: [...new Set([...log.pending, day])] })
}
export async function syncReviews(dbName: string) {
  const log = latest(dbName)
  const sent = Object.fromEntries(log.pending.map(d => [d, log.own[d]!]))
  try {
    const others = await api.reviews(log.device, sent)
    const now = latest(dbName)
    // Answers given in the meantime have to be sent again.
    write(dbName, { ...now, others, pending: now.pending.filter(d => String(now.own[d]) !== String(sent[d])) })
  } catch { /* offline; the next try sends everything that is pending */ }
}
export function forgetReviews(dbName: string) { cache.delete(dbName); unstored.delete(dbName) }

export function addUp(a: DayCounts, b: DayCounts): DayCounts {
  const out: DayCounts = { ...a }
  for (const [d, [n, x, time = 0]] of Object.entries(b)) out[d] = [(out[d]?.[0] ?? 0) + n, (out[d]?.[1] ?? 0) + x, (out[d]?.[2] ?? 0) + time]
  return out
}
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }
export function useReviewCounts(dbName: string): DayCounts {
  const log = useSyncExternalStore(subscribe, () => read(dbName))
  return addUp(log.others, log.own)
}
