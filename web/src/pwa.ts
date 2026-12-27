import { desktop } from './desktop.ts'

let ready: (() => void) | null = null
let listener: ((apply: () => void) => void) | null = null

/** Calls back once a new app version is downloaded. The app only switches when the user agrees. */
export function onUpdateReady(fn: (apply: () => void) => void) {
  listener = fn
  if (ready) fn(ready)
}

export async function registerServiceWorker() {
  // Only the built app has one, and browsers allow it only over HTTPS or on localhost. The desktop app has its server with it, so it needs no copy.
  if (!import.meta.env.PROD || desktop || !('serviceWorker' in navigator)) return
  const hadOne = !!navigator.serviceWorker.controller
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadOne) location.reload() })
  // A tap on a reminder.
  navigator.serviceWorker.addEventListener('message', e => { const to = (e.data as { goTo?: unknown } | null)?.goTo; if (typeof to === 'string' && to.startsWith('#')) location.hash = to })
  const reg = await navigator.serviceWorker.register('/sw.js')
  const announce = (w: ServiceWorker) => {
    ready = () => w.postMessage('activate')
    listener?.(ready)
  }
  if (reg.waiting && hadOne) announce(reg.waiting)
  reg.addEventListener('updatefound', () => {
    const w = reg.installing
    w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) announce(w) })
  })
  // What is missing for working offline, once the start is over.
  const saves = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData
  if (!saves) void navigator.serviceWorker.ready.then(r => setTimeout(() => r.active?.postMessage('rest'), 5000))
  setInterval(() => void reg.update().catch(() => {}), 3600_000)
}
