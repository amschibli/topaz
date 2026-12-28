import { keptChoices, KEY } from '../drawing/paper.ts'

/** The pens for writing on the page of a note. They are the same as in the window for drawings. */
export interface InkTools { on: boolean; tool: 'pen' | 'marker' | 'erase'; ink: number; light: number; width: number; finger: boolean; press: boolean }
const at = (n: unknown, below: number) => (typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < below ? n : 0)
const kept = () => { const k = keptChoices(); return { ink: at(k.ink, 5), light: at(k.light, 5), width: at(k.width, 3), press: k.press !== false } }
// Here a finger scrolls until somebody asks for something else, because the page is also there to read.
let now: InkTools = { on: false, tool: 'pen', finger: false, ink: 0, light: 0, width: 0, press: true }
const listeners = new Set<() => void>()
export const inkTools = {
  get: () => now,
  set(change: Partial<InkTools>) {
    now = { ...now, ...(change.on && !now.on && { ...kept(), tool: 'pen' }), ...change }
    const { ink, light, width } = now
    if (!('on' in change)) try { localStorage.setItem(KEY, JSON.stringify({ ...keptChoices(), ink, light, width })) } catch { /* storage is blocked */ }
    for (const run of [...listeners]) run()
  },
  subscribe(run: () => void) { listeners.add(run); return () => { listeners.delete(run) } },
}
