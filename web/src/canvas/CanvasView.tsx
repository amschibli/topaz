import { Maximize, Minus, Plus } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { linksFor } from '../embeds.ts'
import { Html } from '../Html.tsx'
import { t } from '../i18n.ts'
import { hashOf, isPage, mediaKind, nameOf } from '../links.ts'
import { sectionOf } from '../outline.ts'
import { readingHtml } from '../Reading.tsx'
import type { Vault } from '../vault.ts'
import { readCanvas, type CanvasNode } from './read.ts'

const [SMALLEST, LARGEST] = [0.1, 2]
/** A card shows the start of a long note. */
const LONG = 8000
const limit = (z: number) => Math.min(LARGEST, Math.max(SMALLEST, z))

function FileCard({ vault, path, node }: { vault: Vault; path: string; node: CanvasNode & { type: 'file' } }) {
  const file = vault.notes.has(node.file) || vault.files.has(node.file) ? node.file : vault.links.resolve(node.file, path) ?? vault.findFile(node.file, path)
  const text = file ? vault.notes.get(file)?.text : undefined
  const html = useMemo(() => {
    if (!file || text === undefined) return ''
    const part = node.part ? sectionOf(text, node.part) ?? text : text
    return readingHtml(part.length > LONG ? part.slice(0, part.lastIndexOf('\n', LONG) + 1 || LONG) + '\n\n…' : part, linksFor(vault, file, 1))
  }, [text, file, node.part, vault, vault.listVersion])
  if (!file) return <p className="muted">{t`There is no file “${node.file}” in this vault.`}</p>
  const kind = text === undefined ? mediaKind(file) : null
  const url = vault.fileUrl(file)
  const name = nameOf(file) + (node.part ? ' › ' + node.part.replace(/^\^/, '').replaceAll('#', ' › ') : '')
  if (kind === 'image') return <a href={url} target="_blank" rel="noopener"><img src={url} alt={nameOf(file)} draggable={false} /></a>
  return (
    <>
      {text !== undefined || isPage(file) ? <a className="canvas-title" href={hashOf(file)}>{name}</a> : <a className="canvas-title" href={url} target="_blank" rel="noopener">{name}</a>}
      {kind === 'audio' && <audio controls preload="none" src={url} />}
      {kind === 'video' && <video controls preload="none" src={url} />}
      {text !== undefined && <Html className="md" html={html} />}
    </>
  )
}

