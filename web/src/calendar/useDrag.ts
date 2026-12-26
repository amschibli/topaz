/** Moving events and tasks over the hours of a week, with a mouse or after holding a finger on them for a moment. */
import { useCallback, useEffect, useRef, useState, type PointerEvent as Press, type RefObject } from 'react'

/** Where it would go now. Minutes are counted from the start of the day. */
export interface Ghost { key: string | null; title: string; day: string; start: number; end: number }
export interface Drag {
  key: string | null
  title: string
  /** In minutes. */
  length: number
  /** Only the end moves. Then the day and start are known. */
  only?: { day: string; start: number }
  /** Minutes between the start of the event and the place where it was taken. */
  grab: number
  drop: (g: Ghost) => void
}
const SNAP = 15
const HOLD = 350
const DAY = 24 * 60
const snap = (n: number) => Math.round(n / SNAP) * SNAP

export function useDrag(root: RefObject<HTMLElement | null>) {
  const [ghost, setGhost] = useState<Ghost | null>(null)
  const active = useRef(false)
  /** The click that follows a drag is none. */
  const dragged = useRef(false)
  const stop = useRef<() => void>(() => {})
  useEffect(() => {
    // Without this, the page would scroll away under the finger. React's own handler could not prevent it.
    const el = root.current!
    const hold = (e: Event) => { if (active.current && e.cancelable) e.preventDefault() }
    el.addEventListener('touchmove', hold, { passive: false })
    el.addEventListener('contextmenu', hold)
    return () => { el.removeEventListener('touchmove', hold); el.removeEventListener('contextmenu', hold); stop.current() }
  }, [root])

  const begin = useCallback((e: Press, d: Drag) => {
    if (e.button !== 0 || active.current) return
    stop.current()
    const touch = e.pointerType !== 'mouse'
    const from = { x: e.clientX, y: e.clientY }
    let at = from
    let last: Ghost | null = null
    let rolling: ReturnType<typeof setInterval> | undefined
    const hours = () => root.current?.querySelector<HTMLElement>('.hours')
    const place = (): Ghost | null => {
      const box = hours()?.getBoundingClientRect()
      const column = [...root.current?.querySelectorAll<HTMLElement>('.hours-day') ?? []].find(c => { const r = c.getBoundingClientRect(); return d.only ? c.dataset.day === d.only.day : at.x >= r.left && at.x < r.right })
      if (!box || !column || at.y < box.top || at.y > box.bottom) return null
      const r = column.getBoundingClientRect()
      const minute = (at.y - r.top) / r.height * DAY
      const base = { key: d.key, title: d.title, day: column.dataset.day! }
      if (d.only) return { ...base, start: d.only.start, end: Math.min(DAY, Math.max(d.only.start + SNAP, snap(minute))) }
      const start = Math.min(DAY - SNAP, Math.max(0, snap(minute - d.grab)))
      return { ...base, start, end: start + d.length }
    }
    const draw = () => { const g = place(); if (JSON.stringify(g) !== JSON.stringify(last)) setGhost(last = g) }
    const start = () => {
      active.current = true
      navigator.vibrate?.(15)
      draw()
      rolling = setInterval(() => {
        const el = hours()
        const box = el?.getBoundingClientRect()
        if (!el || !box || at.y < box.top - 20 || at.y > box.bottom + 20) return
        const by = at.y < box.top + 60 ? -10 : at.y > box.bottom - 40 ? 10 : 0
        if (by) { el.scrollTop += by; draw() }
      }, 25)
    }
    const timer = touch ? setTimeout(start, HOLD) : undefined
    const move = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return
      at = { x: m.clientX, y: m.clientY }
      const far = Math.hypot(at.x - from.x, at.y - from.y) > (touch ? 10 : 4)
      if (active.current) draw()
      else if (far && touch) end()
      else if (far) start()
    }
    const end = () => {
      clearTimeout(timer)
      clearInterval(rolling)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', end)
      window.removeEventListener('keydown', key, true)
      if (active.current) { dragged.current = true; setTimeout(() => { dragged.current = false }) }
      active.current = false
      setGhost(null)
    }
    const up = (u: PointerEvent) => {
      if (u.pointerId !== e.pointerId) return
      const to = active.current ? last : null
      end()
      if (to) d.drop(to)
    }
    const key = (k: KeyboardEvent) => { if (k.key !== 'Escape' || !active.current) return
      k.preventDefault()
      k.stopPropagation()
      active.current = false
      end()
      // The button is still down, and letting it go is a click too.
      dragged.current = true
      window.addEventListener('pointerup', () => setTimeout(() => { dragged.current = false }), { once: true })
    }
    stop.current = end
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', end)
    window.addEventListener('keydown', key, true)
  }, [root])

  return { ghost, begin, wasDragged: () => dragged.current }
}
