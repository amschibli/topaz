import { ChevronDown, ChevronUp, Highlighter, MessageSquarePlus, Minus, PenLine, Plus, ScanText, Search, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import { t } from '../i18n.ts'
import { nameOf } from '../links.ts'
import type { FileTexts } from '../fileTexts.ts'
import { PaneHead } from '../Pane.tsx'
import { fold } from '../search.ts'
import type { Vault } from '../vault.ts'
import { markingOf, type Marking } from './marking.ts'
import { around, HIGHLIGHTS, newKey, type HighlightItem, type Item, type TextItem } from './markup.ts'
import { ChosenBar, MarkupBar, TOOL_KEYS, useTools } from './MarkupBar.tsx'
import { textRect, type Chosen } from './MarkupLayer.tsx'
import { openPdf, type Opened } from './open.ts'
import { findIn, flow, GAP, keepSpot, marksIn, pageAt, pageName, readSpot, textOf, topsOf, type Mark, type Piece, type Place, type Selection } from './place.ts'
import { CardsMenu, MarksMenu, PageField, PickedBar, useZoom } from './parts.tsx'
import { PdfPage } from './PdfPage.tsx'
import { quadsOf, selectionOn } from './spots.ts'
import { problemOf } from '../problem.ts'

const NO_MARKS: Mark[] = []
const NOTHING: Selection[] = []
const ZOOM = [0.4, 5] as const
/** Wider than this, a page is hard to read on a large screen. */
const WIDEST = 900

interface Props {
  vault: Vault
  texts: FileTexts
  /** Shows the text of a scanned page. */
  onText: (page: number) => void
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
  onQuote: (text: string, place: Place) => void
  onCopy: (place: Place) => void
  onAsk: (text: string, page: number) => void
  /** Text for flashcards. */
  onCards: (passages: { text: string; place: Place }[]) => void
  onMark: (mark: Mark) => void
}

/** A PDF of the vault: to read, to search, to quote from, and to mark up. Marks are saved in the file itself, its own content stays as it is. */
export function PdfPane({ vault, texts, onText, dbName, path, active, half, target, quoteInto, onActivate, onClose, onQuote, onCopy, onAsk, onCards, onMark }: Props) {
  const latest = vault.fileUrl(path)
  const [url, setUrl] = useState(latest)
  const [opened, setOpened] = useState<Opened & { marking: Marking } | null>(null)
  // A version that was made here by marking something is on the screen already.
  if (latest !== url && !(opened?.marking.path === path && opened.marking.knows(vault.files.get(path)))) { setUrl(latest); setOpened(null) }
  const [error, setError] = useState('')
  const [password, setPassword] = useState<{ answer: (password: string) => void; wrong: boolean } | null>(null)
  useEffect(() => {
    let gone = false
    setOpened(null)
    setError('')
    const { opened, done } = openPdf(url, (answer, wrong) => { if (!gone) setPassword({ answer, wrong }) })
    let leave = () => Promise.resolve()
    opened.then(async o => {
      if (gone) return
      const m = markingOf(vault, texts, path, o.doc)
      leave = m.done
      const marking = await m.marking
      if (!gone) { setOpened({ ...o, marking }); setPassword(null) }
    }).catch((e: Error) => { if (!gone) setError(problemOf(e)) })
    // The file is needed until its last marks are saved.
    return () => { gone = true; void leave().finally(done) }
    // The path belongs to the address, and the texts are only told about it.
  }, [url, vault])
  const online = useSyncExternalStore(vault.subscribe, () => vault.state.kind === 'synced')
  useEffect(() => { if (online) opened?.marking.again() }, [online, opened])

  return (
    <section className={`pane pdf ${active ? 'active' : ''}`} aria-label={nameOf(path)} onFocusCapture={active ? undefined : onActivate} onPointerDownCapture={active ? undefined : onActivate}>
      {half && <PaneHead name={nameOf(path)} onClose={onClose} />}
      {error ? <p className="empty error" role="alert">{error}</p>
        : password ? <Password wrong={password.wrong} onAnswer={p => { const { answer } = password; setPassword(null); answer(p) }} />
        : opened ? <Pages key={url} {...{ vault, texts, onText, dbName, path, active, target, quoteInto, onQuote, onCopy, onAsk, onCards, onMark, opened }} />
        : <p className="empty muted" role="status">{t`Loading…`}</p>}
    </section>
  )
}

function Password({ wrong, onAnswer }: { wrong: boolean; onAnswer: (password: string) => void }) {
  const [value, setValue] = useState('')
  return (
    <form className="pdf-password" onSubmit={e => { e.preventDefault(); onAnswer(value) }}>
      <label>{t`This file needs a password`}<input type="password" value={value} autoFocus autoComplete="off" onChange={e => setValue(e.target.value)} /></label>
      {wrong && <p className="error" role="alert">{t`This password is wrong.`}</p>}
      <small className="muted">{t`It stays on this device and is not stored.`}</small>
      <button className="primary">{t`Open`}</button>
    </form>
  )
}

type PagesProps = Pick<Props, 'vault' | 'texts' | 'onText' | 'dbName' | 'path' | 'active' | 'target' | 'quoteInto' | 'onQuote' | 'onCopy' | 'onAsk' | 'onCards' | 'onMark'> & { opened: Opened & { marking: Marking } }
function Pages({ vault, texts, onText, dbName, path, active, target, quoteInto, onQuote, onCopy, onAsk, onCards, onMark, opened }: PagesProps) {
  const { doc, marking } = opened
  const scroller = useRef<HTMLDivElement>(null)
  const [shapes, setShapes] = useState(opened.shapes)
  const [room, setRoom] = useState(0)
  const spot = useRef(readSpot(dbName, path))
  const [zoom, setZoom] = useState(spot.current.zoom)
  const width = Math.round(Math.min(WIDEST, Math.max(200, room - 2 * GAP)) * zoom)
  const tops = useMemo(() => topsOf(shapes, width), [shapes, width])
  const now = useRef({ tops, width })
  now.current = { tops, width }
  const [seen, setSeen] = useState({ first: 0, last: 0, page: 1 })

  /** Works out which pages are on the screen, and remembers the place. */
  const look = useCallback(() => {
    const el = scroller.current
    const { tops } = now.current
    if (!el?.clientHeight) return
    const first = pageAt(tops, el.scrollTop)
    const last = pageAt(tops, el.scrollTop + el.clientHeight)
    // The page that fills the middle is the one that is read.
    const page = pageAt(tops, el.scrollTop + el.clientHeight / 2) + 1
    spot.current = { page: first + 1, down: Math.max(0, (el.scrollTop - tops[first]!) / (tops[first + 1]! - tops[first]!)), zoom: spot.current.zoom }
    setSeen(s => (s.first === first && s.last === last && s.page === page ? s : { first, last, page }))
  }, [])
  const goTo = useCallback((page: number, down = 0) => {
    const { tops } = now.current
    const i = Math.max(0, Math.min(tops.length - 2, page - 1))
    // At the very top, a little of the edge shows that the page begins here.
    scroller.current?.scrollTo({ top: tops[i]! + down * (tops[i + 1]! - tops[i]!) - (down ? 0 : GAP / 2) })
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
  useLayoutEffect(() => { if (room) { const { page, down } = spot.current; goTo(page, down) } }, [tops, room, goTo])
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const save = () => keepSpot(dbName, path, spot.current)
    const el = scroller.current!
    const onScroll = () => { look(); clearTimeout(timer); timer = setTimeout(save, 500) }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => { el.removeEventListener('scroll', onScroll); clearTimeout(timer); save() }
  }, [dbName, path, look])
  const onShape = useCallback((number: number, shape: number) => setShapes(s => (Math.abs(s[number - 1]! - shape) < 0.001 ? s : s.map((x, i) => (i === number - 1 ? shape : x)))), [])

  // ---- Zoom ----
  const zoomTo = useCallback((change: (z: number) => number) => setZoom(z => (spot.current.zoom = Math.round(Math.max(ZOOM[0], Math.min(ZOOM[1], change(z))) * 100) / 100)), [])
  useZoom(scroller, zoomTo)

  // ---- Highlights from the links in notes ----
  const version = useSyncExternalStore(vault.subscribe, () => `${vault.textVersion} ${vault.listVersion}`)
  const marks = useMemo(() => marksIn(vault.notes.values(), path, (t, source) => vault.findFile(t, source)), [vault, path, version])
  const byPage = useMemo(() => { const m = new Map<number, Mark[]>(); for (const x of marks) m.set(x.place.page, [...m.get(x.place.page) ?? [], x]); return m }, [marks])

  // ---- Text ----
  const pieces = useRef(new Map<number, HTMLElement[]>())
  const onPieces = useCallback((number: number, list: HTMLElement[] | null) => { if (list) pieces.current.set(number, list); else pieces.current.delete(number) }, [])
  const loaded = useRef(new Map<number, Promise<Piece[]>>())
  const textOn = useCallback((page: number) => {
    let p = loaded.current.get(page)
    if (!p) loaded.current.set(page, (p = doc.getPage(page).then(x => x.getTextContent()).then(c => c.items.filter((i): i is typeof i & Piece => 'str' in i), () => [])))
    return p
  }, [doc])
  /** What an AI has read from a scanned page. */
  const scanned = (page: number) => texts.of(path)?.[page - 1] ?? ''
  const [bare, setBare] = useState(false)
  useEffect(() => {
    let gone = false
    void textOn(seen.page).then(p => { if (!gone) setBare(!p.some(x => x.str.trim())) })
    return () => { gone = true }
  }, [textOn, seen.page])
  const [picked, setPicked] = useState<Place | null>(null)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const read = () => {
      const s = document.getSelection()
      const range = s && !s.isCollapsed && s.rangeCount ? s.getRangeAt(0) : null
      if (!range || !scroller.current?.contains(range.startContainer)) return setPicked(null)
      // A link can only mean one page, so what is on the next one is left out.
      for (const page of [...pieces.current.keys()].sort((a, b) => a - b)) {
        const selection = selectionOn(pieces.current.get(page)!, range)
        if (selection) return setPicked({ page, selection })
      }
      setPicked(null)
    }
    const changed = () => { clearTimeout(timer); timer = setTimeout(read, 200) }
    document.addEventListener('selectionchange', changed)
    return () => { document.removeEventListener('selectionchange', changed); clearTimeout(timer) }
  }, [])
  const withText = (fn: (text: string, place: Place) => void) => {
    const place = picked!
    void textOn(place.page).then(p => { fn(textOf(p, place.selection!), place); document.getSelection()?.removeAllRanges(); setPicked(null) })
  }

  // ---- Marking up ----
  const [marksUp, setMarksUp] = useState(() => localStorage.getItem('topaz-marking') === 'on')
  const [tools, setTools] = useTools()
  const [picking, setPicking] = useState<{ mark: Chosen; writing: boolean } | null>(null)
  const [editing, setEditing] = useState<Chosen | null>(null)
  useSyncExternalStore(marking.subscribe, () => marking.version)
  /** It may have been taken back in the meantime. */
  const isThere = (m: Chosen | null | undefined) => !!m && ('kind' in m ? marking.state.items.includes(m) : !marking.state.gone.includes(m))
  const mark = isThere(picking?.mark) ? picking!.mark : null
  const showTools = (on: boolean) => { setMarksUp(on); setTools({ tool: on && !marking.locked ? 'highlight' : null }); localStorage.setItem('topaz-marking', on ? 'on' : 'off') }
  const onChoose = useCallback((mark: Chosen | null) => setPicking(mark && { mark, writing: false }), [])
  const penSeen = useRef(false)
  const onPen = useCallback(() => { if (!penSeen.current) { penSeen.current = true; setTools({ finger: false }) } }, [])
  /** Highlights the selected text. */
  const highlight = async (comment: boolean) => {
    const place = picked!
    const pieces_ = pieces.current.get(place.page)
    const page = scroller.current!.querySelector(`[data-page="${place.page}"]`)
    if (!pieces_ || !page || marking.locked) return
    const view = (await doc.getPage(place.page)).getViewport({ scale: 1 })
    const quads = quadsOf(pieces_, place.selection!, page.getBoundingClientRect(), view)
    if (!quads.length) return
    const item: HighlightItem = { key: newKey(), kind: 'highlight', page: place.page, comment: '', color: tools.highlight, quads, rect: around(quads) }
    marking.add(item)
    document.getSelection()?.removeAllRanges()
    setPicked(null)
    setPicking(comment ? { mark: item, writing: true } : null)
  }
  const changeMark = (change: Partial<Item>) => { if (mark) setPicking({ mark: marking.change(mark, change), writing: false }) }
  const resize = async (size: number) => {
    const item = (mark && ('kind' in mark ? mark : mark.item)) as TextItem
    const view = (await doc.getPage(item.page)).getViewport({ scale: 1 })
    setTools({ size })
    changeMark({ size, rect: textRect(view, item.rect, item.text, size) } as Partial<Item>)
  }

  // ---- Flashcards ----
  /** Whole pages, or only the selected parts of them. */
  const cardsFrom = async (places: Place[]) => {
    const all = await Promise.all(places.map(async place => {
      const pieces = await textOn(place.page)
      return { place, text: place.selection ? flow(textOf(pieces, place.selection)) : pieces.map(p => p.str + (p.hasEOL ? '\n' : '')).join('').trim() || scanned(place.page) }
    }))
    const passages = all.filter(p => p.text)
    if (!passages.length) return t`There is no text here. It may be a scanned page.`
    onCards(passages)
    return null
  }
  const chosen = useMemo(() => { const seen = new Set<string>(); return marks.filter(m => m.place.selection && !seen.has(String([m.place.page, ...m.place.selection])) && seen.add(String([m.place.page, ...m.place.selection]))) }, [marks])

  // ---- Search ----
  const [finding, setFinding] = useState(false)
  const [found, setFound] = useState<{ page: number; /** Null on a scanned page, where it is not known where the word is. */ selection: Selection | null }[]>([])
  const [at, setAt] = useState(0)
  const [current, setCurrent] = useState<{ page: number; selection: Selection } | null>(null)
  const arriving = useRef<Selection | null>(null)
  const foundOn = useMemo(() => { const m = new Map<number, Selection[]>(); for (const f of found) if (f.selection) m.set(f.page, [...m.get(f.page) ?? [], f.selection]); return m }, [found])
  /** Marks a place and goes there. The page does the rest once it is drawn. */
  const show = useCallback((f: { page: number; selection: Selection | null } | null) => {
    const selection = f?.selection ? [...f.selection] as Selection : null
    arriving.current = selection
    setCurrent(f && selection && { page: f.page, selection })
    if (f && !(selection && pieces.current.has(f.page))) goTo(f.page)
  }, [goTo])
  const search = useRef(0)
  const lookFor = async (query: string) => {
    const mine = ++search.current
    const hits: typeof found = []
    if (query.trim().length > 1) for (let page = 1; page <= doc.numPages && hits.length < 1000; page++) {
      const pieces = await textOn(page)
      for (const selection of findIn(pieces, query, fold)) hits.push({ page, selection })
      if (!pieces.some(x => x.str.trim()) && fold(scanned(page)).includes(fold(query.trim()))) hits.push({ page, selection: null })
      if (mine !== search.current) return
    }
    // From the page that is read, not from the beginning.
    const next = Math.max(0, hits.findIndex(h => h.page >= spot.current.page))
    setFound(hits)
    setAt(next)
    show(hits[next] ?? null)
  }
  const step = (by: 1 | -1) => { if (!found.length) return; const i = (at + by + found.length) % found.length; setAt(i); show(found[i]!) }
  const closeFind = () => { search.current++; setFinding(false); setFound([]); show(null); scroller.current?.focus({ preventScroll: true }) }

  // Where a link leads to. Its text is marked, also if the note does not say so anymore.
  useEffect(() => {
    if (!target || !room) return
    if (target.place.page <= doc.numPages) show(target.place)
  }, [target, doc, show, !room])
  const onDest = useCallback((dest: unknown) => {
    void (async () => {
      const list = typeof dest === 'string' ? await doc.getDestination(dest) : dest
      const ref: unknown = Array.isArray(list) ? list[0] : null
      goTo(typeof ref === 'number' ? ref + 1 : (await doc.getPageIndex(ref as Parameters<typeof doc.getPageIndex>[0])) + 1)
    })().catch(() => { /* leads nowhere */ })
  }, [doc, goTo])

  // Wherever the focus is, for example still on the link that led here.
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
  const onKey = (e: Pick<KeyboardEvent, 'target' | 'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'preventDefault'>) => {
    if ((e.target as HTMLElement).closest('input, textarea') || e.altKey) return
    const key = e.key.toLowerCase()
    if ((e.ctrlKey || e.metaKey) && !marking.locked) {
      const run = key === 'z' ? (e.shiftKey ? () => marking.redo() : () => marking.undo()) : key === 'y' ? () => marking.redo() : null
      if (run) { e.preventDefault(); run() }
      return
    }
    if (e.ctrlKey || e.metaKey) return
    if (e.key === 'Escape' && (mark || tools.tool)) { e.preventDefault(); setPicking(null); if (!mark) setTools({ tool: null }) }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && mark && !marking.locked) { e.preventDefault(); marking.remove(mark) }
    else if (key === 'h' && picked) { e.preventDefault(); void highlight(false) }
    else if (!e.shiftKey && Object.hasOwn(TOOL_KEYS, key) && !marking.locked) { e.preventDefault(); setMarksUp(true); setTools({ tool: tools.tool === TOOL_KEYS[key] ? null : TOOL_KEYS[key]! }) }
    else if (e.key === '+' || e.key === '-') { e.preventDefault(); zoomTo(z => (e.key === '+' ? z * 1.2 : z / 1.2)) }
  }
  // When a button or a text field goes away, nothing has the focus. The keys still belong to this file.
  const keys = useRef(onKey)
  useEffect(() => { keys.current = onKey })
  useEffect(() => {
    if (!active) return
    const run = (e: globalThis.KeyboardEvent) => { if (e.target === document.body && !e.defaultPrevented && !document.querySelector('[aria-modal=true], dialog[open]')) keys.current(e as unknown as KeyboardEvent) }
    window.addEventListener('keydown', run)
    return () => window.removeEventListener('keydown', run)
  }, [active])
  return (
    <div className="pdf-view" onKeyDown={onKey}>
      <div className="pdf-bar" role="toolbar" aria-label={t`PDF`}>
        <PageField key={seen.page} page={seen.page} pages={doc.numPages} onGo={goTo} />
        <span className="pdf-zoom">
          <button className="icon" aria-label={t`Smaller`} title={t`Smaller`} onClick={() => zoomTo(z => z / 1.2)}><Minus /></button>
          <button title={t`Fit to the window`} onClick={() => zoomTo(() => 1)}>{`${Math.round(zoom * 100)}%`}</button>
          <button className="icon" aria-label={t`Larger`} title={t`Larger`} onClick={() => zoomTo(z => z * 1.2)}><Plus /></button>
        </span>
        <MarksMenu marks={marks} name={p => pageName(path, p)} onShow={show} />
        <CardsMenu page={seen.page} pages={doc.numPages} chosen={chosen.map(m => m.place)} onCreate={cardsFrom} />
        {bare && <button onClick={() => onText(seen.page)} title={t`This page is a picture. An AI can read its text.`}><ScanText /><span>{t`Text`}</span></button>}
        <button className="icon" aria-label={t`Mark up`} title={t`Mark up: highlight, draw and write in this file`} aria-expanded={marksUp} onClick={() => showTools(!marksUp)}><PenLine /></button>
        <button className="icon" aria-label={t`Search in this file`} title={`${t`Search in this file`} (Ctrl+F)`} aria-expanded={finding} onClick={() => (finding ? closeFind() : setFinding(true))}><Search /></button>
      </div>
      {marksUp && <MarkupBar marking={marking} tools={tools} onTools={setTools} />}
      {finding && (
        <form className="pdf-find" role="search" onSubmit={e => { e.preventDefault(); step(1) }}>
          <input type="search" autoFocus aria-label={t`Search in this file`} placeholder={t`Search in this file`} autoComplete="off" onChange={e => void lookFor(e.target.value)}
            onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); closeFind() } else if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); step(-1) } }} />
          <span className="muted" role="status">{found.length ? t`${at + 1} of ${found.length}` : t`Nothing found.`}</span>
          <button type="button" className="icon" aria-label={t`Previous place`} disabled={!found.length} onClick={() => step(-1)}><ChevronUp /></button>
          <button className="icon" aria-label={t`Next place`} disabled={!found.length}><ChevronDown /></button>
          <button type="button" className="icon" aria-label={t`Close the search`} onClick={closeFind}><X /></button>
        </form>
      )}
      <div className="pdf-pages" ref={scroller} tabIndex={0} role="document" aria-label={nameOf(path)}>
        {room > 0 && shapes.map((shape, i) => (i >= seen.first - 1 && i <= seen.last + 1
          ? <PdfPage key={i} doc={doc} number={i + 1} width={width} shape={shape} marks={byPage.get(i + 1) ?? NO_MARKS} found={foundOn.get(i + 1) ?? NOTHING} current={current?.page === i + 1 ? current.selection : null} arriving={arriving}
              onShape={onShape} onPieces={onPieces} onMark={onMark} onDest={onDest}
              marking={marking} tools={tools} chosen={mark} editing={isThere(editing) ? editing : null} scroller={scroller} onChoose={onChoose} onEdit={setEditing} onPen={onPen} />
          : <div key={i} className="pdf-page" style={{ width, height: Math.round(width * shape) }} />))}
      </div>
      {mark && !picked && !editing && <ChosenBar key={'kind' in mark ? mark.key : mark.id} mark={mark} writing={picking!.writing} locked={!!marking.locked} onChange={changeMark} onSize={s => void resize(s)} onEdit={() => { setEditing(mark); setPicking(null) }} onRemove={() => { marking.remove(mark); setPicking(null) }} onClose={() => setPicking(null)} />}
      {picked && (
        <PickedBar more={marking.locked ? null : <>
          <button className="pdf-high" onClick={() => void highlight(false)} title={`${t`Highlight`} (H)`} style={{ '--ink': `rgb(${tools.highlight.join(' ')})` } as React.CSSProperties}><Highlighter />{t`Highlight`}</button>
          <button onClick={() => void highlight(true)}><MessageSquarePlus />{t`Comment`}</button>
        </>} into={quoteInto} onQuote={() => withText(onQuote)} onCopy={() => { onCopy(picked); document.getSelection()?.removeAllRanges() }}
          onCards={() => withText((text, place) => onCards([{ text: flow(text), place }]))} onAsk={() => withText((text, place) => onAsk(text, place.page))} />
      )}
    </div>
  )
}
