/** Logging out: what belongs to the vault goes from this device, whatever goes wrong on the way. */
import { CACHE as FILES } from './offlineFiles.ts'
import { SHARED } from './capture.ts'
import { recorder } from './recording/recorder.ts'

/** The databases of a vault: its name, and one of these at the end. */
export const DATABASES = ['', '-files', '-texts', '-meaning', '-chats', '-marks', '-drawing']
/** Holds the vault that has to go, until all of it is gone. */
const LEFT = 'topaz-erase'
/** Another window may hold on to something. Then the next start goes on. */
const PATIENCE = 8000

const drop = (name: string) => new Promise<void>((resolve, reject) => {
  const r = indexedDB.deleteDatabase(name)
  r.onsuccess = () => resolve()
  r.onerror = () => reject(r.error ?? new Error('Storage failed'))
})
const inTime = (work: Promise<unknown>) => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('It took too long')), PATIENCE)
  work.then(() => resolve(), reject).finally(() => clearTimeout(timer))
})
const cleanups = new Set<() => void>()
/** Registers an in-memory cache cleanup to run on logout without pulling lazy modules into the main bundle. */
export function onForget(fn: () => void) { cleanups.add(fn) }

const ACCOUNT_KEYS = ['topaz-logins', 'topaz-hidden-calendars', 'topaz-last-calendar', 'topaz-theme']

/** Whatever is kept for a vault has its name at the end. */
export function forgetStored(dbName: string) {
  for (const store of [localStorage, sessionStorage]) for (const key of Object.keys(store)) if (key.endsWith(':' + dbName)) store.removeItem(key)
  for (const key of ACCOUNT_KEYS) localStorage.removeItem(key)
}

/** Everything is tried, also if something before it fails. Answers whether all of it is gone. */
export async function forgetDevice(dbName: string): Promise<boolean> {
  for (const fn of cleanups) try { fn() } catch { /* ignore */ }
  try { localStorage.setItem(LEFT, dbName) } catch { /* no space; then there is just no second try */ }
  const steps: (() => unknown)[] = [
    () => forgetStored(dbName),
    ...DATABASES.map(end => () => drop(dbName + end)),
    ...[FILES, SHARED].map(name => () => 'caches' in globalThis && caches.delete(name)),
    () => recorder.erase(dbName),
  ]
  const done = await Promise.allSettled(steps.map(step => inTime((async () => { await step() })())))
  // Something may have been written while the rest was on its way.
  forgetStored(dbName)
  const all = done.every(d => d.status === 'fulfilled')
  if (all) localStorage.removeItem(LEFT)
  return all
}
/** Goes on where the last logout was interrupted. */
export async function finishForgetting(): Promise<boolean> {
  const left = localStorage.getItem(LEFT)
  return !left || forgetDevice(left)
}
/** Someone has logged in to it again, so what is there may stay. New changes must not be deleted later. */
export function keepDevice(dbName: string) { if (localStorage.getItem(LEFT) === dbName) localStorage.removeItem(LEFT) }
