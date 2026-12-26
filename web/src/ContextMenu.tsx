import { useEffect, useRef, type KeyboardEvent } from 'react'

export interface MenuItem { name: string; run: () => void; danger?: boolean; checked?: boolean }
export interface MenuAt { x: number; y: number; title: string; items: MenuItem[]; from: HTMLElement }

/** Opens at the pointer or, from the keyboard, below what has the focus. */
export function menuAt(e: { clientX: number; clientY: number; currentTarget: EventTarget; preventDefault: () => void }, title: string, items: MenuItem[]): MenuAt {
  e.preventDefault()
  const from = e.currentTarget as HTMLElement
  const box = from.getBoundingClientRect()
  const inside = e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom
  return { x: inside ? e.clientX : box.left + 24, y: inside ? e.clientY : box.bottom, title, items, from }
}

export function ContextMenu({ menu, onClose }: { menu: MenuAt; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showPopover()
    const { width, height } = el.getBoundingClientRect()
    el.style.left = `${Math.max(8, Math.min(menu.x, innerWidth - width - 8))}px`
    el.style.top = `${Math.max(8, Math.min(menu.y, innerHeight - height - 8))}px`
    el.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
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
    <div ref={ref} popover="auto" className="context-menu" role="menu" aria-label={menu.title} onKeyDown={onKey} onContextMenu={e => e.preventDefault()}
      onToggle={e => { if (e.newState === 'closed') close() }}>
      <p>{menu.title}</p>
      {menu.items.map(i => (
        <button key={i.name} role={i.checked === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={i.checked} className={i.danger ? 'danger' : ''} onClick={() => { ref.current?.hidePopover(); i.run() }}>{i.name}</button>
      ))}
    </div>
  )
}
