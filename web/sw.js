// Template: vite.config.ts fills in FILES, LATER and VERSION and writes the result to dist/sw.js.
// Stores the app itself for offline use. Notes are kept in IndexedDB, and of /api only
// the files of folders that the user chose for offline use, see src/offlineFiles.ts.
const CACHE = 'topaz-app-' + VERSION

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))))
})
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('topaz-app-') && key !== CACHE) await caches.delete(key)
    await self.clients.claim()
  })())
})
self.addEventListener('message', e => {
  if (e.data === 'activate') self.skipWaiting()
  if (e.data === 'rest') e.waitUntil(rest())
})
/** Diagrams, the PDF viewer and so on, one after the other so that they are not in the way. */
async function rest() {
  const cache = await caches.open(CACHE)
  for (const f of LATER) if (!await cache.match(f)) try { await cache.add(f) } catch { return /* offline; the next start goes on */ }
}
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url)
  if (e.request.method === 'POST' && url.origin === location.origin && url.pathname === '/share') return e.respondWith(shared(e.request))
  if (e.request.method !== 'GET' || url.origin !== location.origin) return
  if (url.pathname === '/api/attachment') return e.respondWith(file(e.request))
  if (url.pathname.startsWith('/api/')) return
  const key = e.request.mode === 'navigate' ? '/' : url.pathname
  e.respondWith((async () => {
    const cache = await caches.open(CACHE)
    const hit = await cache.match(key)
    if (hit) return hit
    const res = await fetch(e.request)
    // Those of LATER that are needed before it was their turn. Their names change with their content.
    if (res.ok && url.pathname.startsWith('/assets/')) e.waitUntil(cache.put(key, res.clone()))
    return res
  })())
})

/** What another app shares. It waits here until the user has looked at it and saved it, see src/capture.ts. */
async function shared(request) {
  try {
    const form = await request.formData()
    const cache = await caches.open('topaz-shared')
    const existing = await cache.keys()
    // Other websites can send something here as well, and must not fill the device. What waits already is never thrown away for it.
    if (existing.length >= 200) return Response.redirect('/?share=left', 303)
    let left = false
    // Two can arrive in the same moment.
    let id = '/shared/' + Date.now()
    for (let n = 2; existing.some(k => new URL(k.url ?? k, 'https://x').pathname.startsWith(id + '-')); n++) id = id.split('.')[0] + '.' + n
    const text = Object.fromEntries(['title', 'text', 'url'].map(k => [k, String(form.get(k) ?? '')]))
    for (const k in text) if (text[k].length > 5_000_000) { text[k] = text[k].slice(0, 5_000_000); left = true }
    if (Object.values(text).some(Boolean)) await cache.put(id + '-text', Response.json(text))
    let n = 0
    let bytes = 0
    for (const k of existing) bytes += Number((await cache.match(k))?.headers.get('X-Size') ?? 0)
    for (const f of form.getAll('files')) {
      if (!(f instanceof File)) continue
      // The server takes no larger ones, see MAX_FILE.
      if (n >= 100 || f.size > 200 * 1024 * 1024 || bytes + f.size > 1024 * 1024 * 1024) { left = true; continue }
      bytes += f.size
      await cache.put(`${id}-${n++}`, new Response(f, { headers: { 'X-Name': encodeURIComponent(f.name), 'X-Size': String(f.size), 'Content-Type': f.type || 'application/octet-stream' } }))
    }
    return Response.redirect(left ? '/?share=left' : '/?share', 303)
  } catch { return Response.redirect('/?share=failed', 303) }
}

async function file(request) {
  const hit = await (await caches.open('topaz-files')).match(request.url, { ignoreVary: true })
  if (!hit) return fetch(request)
  // Audio, video and PDFs are asked for in parts.
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('range') ?? '')
  if (!range) return hit
  const all = await hit.blob()
  const from = Number(range[1]), to = Math.min(range[2] ? Number(range[2]) : Infinity, all.size - 1)
  const headers = new Headers(hit.headers)
  if (from > to) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + all.size } })
  headers.set('Content-Range', `bytes ${from}-${to}/${all.size}`)
  headers.set('Content-Length', String(to - from + 1))
  return new Response(all.slice(from, to + 1), { status: 206, headers })
}

// Reminders. The server sends { tag, title, body, url }.
self.addEventListener('push', e => {
  const m = e.data.json()
  e.waitUntil((async () => {
    // The open app rings by itself when the focus timer is over.
    if (m.tag === 'focus' && (await self.clients.matchAll({ type: 'window' })).some(c => c.visibilityState === 'visible')) return
    await self.registration.showNotification(m.title, { body: m.body, tag: m.tag, renotify: true, icon: '/app-192.png', badge: '/badge.png', data: m.url })
  })())
})
self.addEventListener('notificationclick', e => {
  e.notification.close()
  const url = new URL(e.notification.data, location.origin + '/')
  e.waitUntil((async () => {
    const [open] = url.origin === location.origin ? await self.clients.matchAll({ type: 'window', includeUncontrolled: true }) : []
    if (!open) return self.clients.openWindow(url.origin === location.origin ? url.href : '/')
    await open.focus().catch(() => {})
    // Only the page changes, so nothing that was typed gets lost.
    open.postMessage({ goTo: url.hash })
  })())
})
