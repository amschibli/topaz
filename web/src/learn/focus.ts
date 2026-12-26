import { useSyncExternalStore } from 'react'

/** A running focus timer. It is stored, so it goes on when the app is closed or loaded again. */
export interface Focus { topic: string; minutes: number; from: number }
const KEY = 'samidian-focus:'
const listeners = new Set<() => void>()
const changed = () => { for (const fn of listeners) fn() }
let last: { raw: string | null; focus: Focus | null } = { raw: null, focus: null }

export function readFocus(dbName: string): Focus | null {
  const raw = localStorage.getItem(KEY + dbName)
  if (raw === last.raw) return last.focus
  let focus: Focus | null = null
  try {
    const f = JSON.parse(raw ?? 'null') as Focus | null
    if (f && typeof f.topic === 'string' && f.minutes > 0 && f.from > 0) focus = f
  } catch { /* unreadable */ }
  last = { raw, focus }
  return focus
}
export function startFocus(dbName: string, topic: string, minutes: number, now = Date.now()) {
  localStorage.setItem(KEY + dbName, JSON.stringify({ topic: topic.trim(), minutes, from: now }))
  changed()
}
/** Ends the timer. Only the first window that asks gets it, so the time is not noted twice. */
export function takeFocus(dbName: string): Focus | null {
  const f = readFocus(dbName)
  localStorage.removeItem(KEY + dbName)
  changed()
  return f
}
/** Whole minutes so far, but never more than planned. */
export const minutesOf = (f: Focus, now = Date.now()) => Math.min(f.minutes, Math.max(0, Math.floor((now - f.from) / 60_000)))
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  window.addEventListener('storage', fn)
  return () => { listeners.delete(fn); window.removeEventListener('storage', fn) }
}
export const useFocus = (dbName: string) => useSyncExternalStore(subscribe, () => readFocus(dbName))

export function chime() {
  try {
    const audio = new AudioContext()
    for (const [i, hz] of [660, 880].entries()) {
      const [tone, volume] = [audio.createOscillator(), audio.createGain()]
      const at = audio.currentTime + i * 0.25
      tone.frequency.value = hz
      volume.gain.setValueAtTime(0.15, at)
      volume.gain.exponentialRampToValueAtTime(0.001, at + 0.6)
      tone.connect(volume).connect(audio.destination)
      tone.start(at)
      tone.stop(at + 0.6)
    }
    setTimeout(() => void audio.close(), 1500)
  } catch { /* no sound here */ }
}
