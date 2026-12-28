import { useEffect, useRef, type KeyboardEvent } from 'react'

export interface MenuItem { name: string; run: () => void; danger?: boolean; checked?: boolean }
export interface MenuAt { x: number; y: number; title: string; items: MenuItem[]; from: HTMLElement; /** Opened by a long press. */ touch: boolean }

/** Opens at the pointer or, from the keyboard, below what has the focus. */
export function menuAt(e: { clientX: number; clientY: number; currentTarget: EventTarget; preventDefault: () => void; nativeEvent?: Event }, title: string, items: MenuItem[]): MenuAt {
  e.preventDefault()
  const from = e.currentTarget as HTMLElement
  const box = from.getBoundingClientRect()
  const inside = e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom
  return { x: inside ? e.clientX : box.left + 24, y: inside ? e.clientY : box.bottom, title, items, from, touch: (e.nativeEvent as PointerEvent | undefined)?.pointerType === 'touch' }
}

export function ContextMenu({ menu, onClose }: { menu: MenuAt; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.popover = menu.touch ? 'manual' : 'auto'
    el.showPopover()
    const { width, height } = el.getBoundingClientRect()
    el.style.left = `${Math.max(8, Math.min(menu.x, innerWidth - width - 8))}px`
    el.style.top = `${Math.max(8, Math.min(menu.y, innerHeight - height - 8))}px`
    const focus = () => el.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
    focus()
    if (!menu.touch) return
    // The finger of a long press is still down. The browser would take its lifting for a tap beside the menu and close it,
    // so it may only do that a moment later, when the mouse events that can follow a touch are over, too.
    // Closing and opening at once is one change, which `onToggle` does not take for closing.
    const lifted = new AbortController()
    const settle = () => {
      if (lifted.signal.aborted || !el.matches(':popover-open')) return
      lifted.abort()
      el.popover = 'auto'
      el.showPopover()
      focus()
    }
    for (const type of ['pointerup', 'pointercancel', 'pointerdown']) addEventListener(type, () => setTimeout(settle, 100), { capture: true, signal: lifted.signal })
    return () => lifted.abort()
  }, [menu])
  const close = () => { onClose(); menu.from.focus({ preventScroll: true }) }
  const onKey = (e: KeyboardEvent) => {
    const all = [...ref.current!.querySelectorAll('button')]
    const i = all.indexOf(document.activeElement as HTMLButtonElement)
    const to = { ArrowDown: i + 1, ArrowUp: i - 1 + all.length, Home: 0, End: all.length - 1 }[e.key]
    if (to !== undefined) { e.preventDefault(); all[to % all.length]!.focus() }
    if (e.key === 'Tab') { e.preventDefault(); close() }
  }
  return (
    <div ref={ref} popover={menu.touch ? 'manual' : 'auto'} className="context-menu" role="menu" aria-label={menu.title} onKeyDown={onKey} onContextMenu={e => e.preventDefault()}
      onToggle={e => { if (e.newState === 'closed') close() }}>
      <p>{menu.title}</p>
      {menu.items.map(i => (
        <button key={i.name} role={i.checked === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={i.checked} className={i.danger ? 'danger' : ''} onClick={() => { ref.current?.hidePopover(); i.run() }}>{i.name}</button>
      ))}
    </div>
  )
}
