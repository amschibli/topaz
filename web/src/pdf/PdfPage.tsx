import { AnnotationMode, TextLayer, type PageViewport, type PDFDocumentProxy } from 'pdfjs-dist'
import { memo, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { t } from '../i18n.ts'
import { markAt, MarkupLayer, type LayerProps } from './MarkupLayer.tsx'
import type { Mark, Selection } from './place.ts'
import { boxesOf, type Box } from './spots.ts'

/** Browsers cannot draw more than this, above all on phones. */
const LARGEST = 16_000_000
interface Link extends Box { url: string | null; dest: unknown }

const styleOf = (r: Box) => ({ left: `${r.left}%`, top: `${r.top}%`, width: `${r.width}%`, height: `${r.height}%` })

interface Props extends LayerProps {
  doc: PDFDocumentProxy
  /** Counted from 1. */
  number: number
  width: number
  /** The height if it is one wide. */
  shape: number
  marks: Mark[]
  /** Places the search found, and the one that is looked at. */
  found: Selection[]
  current: Selection | null
  /** Set until this place was scrolled to. */
  arriving: RefObject<Selection | null>
  onShape: (number: number, shape: number) => void
  /** The pieces of text on the page, as elements. */
  onPieces: (number: number, pieces: HTMLElement[] | null) => void
  onMark: (mark: Mark) => void
  onDest: (dest: unknown) => void
}
/** One page: the picture, and invisible text above it that can be selected. */
export const PdfPage = memo(function PdfPage({ doc, number, width, shape, marks, found, current, arriving, onShape, onPieces, onMark, onDest, ...layer }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const picture = useRef<HTMLDivElement>(null)
  const text = useRef<HTMLDivElement>(null)
  const pieces = useRef<HTMLElement[]>([])
  const [view, setView] = useState<PageViewport | null>(null)
  const natural = view?.width ?? 0
  const { marking } = layer
  /** Marks that were in the file and are deleted now. The page is drawn without them. */
  const gone = useSyncExternalStore(marking.subscribe, () => marking.state.gone.flatMap(g => (g.page === number ? [g.id] : [])).join())
  const [ready, setReady] = useState(0)
  const [links, setLinks] = useState<Link[]>([])
  const [failed, setFailed] = useState(false)
  const [boxes, setBoxes] = useState<{ marks: { mark: Mark; rects: Box[] }[]; found: Box[]; current: Box[] }>({ marks: [], found: [], current: [] })
  // While zooming, the old picture is stretched until it stands still.
  const [drawn, setDrawn] = useState(width)
  useEffect(() => { const timer = setTimeout(() => setDrawn(width), 200); return () => clearTimeout(timer) }, [width])

  useEffect(() => {
    let gone = false
    let layer: TextLayer | null = null
    const host = text.current!
    void (async () => {
      const page = await doc.getPage(number)
      if (gone) return
      const viewport = page.getViewport({ scale: 1 })
      setView(viewport)
      onShape(number, viewport.height / viewport.width)
      const [content, notes] = await Promise.all([page.getTextContent(), page.getAnnotations().catch(() => [])])
      if (gone) return
      layer = new TextLayer({ textContentSource: content, container: host, viewport })
      await layer.render()
      if (gone) return
      const end = document.createElement('div')
      end.className = 'end-of-text'
      host.append(end)
      pieces.current = layer.textDivs
      onPieces(number, layer.textDivs)
      setReady(n => n + 1)
      setLinks((notes as { subtype: string; rect: number[]; url?: string; dest?: unknown }[]).filter(n => n.subtype === 'Link' && (n.url || n.dest)).map(n => {
        const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = n.rect
        const [a, b, c, d] = [...viewport.convertToViewportPoint(x1, y1), ...viewport.convertToViewportPoint(x2, y2)] as [number, number, number, number]
        return { url: n.url ?? null, dest: n.dest ?? null, left: (Math.min(a, c) / viewport.width) * 100, top: (Math.min(b, d) / viewport.height) * 100, width: (Math.abs(c - a) / viewport.width) * 100, height: (Math.abs(d - b) / viewport.height) * 100 }
      }))
    })().catch(() => { if (!gone) setFailed(true) })
    return () => { gone = true; layer?.cancel(); onPieces(number, null); pieces.current = []; host.replaceChildren() }
  }, [doc, number, onShape, onPieces])

  useEffect(() => {
    let stop = () => {}
    let gone = false
    void doc.getPage(number).then(page => {
      if (gone) return
      const one = page.getViewport({ scale: 1 })
      const wanted = (drawn / one.width) * (devicePixelRatio || 1)
      const viewport = page.getViewport({ scale: Math.min(wanted, Math.sqrt(LARGEST / (one.width * one.height))) })
      const canvas = document.createElement('canvas')
      canvas.width = Math.floor(viewport.width)
      canvas.height = Math.floor(viewport.height)
      const task = page.render({ canvas, viewport, annotationMode: AnnotationMode.ENABLE_STORAGE })
      stop = () => task.cancel()
      return task.promise.then(() => { if (!gone) picture.current?.replaceChildren(canvas) })
    }).catch((e: Error) => { if (!gone && e.name !== 'RenderingCancelledException') setFailed(true) })
    return () => { gone = true; stop() }
  }, [doc, number, drawn, gone])

  useLayoutEffect(() => {
    if (!ready) return
    const page = box.current!.getBoundingClientRect()
    if (!page.width) return
    const of = (s: Selection) => boxesOf(pieces.current, s, page)
    setBoxes({ marks: marks.flatMap(mark => (mark.place.selection ? [{ mark, rects: of(mark.place.selection) }] : [])), found: found.flatMap(s => (current && s.join() === current.join() ? [] : of(s))), current: current ? of(current) : [] })
  }, [ready, marks, found, current])
  useLayoutEffect(() => {
    if (!boxes.current.length || !current || arriving.current !== current) return
    arriving.current = null
    box.current!.querySelector('.pdf-current')?.scrollIntoView({ block: 'center', inline: 'nearest' })
  }, [boxes, current, arriving])

  const height = Math.round(width * shape)
  const at = (e: { clientX: number; clientY: number }) => {
    const page = box.current!.getBoundingClientRect()
    const [x, y] = [((e.clientX - page.left) / page.width) * 100, ((e.clientY - page.top) / page.height) * 100]
    return boxes.marks.find(m => m.rects.some(r => x >= r.left && x <= r.left + r.width && y >= r.top && y <= r.top + r.height))?.mark
  }
  return (
    <div ref={box} className="pdf-page" data-page={number} role="region" aria-label={t`Page ${number}`} style={{ width, height, '--total-scale-factor': natural ? width / natural : 1 } as React.CSSProperties}
      onPointerDown={() => text.current!.classList.add('selecting')} onPointerUp={() => text.current!.classList.remove('selecting')} onPointerCancel={() => text.current!.classList.remove('selecting')}
      onMouseMove={e => { if (boxes.marks.length) box.current!.classList.toggle('over-mark', !!at(e)) }}
      onClick={e => {
        if (document.getSelection()?.isCollapsed === false || (e.target as HTMLElement).closest('a, button, textarea, .pdf-catch') || !view) return
        const [mark, page] = [at(e), box.current!.getBoundingClientRect()]
        void markAt(marking, number, view, (e.clientX - page.left) / page.width, (e.clientY - page.top) / page.height, (4 * view.width) / page.width).then(drawn => { layer.onChoose(drawn); if (!drawn && mark) onMark(mark) })
      }}>
      <div className="pdf-picture" ref={picture} aria-hidden="true" />
      <div className="pdf-marks" aria-hidden="true">
        {boxes.marks.flatMap(({ mark, rects }) => rects.map((r, i) => <i key={`${mark.note} ${mark.from} ${i}`} style={styleOf(r)} />))}
        {boxes.found.map((r, i) => <i key={'f' + i} className="pdf-found" style={styleOf(r)} />)}
        {boxes.current.map((r, i) => <i key={'c' + i} className="pdf-current" style={styleOf(r)} />)}
      </div>
      <div className="pdf-text" ref={text} />
      {links.map((l, i) => (l.url
        ? (/^(https?:|mailto:|tel:)/i.test(l.url) ? <a key={i} className="pdf-link" href={l.url} target="_blank" rel="noopener noreferrer" title={l.url} aria-label={l.url} style={styleOf(l)} /> : null)
        : <a key={i} className="pdf-link" href="#" aria-label={t`Link to another page`} style={styleOf(l)} onClick={e => { e.preventDefault(); onDest(l.dest) }} />))}
      {view && <MarkupLayer {...layer} number={number} view={view} pieces={pieces} />}
      {failed && <p className="error" role="alert">{t`This page cannot be shown.`}</p>}
    </div>
  )
})
