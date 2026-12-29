import type { PointerEvent } from 'react'

const WIDTH = 'topaz-assistant-width'
/** The chat beside the page reads it, see styles.css. Without it, the usual width stays. */
const apply = (width: number | null) => {
  if (width) document.documentElement.style.setProperty('--assistant', `${width}px`)
  else document.documentElement.style.removeProperty('--assistant')
}
if (typeof localStorage !== 'undefined') apply(Number(localStorage.getItem(WIDTH)) || null)

/** The left edge of the chat, to drag it wider or narrower. A double click brings back the usual width. */
export function PanelResizer() {
  function resize(e: PointerEvent<HTMLDivElement>) {
    const el = e.currentTarget
    e.preventDefault()
    el.setPointerCapture(e.pointerId)
    const right = el.parentElement!.getBoundingClientRect().right
    let width: number | null = null
    const move = (m: globalThis.PointerEvent) => { width = Math.round(Math.max(280, Math.min(innerWidth / 2, right - m.clientX))); apply(width) }
    el.addEventListener('pointermove', move)
    el.addEventListener('lostpointercapture', () => {
      el.removeEventListener('pointermove', move)
      if (width) localStorage.setItem(WIDTH, String(width))
    }, { once: true })
  }
  return <div className="panel-resizer desktop-only" onPointerDown={resize} onDoubleClick={() => { localStorage.removeItem(WIDTH); apply(null) }} />
}
