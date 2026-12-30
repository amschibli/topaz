import { ChevronDown, ChevronUp, GalleryVerticalEnd, Minus, Plus, Search, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import { t } from '../i18n.ts'
import { isSlides, nameOf } from '../links.ts'
import { PaneHead } from '../Pane.tsx'
import { CardsMenu, MarksMenu, PageField, PickedBar, useZoom } from '../pdf/parts.tsx'
import { flow, keepSpot, marksIn, pageName, readSpot, type Place } from '../pdf/place.ts'
import { fold } from '../search.ts'
import type { Vault } from '../vault.ts'
import { pictureOf } from './package.ts'
import { openOffice, type Office } from './read.ts'
import { SlideView, WordPart, type PictureUrl } from './show.tsx'
import { slideText } from './slides.ts'
import { partText } from './word.ts'
import { problemOf } from '../problem.ts'

const ZOOM = [0.5, 4] as const
/** Wider than this, a slide is hard to look at on a large screen. */
const WIDEST = 1000

interface Props {
  vault: Vault
  dbName: string
  path: string
  active: boolean
  half: boolean
  /** Where a link leads to. A new object goes there again. */
  target: { place: Place } | null
  /** The name of the note that gets quotes. */
  quoteInto: string
  onActivate: () => void
  onClose: () => void
  onQuote: (text: string, place: Place, title: string) => void
  onCopy: (place: Place, title: string) => void
  onAsk: (text: string, page: number) => void
  onCards: (passages: { text: string; place: Place; title: string }[]) => void
}

/** A Word or PowerPoint file of the vault: to read, to search, and to quote from. The file itself is never changed. */
export function OfficePane({ vault, path, active, half, onActivate, onClose, ...p }: Props) {
  const url = vault.fileUrl(path)
  const [office, setOffice] = useState<Office | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const stop = new AbortController()
    setOffice(null)
    setError('')
    void (async () => {
      const res = await fetch(url, { signal: stop.signal }).catch(() => null)
      if (stop.signal.aborted) return
      if (!res?.ok) throw new Error(t`This file could not be loaded.`)
      const opened = await openOffice(path, await res.blob())
      if (!stop.signal.aborted) setOffice(opened)
    })().catch((e: Error) => { if (!stop.signal.aborted) setError(problemOf(e)) })
    return () => stop.abort()
  }, [url, path])
  return (
    <section className={`pane pdf ${active ? 'active' : ''}`} aria-label={nameOf(path)} onFocusCapture={active ? undefined : onActivate} onPointerDownCapture={active ? undefined : onActivate}>
      {half && <PaneHead name={nameOf(path)} onClose={onClose} />}
      {error ? <p className="empty error" role="alert">{error}</p>
        : office ? <Pages key={url} {...p} {...{ vault, path, active, office }} />
        : <p className="empty muted" role="status">{t`Loading…`}</p>}
    </section>
  )
}

/** The text of a selection, with formulas as they are written in notes. */
function textOfRange(range: Range): string {
  const out: string[] = []
  const walk = (n: Node) => {
    if (n instanceof Text) return void out.push(n.data)
    if (!(n instanceof Element || n instanceof DocumentFragment)) return
    if (n instanceof HTMLElement && n.dataset.tex !== undefined) return void out.push(n.dataset.display === undefined ? `$${n.dataset.tex}$` : `$$${n.dataset.tex}$$`)
    for (const c of n.childNodes) walk(c)
    if (n instanceof Element && /^(P|H\d|DIV|TR|TD|TH|LI)$/.test(n.tagName)) out.push('\n')
  }
  walk(range.cloneContents())
  return out.join('').replace(/\u200B/g, '')
}
const partOf = (n: Node | null) => Number((n instanceof Element ? n : n?.parentElement)?.closest<HTMLElement>('[data-part]')?.dataset.part ?? 0)

/** All places of some words, also across changes of the look. */
function findRanges(root: HTMLElement, query: string): Range[] {
  const words = fold(query).trim().split(/\s+/).filter(Boolean)
  if (!words.length || query.trim().length < 2) return []
  const nodes: { node: Text; at: number }[] = []
  let all = ''
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, n => (n.parentElement?.closest('.math') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT))
  let block: Element | null = null
  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    const now = node.parentElement!.closest('p, h1, h2, h3, h4, h5, h6, .office-item, td, th')
    if (now !== block) { all += '\n'; block = now }
    nodes.push({ node, at: all.length })
    all += node.data
  }
  const find = (pos: number, end: boolean) => { const i = nodes.findLastIndex(n => (end ? n.at < pos : n.at <= pos)); const n = nodes[Math.max(0, i)]!; return [n.node, Math.min(pos - n.at, n.node.length)] as const }
  const pattern = new RegExp(words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), 'g')
  return [...fold(all).matchAll(pattern)].slice(0, 1000).map(m => { const r = document.createRange(); r.setStart(...find(m.index, false)); r.setEnd(...find(m.index + m[0].length, true)); return r })
}

