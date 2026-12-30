/** Takes a web page from the button in the browser. Kept apart from the app, because the login may come first. */
import type { Page } from './convert.ts'

const HELLO = 'topaz-clip'
/** `waiting`: the page is about to come. `address`: only its address is known. */
export interface Clip extends Page { state: 'waiting' | 'here' | 'address' }

let clip: Clip | null = null
const listeners = new Set<() => void>()
export const inbox = {
  subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } },
  get: () => clip,
  set: (c: Clip | null) => { clip = c; for (const fn of listeners) fn() },
}

/**
 * The code of the button. It opens Topaz, and gives the page only to that window and address. Pages that forbid even that
 * still pass on their address, their title and the start of the selected text.
 */
export const buttonCode = (topaz: string) => `javascript:${encodeURIComponent(`(()=>{const T=${JSON.stringify(topaz)},d=document,s=getSelection(),q=encodeURIComponent,w=open(T+'/?clip&url='+q(location.href)+'&title='+q(d.title)+'&text='+q(String(s).slice(0,1500)),'_blank','popup,width=760,height=820');if(!w)return;const b=d.createElement('div');for(let i=0;i<s.rangeCount;i++)b.append(s.getRangeAt(i).cloneContents());const p={topazClip:1,html:d.documentElement.outerHTML,selection:String(s).trim()?b.innerHTML:''};addEventListener('message',function f(e){if(e.source===w&&e.origin===T&&e.data==='${HELLO}'){removeEventListener('message',f);w.postMessage(p,T)}})})()`)}`

/** Runs once at the start. Whatever arrives is only shown: nothing is saved before the user says so. */
export function startClip() {
  const q = new URLSearchParams(location.search)
  if (!q.has('clip')) return
  const given = q.get('url') ?? ''
  const url = /^https?:\/\//.test(given) ? given : ''
  const text = document.createElement('p')
  text.textContent = q.get('text') ?? ''
  const from = window.opener as Window | null
  inbox.set({ url, title: q.get('title') ?? '', html: '', selection: text.textContent ? text.outerHTML : '', state: from ? 'waiting' : 'address' })
  history.replaceState(null, '', location.pathname + location.hash)
  if (!from) return
  let origin = ''
  try { origin = url ? new URL(url).origin : '' } catch { /* invalid URL */ }
  if (!origin) return inbox.set({ ...clip!, state: 'address' })
  const take = (e: MessageEvent) => {
    const d = e.data as { topazClip?: unknown; html?: unknown; selection?: unknown } | null
    if (e.source !== from || !d?.topazClip || typeof d.html !== 'string' || typeof d.selection !== 'string' || d.html.length > 3e7 || d.selection.length > 3e7) return
    // The page says what its address is, so that has to be true at least for the website.
    if (!clip || origin !== e.origin) return
    window.removeEventListener('message', take)
    inbox.set({ ...clip, html: d.html, selection: d.selection, state: 'here' })
  }
  window.addEventListener('message', take)
  // It says nothing but that Topaz is ready.
  from.postMessage(HELLO, '*')
  setTimeout(() => { window.removeEventListener('message', take); if (clip?.state === 'waiting') inbox.set({ ...clip, state: 'address' }) }, 5000)
}
