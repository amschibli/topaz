/** What the code of the server finds everywhere in Node. This has to run before anything else. */
import { Buffer } from './node/buffer.ts'

/** In Node, a timer can be told not to keep the program running. Here it never does. */
class Timer {
  id: number
  constructor(id: number) { this.id = id }
  unref() { return this }
  ref() { return this }
  [Symbol.toPrimitive]() { return this.id }
}
const g = globalThis as unknown as Record<string, unknown>
for (const name of ['setTimeout', 'setInterval'] as const) {
  const real = globalThis[name].bind(globalThis) as (fn: () => void, ms?: number, ...args: unknown[]) => number
  g[name] = (fn: () => void, ms?: number, ...args: unknown[]) => new Timer(real(fn, ms, ...args))
}
for (const name of ['clearTimeout', 'clearInterval'] as const) {
  const real = globalThis[name].bind(globalThis) as (id?: number) => void
  g[name] = (t?: Timer | number) => real(t === undefined ? undefined : Number(t))
}
g.setImmediate = (fn: () => void) => setTimeout(fn, 0)
g.Buffer = Buffer
g.process = { env: {}, platform: 'android', versions: {}, nextTick: (fn: () => void) => queueMicrotask(fn) }
// This version works without any network. The page cannot reach other servers either (build.mjs). Only the database program is loaded from the app itself.
const load = globalThis.fetch.bind(globalThis)
g.fetch = (...[what, init]: Parameters<typeof load>) => (what === '/sqlite3.wasm' ? load(what, init) : Promise.reject(new TypeError('The app cannot connect to the internet yet')))