function Card({ vault, path, node }: { vault: Vault; path: string; node: CanvasNode }) {
  const own = node.type === 'text' ? node.text : ''
  const html = useMemo(() => (own ? readingHtml(own, linksFor(vault, path, 1)) : ''), [own, path, vault, vault.listVersion])
  const style = { left: node.x, top: node.y, width: node.width, height: node.height, ...(node.color && { '--color': node.color }) } as CSSProperties
  return (
    <div className={`canvas-node ${node.type}`} style={style}>
      {node.type === 'group' ? node.label && <strong>{node.label}</strong>
        : node.type === 'text' ? <Html className="md" html={html} />
        : node.type === 'file' ? <FileCard vault={vault} path={path} node={node} />
        // A page from the internet is not loaded by itself, because that would tell its server about you.
        : /^https?:\/\//i.test(node.url) ? <a href={node.url} target="_blank" rel="noopener noreferrer">{node.url}</a> : <span>{node.url}</span>}
    </div>
  )
}

/** A canvas of Obsidian, to look at. The file is never changed. */
export function CanvasView({ vault, path, text }: { vault: Vault; path: string; text: string }) {
  const canvas = useMemo(() => { try { return readCanvas(text) } catch (e) { return e as Error } }, [text])
  const box = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(1)
  const now = useRef(1)
  /** What has to stay in its place while the size changes: a point of the canvas, and where it is on the screen. */
  const hold = useRef<{ x: number; y: number; at: [number, number] } | null>(null)
  const size = canvas instanceof Error ? null : canvas

  function change(next: number, at?: [number, number]) {
    const el = box.current!
    const [x, y] = at ?? [el.clientWidth / 2, el.clientHeight / 2]
    hold.current = { x: (el.scrollLeft + x) / now.current, y: (el.scrollTop + y) / now.current, at: [x, y] }
    now.current = limit(next)
    setZoom(now.current)
  }
  const fit = () => { const el = box.current; if (el && size) { now.current = limit(Math.min(1, el.clientWidth / size.width, el.clientHeight / size.height)); hold.current = { x: 0, y: 0, at: [0, 0] }; setZoom(now.current) } }
  useLayoutEffect(fit, [path])
  useLayoutEffect(() => {
    const h = hold.current
    if (!h || !box.current) return
    hold.current = null
    box.current.scrollLeft = h.x * zoom - h.at[0]
    box.current.scrollTop = h.y * zoom - h.at[1]
  }, [zoom])
  const wheel = useRef(change)
  wheel.current = change
  useEffect(() => {
    const el = box.current
    if (!el) return
    // React's own listener could not keep the browser from changing the size of the whole page.
    const run = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const r = el.getBoundingClientRect()
      wheel.current(now.current * Math.exp(-e.deltaY / (e.deltaMode ? 8 : 240)), [e.clientX - r.left, e.clientY - r.top])
    }
    el.addEventListener('wheel', run, { passive: false })
    return () => el.removeEventListener('wheel', run)
  }, [size === null])

  /** Moves the canvas with the mouse. Fingers do that by themselves. */
  function drag(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerType !== 'mouse' || e.button !== 0 || (e.target as Element).closest('.canvas-node:not(.group)')) return
    const el = e.currentTarget
    const from = { x: e.clientX + el.scrollLeft, y: e.clientY + el.scrollTop }
    const move = (m: globalThis.PointerEvent) => { el.scrollLeft = from.x - m.clientX; el.scrollTop = from.y - m.clientY }
    const end = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end) }
    el.setPointerCapture(e.pointerId)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', end)
    el.addEventListener('pointercancel', end)
  }

  if (canvas instanceof Error) return <p className="empty error" role="alert">{canvas.message}</p>
  if (!canvas.nodes.length) return <p className="empty muted">{t`This canvas is empty.`}</p>
  return (
    <>
      <div className="canvas-bar">
        <button className="icon" aria-label={t`Smaller`} title={t`Smaller`} onClick={() => change(zoom / 1.25)}><Minus /></button>
        <span className="muted">{Math.round(zoom * 100)} %</span>
        <button className="icon" aria-label={t`Larger`} title={t`Larger`} onClick={() => change(zoom * 1.25)}><Plus /></button>
        <button className="icon" aria-label={t`Show everything`} title={t`Show everything`} onClick={fit}><Maximize /></button>
      </div>
      <div className="canvas-box" ref={box} tabIndex={0} role="region" aria-label={nameOf(path)} onPointerDown={drag}>
        <div style={{ width: canvas.width * zoom, height: canvas.height * zoom }}>
          <div className="canvas-sheet" style={{ width: canvas.width, height: canvas.height, transform: `scale(${zoom})` }}>
            {canvas.nodes.filter(n => n.type === 'group').map((n, i) => <Card key={n.id || i} {...{ vault, path }} node={n} />)}
            <svg width={canvas.width} height={canvas.height} aria-hidden="true">
              {canvas.edges.map((e, i) => (
                <g key={e.id || i} style={e.color ? { '--color': e.color } as CSSProperties : undefined}><path d={e.line} />{e.arrows.map(a => <polygon key={a} points={a} />)}</g>
              ))}
            </svg>
            {canvas.nodes.filter(n => n.type !== 'group').map((n, i) => <Card key={n.id || i} {...{ vault, path }} node={n} />)}
            {canvas.edges.map((e, i) => e.label && <span className="canvas-label" key={e.id || i} style={{ left: e.x, top: e.y }}>{e.label}</span>)}
          </div>
        </div>
      </div>
    </>
  )
}
