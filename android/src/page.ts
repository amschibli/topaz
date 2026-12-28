/** Runs before the page of Topaz. What the page asks "/api" goes to the server in this app, and nowhere else. */
import { deviceDisk, native, toText } from './files.ts'
import type { ToPage, ToServer } from './messages.ts'
import { PIECE, type Disk } from './node/disk.ts'

(globalThis as { topazPhone?: boolean }).topazPhone = true

const german = navigator.language.startsWith('de')
const say = (en: string, de: string) => (german ? de : en)

// ---- The server ----
const server = new Worker('/topaz-server.js', { type: 'module' })
const send = (m: ToServer, transfer: Transferable[] = []) => server.postMessage(m, transfer)
interface Open { head(status: number, headers: Record<string, string>): void; piece(d: Uint8Array): void; end(error?: string): void }
const open = new Map<number, Open>()
let count = 0

async function onDisk(id: number, op: keyof Disk, args: unknown[]) {
  try {
    const value = await (deviceDisk[op] as (...a: unknown[]) => Promise<unknown>)(...args)
    send({ type: 'disk', id, value })
  } catch (e) {
    const { code, message } = e as { code?: string; message?: string }
    send({ type: 'disk', id, error: { code: code || 'EIO', message: message ?? String(e) } })
  }
}
let failed = ''
server.onmessage = ({ data: m }: MessageEvent<ToPage>) => {
  if (m.type === 'disk') void onDisk(m.id, m.op, m.args)
  else if (m.type === 'failed') fail(m.message)
  else if (m.type === 'ready') { /* the questions wait there until then */ }
  else {
    const o = open.get(m.id)
    if (m.type === 'head') o?.head(m.status, m.headers)
    else if (m.type === 'piece') o?.piece(m.data)
    else { open.delete(m.id); o?.end(m.error) }
  }
}
server.onerror = e => fail(e.message || 'server')
/** Without the server the page could only show old notes and would keep new ones for itself. Better to say so at once. */
function fail(message: string) {
  if (failed) return
  failed = message
  console.error('The server could not start: ' + message)
  for (const [id, o] of open) { open.delete(id); o.end(message) }
  const show = () => {
    const box = document.createElement('div')
    box.setAttribute('role', 'alert')
    box.style.cssText = 'position:fixed;inset:auto 0 0;z-index:99;padding:20px;background:#8a1c1c;color:#fff;font:16px/1.5 sans-serif'
    box.textContent = say('Topaz could not start properly. Close the app completely and open it again. Your notes are still on the device.', 'Topaz konnte nicht richtig starten. Schliesse die App ganz und öffne sie wieder. Deine Notizen sind weiterhin auf dem Gerät.') + ` (${message})`
    document.body.append(box)
  }
  if (document.body) show(); else addEventListener('DOMContentLoaded', show)
}

const outside = globalThis.fetch.bind(globalThis)
globalThis.fetch = async (input, init) => {
  const request = new Request(input, init)
  const url = new URL(request.url)
  // Files are read directly by the program (MainActivity.java), as for pictures in a note.
  if (url.origin !== location.origin || !url.pathname.startsWith('/api/') || (request.method === 'GET' && url.pathname === '/api/attachment')) return outside(input, init)
  if (failed) throw new TypeError(failed)
  request.signal.throwIfAborted()
  const body = request.body || !['GET', 'HEAD'].includes(request.method) ? new Uint8Array(await request.arrayBuffer()) : null
  const id = ++count
  return new Promise<Response>((resolve, reject) => {
    let out: ReadableStreamDefaultController<Uint8Array> | null = null
    const stopped = () => {
      if (!open.delete(id)) return
      send({ type: 'stop', id })
      const e = request.signal.reason as Error
      if (out) out.error(e); else reject(e)
    }
    request.signal.addEventListener('abort', stopped)
    open.set(id, {
      head(status, headers) {
        const stream = new ReadableStream<Uint8Array>({ start(c) { out = c }, cancel() { if (open.delete(id)) send({ type: 'stop', id }) } })
        resolve(new Response([204, 205, 304].includes(status) ? null : stream, { status, headers }))
      },
      piece: d => out?.enqueue(d),
      end(error) {
        request.signal.removeEventListener('abort', stopped)
        if (error) { const e = new TypeError(error); if (out) out.error(e); else reject(e) } else out?.close()
      },
    })
    send({ type: 'ask', id, method: request.method, url: url.pathname + url.search, headers: Object.fromEntries(request.headers), body }, body ? [body.buffer] : [])
  })
}

// ---- Files that leave the app ----
/** The path of a file of the notes, if the address belongs to one. */
const fileAt = (href: string) => { const u = new URL(href, location.href); return u.origin === location.origin && u.pathname === '/api/attachment' ? u.searchParams.get('path') : null }

async function save(href: string, name: string) {
  let id: number | null = null
  try {
    const r = await fetch(href)
    if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? String(r.status))
    const given = /filename\*?=(?:UTF-8'')?"?([^";]+)/i.exec(r.headers.get('content-disposition') ?? '')?.[1]
    id = (await native.saveAs({ name: name || (given ? decodeURIComponent(given) : 'topaz'), type: (r.headers.get('content-type') ?? '').split(';')[0] || 'application/octet-stream' })).id ?? null
    if (id === null) return void await r.body?.cancel()
    const reader = r.body!.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      for (let at = 0; at < value.length; at += PIECE) await native.saveMore({ id, data: toText(value.subarray(at, at + PIECE)) })
    }
    await native.saveEnd({ id, ok: true })
  } catch (e) {
    // Half a file must not look like a whole one.
    if (id !== null) await native.saveEnd({ id, ok: false }).catch(() => {})
    alert(say('The file could not be saved: ', 'Die Datei konnte nicht gespeichert werden: ') + (e instanceof Error ? e.message : String(e)))
  }
}
const show = (path: string) => native.open({ path }).catch(() => alert(say('There is no app on this device for this kind of file.', 'Auf diesem Gerät gibt es keine App für diese Art von Datei.')))

/** True if the app has taken care of it. */
function handled(a: HTMLAnchorElement): boolean {
  if (a.hasAttribute('download')) { void save(a.href, a.download); return true }
  const file = a.target === '_blank' ? fileAt(a.href) : null
  if (file) void show(file)
  return !!file
}
addEventListener('click', e => {
  const a = (e.target as Element | null)?.closest?.('a')
  if (a && handled(a)) e.preventDefault()
}, true)
// Links that were never on the page.
const click = HTMLAnchorElement.prototype.click
HTMLAnchorElement.prototype.click = function () { if (this.isConnected || !handled(this)) click.call(this) }
const openWindow = window.open.bind(window)
window.open = (url, ...rest) => {
  const file = url ? fileAt(String(url)) : null
  if (!file) return openWindow(url, ...rest)
  void show(file)
  return null
}
