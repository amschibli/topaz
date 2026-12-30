/**
 * What a plugin finds when it starts: the object `topaz`. Everything it does is a message to the page, which looks at each one and
 * checks what the user has allowed (web/src/plugins/host.ts). So nothing in here has to be safe from the plugin. It is described
 * in docs/plugins.md.
 */
function runtime(self: any) {
  let port: any = null
  let last = 0
  const early: unknown[] = []
  const waiting = new Map<number, [(v: unknown) => void, (e: Error) => void]>()
  const commands = new Map<string, () => unknown>()
  const listeners: ((e: unknown) => unknown)[] = []
  let buttons: ((values: unknown) => unknown)[] = []
  const send = (m: unknown) => { if (port) port.postMessage(m); else early.push(m) }
  const ask = (what: string, ...args: unknown[]) => new Promise<any>((ok, no) => { waiting.set(++last, [ok, no]); send({ id: last, ask: what, args }) })
  const failed = (e: any) => send({ failed: String((e && e.message) || e) })
  const run = async (fn: (...a: any[]) => unknown, ...args: unknown[]) => { try { await fn(...args) } catch (e) { failed(e) } }
  /** Reads, changes and writes. If somebody else has changed the text in between, it starts again with the new one. */
  const change = async (path: string | null, fn: (text: string) => string | Promise<string>) => {
    for (let n = 0; ; n++) {
      const note = path === null ? await ask('note.current') : { path, text: await ask('notes.read', path) }
      if (!note) throw new Error('No note is open')
      const next = await fn(note.text)
      if (typeof next !== 'string') throw new Error('The function has to give back the new text')
      if (next === note.text || await ask('notes.change', note.path, note.text, next)) return
      if (n === 4) throw new Error('The note was changed too often')
    }
  }
  self.topaz = Object.freeze({
    command(c: any) { commands.set(String(c.id), c.run); return ask('command', { id: String(c.id), name: String(c.name) }) },
    notice: (text: unknown) => ask('notice', String(text)),
    on(event: string, fn: (e: unknown) => unknown) { if (event !== 'note') throw new Error('There is only the event "note"'); listeners.push(fn) },
    note: Object.freeze({
      current: () => ask('note.current'),
      insert: (text: unknown) => ask('note.insert', String(text)),
      change: (fn: any) => change(null, fn),
    }),
    notes: Object.freeze({
      list: () => ask('notes.list'),
      read: (path: string) => ask('notes.read', path),
      change: (path: string, fn: any) => change(path, fn),
      create: (path: string, text: unknown = '') => ask('notes.create', path, String(text)),
      open: (path: string) => ask('notes.open', path),
    }),
    panel: Object.freeze({
      show(blocks: any[]) {
        const next: typeof buttons = []
        const plain = [blocks].flat().map(b => (b && typeof b.run === 'function' ? { ...b, run: next.push(b.run) - 1 } : b))
        buttons = next
        return ask('panel', plain)
      },
      close: () => ask('panel', null),
    }),
    storage: Object.freeze({
      async get(key: string) { return JSON.parse(await ask('storage.get'))[key] },
      set: (key: string, value: unknown) => ask('storage.set', String(key), JSON.stringify(value) ?? 'null'),
    }),
  })
  self.addEventListener('unhandledrejection', (e: any) => { e.preventDefault(); failed(e.reason) })
  self.onmessage = (e: any) => {
    self.onmessage = null
    port = e.ports[0]
    port.onmessage = ({ data }: any) => {
      if (data.id) {
        const [ok, no] = waiting.get(data.id) ?? []
        waiting.delete(data.id)
        if (data.error === undefined) ok?.(data.value); else no?.(new Error(data.error))
      } else if (data.command !== undefined) { const fn = commands.get(data.command); if (fn) void run(fn) }
      else if (data.button !== undefined) { const fn = buttons[data.button]; if (fn) void run(fn, data.values) }
      else if (data.note) for (const fn of listeners) void run(fn, data.note)
    }
    for (const m of early.splice(0)) port.postMessage(m)
  }
}

/** Waits for the plugin from the page around it, and starts it in a worker. A worker has no page, no windows and no links that it could misuse. */
function frame(start: string) {
  addEventListener('message', function first(e: any) {
    if (e.source !== parent || !e.ports[0]) return
    removeEventListener('message', first)
    const tell = (text: string) => parent.postMessage({ failed: text }, '*')
    try {
      // The new line before the plugin ends a comment, should there be one.
      const url = URL.createObjectURL(new Blob([start, '\n', String(e.data)], { type: 'text/javascript' }))
      const worker = new Worker(url)
      URL.revokeObjectURL(url)
      worker.onerror = (x: any) => { x.preventDefault(); tell(String(x.message || 'The plugin could not start')) }
      worker.postMessage(null, [e.ports[0]])
    } catch (x) { tell(String(x)) }
  })
}
declare const parent: any, addEventListener: any, removeEventListener: any, Worker: any
// Both are sent as text. Nothing of the server is in them.
export const FRAME = `(${frame})(${JSON.stringify(`(${runtime})(self);`).replaceAll('<', '\\u003c')})`