type PagesProps = Pick<Props, 'vault' | 'dbName' | 'path' | 'active' | 'target' | 'quoteInto' | 'onQuote' | 'onCopy' | 'onAsk' | 'onCards'> & { office: Office }
function Pages({ vault, dbName, path, active, target, quoteInto, onQuote, onCopy, onAsk, onCards, office }: PagesProps) {
  const slides = office.kind === 'slides' ? office.slides : null
  const parts = office.kind === 'word' ? office.parts : null
  const count = slides?.length ?? parts!.length
  const titleOf = useCallback((page: number) => (slides ? slides[page - 1]?.title : parts![page - 1]?.title) ?? '', [slides, parts])
  const textOn = (page: number) => { const s = slides?.[page - 1]; const p = parts?.[page - 1]; return s ? slideText(s) : p ? [p.title, partText(p)].filter((x, i, a) => i || !a[1]?.startsWith(x)).join('\n') : '' }

  // ---- Pictures ----
  const urls = useRef(new Map<string, string | null>())
  useEffect(() => { const all = urls.current; return () => { for (const u of all.values()) if (u) URL.revokeObjectURL(u); all.clear() } }, [])
  const pictureUrl = useCallback<PictureUrl>(name => {
    let u = urls.current.get(name)
    if (u === undefined) { const blob = pictureOf(office.p, name); urls.current.set(name, (u = blob && URL.createObjectURL(blob))) }
    return u
  }, [office])

  // ---- Place and size ----
  const scroller = useRef<HTMLDivElement>(null)
  const spot = useRef(readSpot(dbName, path))
  const [room, setRoom] = useState(0)
  const [zoom, setZoom] = useState(spot.current.zoom)
  const [page, setPage] = useState(Math.min(spot.current.page, count))
  const width = Math.round(Math.min(WIDEST, Math.max(200, room - 24)) * zoom)
  const sections = () => [...scroller.current?.querySelectorAll<HTMLElement>('[data-part]') ?? []]
  const topOf = (el: HTMLElement) => el.getBoundingClientRect().top - scroller.current!.getBoundingClientRect().top + scroller.current!.scrollTop
  const look = useCallback(() => {
    const el = scroller.current
    if (!el?.clientHeight) return
    const all = sections()
    const first = Math.max(0, all.findLastIndex(s => topOf(s) <= el.scrollTop + 4))
    const middle = Math.max(0, all.findLastIndex(s => topOf(s) <= el.scrollTop + el.clientHeight * (slides ? 0.5 : 0.25)))
    const s = all[first]
    if (s) spot.current = { page: first + 1, down: Math.max(0, Math.min(1, (el.scrollTop - topOf(s)) / Math.max(1, s.offsetHeight))), zoom: spot.current.zoom }
    setPage(middle + 1)
  }, [slides])
  const goTo = useCallback((page: number, down = 0) => {
    const s = sections()[page - 1]
    if (s) scroller.current!.scrollTop = topOf(s) + down * s.offsetHeight - (down ? 0 : 6)
    look()
  }, [look])
  useLayoutEffect(() => {
    const el = scroller.current!
    const size = new ResizeObserver(() => { if (el.clientWidth) setRoom(el.clientWidth) })
    size.observe(el)
    setRoom(el.clientWidth)
    return () => size.disconnect()
  }, [])
  // Another size keeps the same line at the top.
  useLayoutEffect(() => { if (room) goTo(Math.min(count, spot.current.page), spot.current.down) }, [room, zoom, goTo, count])
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const save = () => keepSpot(dbName, path, spot.current)
    const el = scroller.current!
    const onScroll = () => { look(); clearTimeout(timer); timer = setTimeout(save, 500) }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => { el.removeEventListener('scroll', onScroll); clearTimeout(timer); save() }
  }, [dbName, path, look])
  const zoomTo = useCallback((change: (z: number) => number) => setZoom(z => (spot.current.zoom = Math.round(Math.max(ZOOM[0], Math.min(ZOOM[1], change(z))) * 100) / 100)), [])
  useZoom(scroller, zoomTo)

  // ---- Where links lead ----
  const [arrived, setArrived] = useState(0)
  useEffect(() => {
    if (!target || !room) return
    const { page } = target.place
    if (page > count) return
    goTo(page)
    setArrived(page)
    const timer = setTimeout(() => setArrived(0), 2000)
    return () => clearTimeout(timer)
  }, [target, !room, count, goTo])
  useEffect(() => { sections().forEach((s, i) => s.classList.toggle('arrived', i + 1 === arrived)) }, [arrived])
  const version = useSyncExternalStore(vault.subscribe, () => `${vault.textVersion} ${vault.listVersion}`)
  const marks = useMemo(() => marksIn(vault.notes.values(), path, (t, source) => vault.findFile(t, source)), [vault, path, version])

  // ---- The selected text ----
  const [picked, setPicked] = useState<{ page: number; text: string } | null>(null)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const read = () => {
      const s = document.getSelection()
      const range = s && !s.isCollapsed && s.rangeCount ? s.getRangeAt(0).cloneRange() : null
      const page = range && scroller.current?.contains(range.startContainer) ? partOf(range.startContainer) : 0
      if (!range || !page) return setPicked(null)
      // A link can only mean one part, so what is in the next one is left out.
      const section = sections()[page - 1]!
      if (!section.contains(range.endContainer) && section.lastChild) range.setEndAfter(section.lastChild)
      const text = textOfRange(range).trim()
      setPicked(text ? { page, text } : null)
    }
    const changed = () => { clearTimeout(timer); timer = setTimeout(read, 200) }
    document.addEventListener('selectionchange', changed)
    return () => { document.removeEventListener('selectionchange', changed); clearTimeout(timer) }
  }, [])
  const withText = (fn: (text: string, place: Place, title: string) => void) => { fn(picked!.text, { page: picked!.page, selection: null }, titleOf(picked!.page)); document.getSelection()?.removeAllRanges(); setPicked(null) }

  // ---- Flashcards ----
  const cardsFrom = async (places: Place[]) => {
    const passages = places.map(place => ({ place, text: textOn(place.page), title: titleOf(place.page) })).filter(p => p.text.trim())
    if (!passages.length) return slides ? t`There is no text on this slide.` : t`There is no text here.`
    onCards(passages)
    return null
  }
  const [cardProblem, setCardProblem] = useState('')

  // ---- Search ----
  const [finding, setFinding] = useState(false)
  const [found, setFound] = useState<Range[]>([])
  const [at, setAt] = useState(0)
  const mark = (all: Range[], now: Range | undefined) => {
    if (!('highlights' in CSS)) return
    if (all.length) { CSS.highlights.set('office-found', new Highlight(...all)); if (now) CSS.highlights.set('office-now', new Highlight(now)) } else { CSS.highlights.delete('office-found'); CSS.highlights.delete('office-now') }
  }
  const showHit = (list: Range[], i: number) => {
    const r = list[i]
    mark(list, r)
    if (!r) return
    const el = scroller.current!
    // Places in closed notes of the speaker cannot be shown before they are open.
    const closed = r.startContainer.parentElement?.closest('details')
    if (closed) closed.open = true
    const box = r.getBoundingClientRect()
    const view = el.getBoundingClientRect()
    if (box.top < view.top + 30 || box.bottom > view.bottom - 30) el.scrollTop += box.top - view.top - view.height / 3
    if (box.left < view.left || box.right > view.right) el.scrollLeft += box.left - view.left - view.width / 3
  }
  const lookFor = (query: string) => {
    const hits = findRanges(scroller.current!, query)
    const next = Math.max(0, hits.findIndex(h => partOf(h.startContainer) >= spot.current.page))
    setFound(hits)
    setAt(next)
    showHit(hits, next)
  }
  const step = (by: 1 | -1) => { if (!found.length) return; const i = (at + by + found.length) % found.length; setAt(i); showHit(found, i) }
  const closeFind = () => { setFinding(false); setFound([]); mark([], undefined); scroller.current?.focus({ preventScroll: true }) }
  useEffect(() => () => mark([], undefined), [])
  useEffect(() => {
    if (!active) return
    const onFind = (e: globalThis.KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'f' || document.querySelector('dialog[open]')) return
      e.preventDefault()
      setFinding(true)
    }
    window.addEventListener('keydown', onFind)
    return () => window.removeEventListener('keydown', onFind)
  }, [active])
  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input, select') || e.ctrlKey || e.metaKey || e.altKey) return
    if (e.key === '+' || e.key === '-') { e.preventDefault(); zoomTo(z => (e.key === '+' ? z * 1.2 : z / 1.2)) }
  }

  const content = useMemo(() => (slides
    ? room > 0 && slides.map((s, i) => <SlideView key={i} slide={s} number={i + 1} size={office as { width: number; height: number }} width={width} url={pictureUrl} />)
    : <div className="md office-word" style={{ fontSize: `${zoom}em` }}>{!parts!.some(p => p.blocks.length) && <p className="muted">{t`This file is empty.`}</p>}{parts!.map((p, i) => <WordPart key={i} part={p} number={i + 1} url={pictureUrl} />)}</div>), [office, slides, parts, width, room > 0, slides ? 0 : zoom, pictureUrl])
  return (
    <div className="pdf-view" onKeyDown={onKey}>
      <div className="pdf-bar" role="toolbar" aria-label={isSlides(path) ? 'PowerPoint' : 'Word'}>
        {slides ? <PageField key={page} page={page} pages={count} onGo={goTo} />
          : count > 1 && (
            <select className="office-parts" aria-label={t`Section`} value={page} onChange={e => goTo(Number(e.target.value))}>
              {parts!.map((p, i) => <option key={i} value={i + 1}>{p.title || (i ? t`Part ${i + 1}` : t`Beginning`)}</option>)}
            </select>
          )}
        <span className="pdf-zoom">
          <button className="icon" aria-label={t`Smaller`} title={t`Smaller`} onClick={() => zoomTo(z => z / 1.2)}><Minus /></button>
          <button title={t`Fit to the window`} onClick={() => zoomTo(() => 1)}>{`${Math.round(zoom * 100)}%`}</button>
          <button className="icon" aria-label={t`Larger`} title={t`Larger`} onClick={() => zoomTo(z => z * 1.2)}><Plus /></button>
        </span>
        <MarksMenu marks={marks} name={p => titleOf(p) || pageName(path, p)} onShow={p => { goTo(p.page); setArrived(p.page); setTimeout(() => setArrived(0), 2000) }} />
        {slides ? <CardsMenu slides page={page} pages={count} chosen={[...new Set(marks.map(m => m.place.page))].map(page => ({ page, selection: null }))} onCreate={cardsFrom} /> : (
          <details className="menu" onToggle={e => { if (!e.currentTarget.open) setCardProblem('') }} onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false }}>
            <summary aria-label={t`Create flashcards with AI`} title={t`Create flashcards with AI`}><GalleryVerticalEnd /></summary>
            <div className="menu-items" onClick={e => { const menu = e.currentTarget.parentElement as HTMLDetailsElement; const all = (e.target as HTMLElement).closest('button')?.dataset.all; if (all !== undefined) void cardsFrom((all ? parts!.map((_, i) => i + 1) : [page]).map(page => ({ page, selection: null }))).then(wrong => { setCardProblem(wrong ?? ''); if (!wrong) menu.open = false }) }}>
              {count > 1 && <button data-all="">{t`From “${titleOf(page) || pageName(path, page)}”`}</button>}
              <button data-all="1">{t`From the whole file`}</button>
              {cardProblem && <p className="error" role="alert">{cardProblem}</p>}
            </div>
          </details>
        )}
        <button className="icon" aria-label={t`Search in this file`} title={`${t`Search in this file`} (Ctrl+F)`} aria-expanded={finding} onClick={() => (finding ? closeFind() : setFinding(true))}><Search /></button>
      </div>
      {finding && (
        <form className="pdf-find" role="search" onSubmit={e => { e.preventDefault(); step(1) }}>
          <input type="search" autoFocus aria-label={t`Search in this file`} placeholder={t`Search in this file`} autoComplete="off" onChange={e => lookFor(e.target.value)}
            onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); closeFind() } else if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); step(-1) } }} />
          <span className="muted" role="status">{found.length ? t`${at + 1} of ${found.length}` : t`Nothing found.`}</span>
          <button type="button" className="icon" aria-label={t`Previous place`} disabled={!found.length} onClick={() => step(-1)}><ChevronUp /></button>
          <button className="icon" aria-label={t`Next place`} disabled={!found.length}><ChevronDown /></button>
          <button type="button" className="icon" aria-label={t`Close the search`} onClick={closeFind}><X /></button>
        </form>
      )}
      <div className={slides ? 'pdf-pages office-slides' : 'reading office-text'} ref={scroller} tabIndex={0} role="document" aria-label={nameOf(path)}>{content}</div>
      {picked && (
        <PickedBar into={quoteInto} onQuote={() => withText(onQuote)} onCopy={() => { onCopy({ page: picked.page, selection: null }, titleOf(picked.page)); document.getSelection()?.removeAllRanges() }}
          onCards={() => withText((text, place, title) => onCards([{ text: flow(text), place, title }]))} onAsk={() => withText((text, place) => onAsk(text, place.page))} />
      )}
    </div>
  )
}
