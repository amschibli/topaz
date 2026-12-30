export { appendCapture } from '../../shared/daily.ts'

/** What was typed or shared but not saved yet. It stays while other pages are open. */
export interface Draft { text: string; files: File[] }

/** The service worker puts here what other apps share, see sw.js. It stays until it is saved or removed. */
export const SHARED = 'topaz-shared'
// Many apps send the same address or title twice.
const joined = (all: (string | null)[]) => {
  const parts = all.map(s => s?.trim() ?? '').filter(Boolean)
  return parts.filter((p, i) => !parts.some((o, n) => n !== i && o.includes(p) && (o.length > p.length || n < i))).join('\n')
}

/** What was shared from another app. `failed` means that the device had no space for it, `left` that some of it was too much. */
export async function takeShared(): Promise<Draft & { failed: boolean; left: boolean }> {
  const q = new URLSearchParams(location.search)
  if (q.has('share')) history.replaceState(null, '', location.pathname + '#home')
  const failed = q.get('share') === 'failed', left = q.get('share') === 'left'
  // An app that was installed earlier still sends text this way.
  const texts = [joined([q.get('title'), q.get('text'), q.get('url')])]
  const files: File[] = []
  try {
    if (await caches.has(SHARED)) {
      const cache = await caches.open(SHARED)
      for (const key of await cache.keys()) {
        const res = await cache.match(key)
        const name = res?.headers.get('X-Name')
        if (!res) continue
        if (name) { const blob = await res.blob(); files.push(new File([blob], decodeURIComponent(name), { type: blob.type })) }
        else { const f = await res.json() as Record<string, string>; texts.push(joined([f.title ?? '', f.text ?? '', f.url ?? ''])) }
      }
    }
  } catch { /* storage is blocked, so nothing was shared either */ }
  return { text: texts.filter(Boolean).join('\n'), files, failed, left }
}
export async function forgetShared() { try { await caches.delete(SHARED) } catch { /* storage is blocked */ } }

/** A name that works in links and on every system. Pictures from the clipboard are all called "image.png". */
export const fileName = (name: string, stamp: string) => (/^image\.\w+$/.test(name) ? `Pasted image ${stamp}.${name.split('.').at(-1)}`
  : name.replace(/[\\/:*?"<>|#^[\]\x00-\x1f]/g, '-').replace(/^\.+/, '') || 'file')

/** Puts text at the end of a note, with an empty line before it. */
export const appendText = (note: string, text: string) => (note.trim() ? note.trimEnd() + '\n\n' : note) + text.trim() + '\n'
