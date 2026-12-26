import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { linksFor } from './embeds.ts'
import { Html } from './Html.tsx'
import { t } from './i18n.ts'
import { nameOf } from './links.ts'
import { sectionOf } from './outline.ts'
import { readingHtml } from './Reading.tsx'
import type { Vault } from './vault.ts'

/** The mouse has to rest on a link for this long, and may leave it for a moment on the way to the preview. */
const REST = 450
const LEAVE = 250
/** More than fits on the screen, and quick to draw even if the note is a book. */
const LENGTH = 4000

/** The beginning of a note or of one of its parts. Its name is above it already, so a first heading that says the same is left out. */
export function beginning(text: string, heading = '', name = '', max = LENGTH): string {
  const all = (heading && sectionOf(text, heading)) || text
  const first = /^((?:---\r?\n[\s\S]*?\n---[ \t]*\r?\n)?\s*)#\s+(.*?)[\s#]*(?:\r?\n|$)/.exec(all)
  const part = first && name && first[2]!.toLowerCase() === name.toLowerCase() ? first[1]! + all.slice(first[0].length) : all
  if (part.length <= max) return part
  const end = part.lastIndexOf('\n', max)
  return part.slice(0, end > max / 2 ? end : max) + '\n\n…'
}

interface Target { path: string; heading: string; box: DOMRect }
/** The note behind a link in a text, or null. In the editor a link says what was written, elsewhere it has an address. */
function targetOf(el: Element, vault: Vault): Target | null {
  const link = el.closest<HTMLElement>('.md-wikilink[data-target], .md a[href^="#/"]')
  if (!link || link.closest('.link-preview')) return null
  let path: string | null = null
  if (link.dataset.target !== undefined) path = vault.links.resolve(link.dataset.target, link.closest<HTMLElement>('[data-note]')?.dataset.note ?? '')
  else { try { path = decodeURIComponent(link.getAttribute('href')!.slice(2).split('?')[0]!) } catch { return null } }
  return path && vault.notes.has(path) ? { path, heading: link.dataset.heading ?? '', box: link.getBoundingClientRect() } : null
}

/** Shows the start of a note while the mouse rests on a link to it. Without a mouse there is nothing to rest. */
export function LinkPreview({ vault }: { vault: Vault }) {
  const [shown, setShown] = useState<Target | null>(null)
  const card = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return
    let timer = 0
    let on: Element | null = null
    const stop = () => { clearTimeout(timer); on = null; setShown(null) }
    const over = (e: MouseEvent) => {
      const el = e.target as Element
      if (card.current?.contains(el)) { clearTimeout(timer); on = card.current; return }
      const link = el.closest?.('a, .md-wikilink') ?? null
      if (link === on) return
      on = link
      clearTimeout(timer)
      // With a button down, the user selects text or drags something.
      if (link && !e.buttons && targetOf(link, vault)) timer = window.setTimeout(() => setShown(link.isConnected ? targetOf(link, vault) : null), REST)
      else timer = window.setTimeout(() => setShown(null), LEAVE)
    }
    const scroll = (e: Event) => { if (!card.current?.contains(e.target as Node)) stop() }
    const press = (e: Event) => { if (!card.current?.contains(e.target as Node)) stop() }
    const listen: [string, (e: any) => void][] = [['mouseover', over], ['scroll', scroll], ['mousedown', press], ['keydown', stop], ['hashchange', stop], ['blur', stop]]
    for (const [name, fn] of listen) window.addEventListener(name, fn, { capture: true, passive: true })
    return () => { clearTimeout(timer); for (const [name, fn] of listen) window.removeEventListener(name, fn, { capture: true }) }
  }, [vault])
  const text = shown ? vault.notes.get(shown.path)?.text : undefined
  const html = useMemo(() => (shown && text !== undefined ? readingHtml(beginning(text, shown.heading, nameOf(shown.path)), linksFor(vault, shown.path)) : ''), [shown, text, vault])
  // Below the link if there is room, or else above it.
  useLayoutEffect(() => {
    const el = card.current
    if (!el || !shown) return
    const { box } = shown
    const room = { below: innerHeight - box.bottom - 16, above: box.top - 16 }
    const below = room.below >= Math.min(el.scrollHeight, 300) || room.below >= room.above
    el.style.maxHeight = Math.min(360, below ? room.below : room.above) + 'px'
    el.style.left = Math.max(8, Math.min(box.left, innerWidth - el.offsetWidth - 8)) + 'px'
    el.style.top = below ? box.bottom + 6 + 'px' : Math.max(8, box.top - 6 - el.offsetHeight) + 'px'
  }, [shown, html])
  if (!shown || text === undefined) return null
  return (
    <div ref={card} className="link-preview" role="tooltip" onClick={e => { if ((e.target as Element).closest('a')) setShown(null) }}>
      <strong>{nameOf(shown.path)}{shown.heading && ` › ${shown.heading.replace(/^\^/, '').replaceAll('#', ' › ')}`}</strong>
      {html.trim() ? <Html className="md" html={html} /> : <p className="muted">{t`This note is empty.`}</p>}
    </div>
  )
}
