/** Shows what word.ts and slides.ts have read. */
import { memo, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { t } from '../i18n.ts'
import { showMath } from '../rich.ts'
import type { Block, Cell, Paragraph, Run } from './package.ts'
import type { Box, Slide } from './slides.ts'
import type { Part } from './word.ts'

/** The address of a picture, or null if browsers cannot show it. */
export type PictureUrl = (name: string) => string | null

function Formula({ tex, block }: { tex: string; block: boolean }) {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => { void showMath(ref.current!, tex, block) }, [tex, block])
  return <span ref={ref} className="math" data-tex={tex} {...block && { 'data-display': '' }} />
}
function Picture({ name, about, width, url }: { name: string; about: string; width?: number; url: PictureUrl }) {
  const src = url(name)
  if (!src) return <span className="office-lost">{t`A picture that browsers cannot show`}</span>
  return <img src={src} alt={about} width={width} loading="lazy" />
}

function Runs({ runs, url }: { runs: Run[]; url: PictureUrl }) {
  return runs.map((r, i) => {
    if (r.math) return <span key={i} style={r.size ? { fontSize: r.size } : undefined}><Formula tex={r.text} block={r.math === 'block'} /></span>
    if (r.picture) return <Picture key={i} name={r.picture} about={r.text} width={r.width} url={url} />
    let out: ReactNode = r.text
    if (r.code) out = <code>{out}</code>
    if (r.bold) out = <b>{out}</b>
    if (r.italic) out = <i>{out}</i>
    if (r.strike) out = <s>{out}</s>
    if (r.under) out = <u>{out}</u>
    if (r.mark) out = <mark>{out}</mark>
    if (r.up) out = r.up === 'sup' ? <sup>{out}</sup> : <sub>{out}</sub>
    const style: CSSProperties = { ...r.size && { fontSize: r.size }, ...r.color && { color: r.color }, ...r.font && { fontFamily: `"${r.font}", system-ui, sans-serif` } }
    if (r.link) return <a key={i} href={r.link} target="_blank" rel="noreferrer noopener" style={style}>{out}</a>
    return <span key={i} style={style}>{out}</span>
  })
}

function Text({ p, url }: { p: Paragraph; url: PictureUrl }) {
  const style: CSSProperties = { ...p.align && { textAlign: p.align }, ...p.before && { marginTop: `${p.before}em` }, ...p.line && { lineHeight: p.line * 1.2 }, ...p.before !== undefined && p.runs[0]?.size && { fontSize: p.runs[0].size } }
  const text = <Runs runs={p.runs} url={url} />
  if (p.list) return <div className="office-item" style={{ ...style, '--depth': p.list.depth, ...p.runs[0]?.size && { fontSize: p.runs[0].size }, ...p.runs[0]?.color && { '--marker': p.runs[0].color } } as CSSProperties}><span className="office-marker">{p.list.marker}</span><div>{text}</div></div>
  if (p.level) { const H = `h${p.level}` as 'h1'; return <H style={style}>{text}</H> }
  return <p style={style}>{p.runs.length === 1 && !p.runs[0]!.text && !p.runs[0]!.picture ? <span style={{ fontSize: p.runs[0]!.size }}>&#8203;</span> : text}</p>
}
function Row({ cells, head, height, url }: { cells: Cell[]; head: boolean; height?: number; url: PictureUrl }) {
  const C = head ? 'th' : 'td'
  return <tr style={height ? { height } : undefined}>{cells.map((c, i) => <C key={i} colSpan={c.cols > 1 ? c.cols : undefined} rowSpan={c.rows > 1 ? c.rows : undefined} style={c.fill ? { background: c.fill } : undefined}><Blocks blocks={c.blocks} url={url} /></C>)}</tr>
}
export function Blocks({ blocks, url }: { blocks: Block[]; url: PictureUrl }) {
  return blocks.map((b, i) => {
    if (b.kind === 'p') return <Text key={i} p={b} url={url} />
    const all = b.widths?.reduce((x, y) => x + y, 0)
    return (
      <table key={i} style={all ? { width: '100%', tableLayout: 'fixed' } : undefined}>
        {all && <colgroup>{b.widths!.map((w, n) => <col key={n} style={{ width: `${w / all * 100}%` }} />)}</colgroup>}
        {b.head && <thead><Row cells={b.rows[0]!} head height={b.heights?.[0]} url={url} /></thead>}
        <tbody>{b.rows.slice(b.head ? 1 : 0).map((r, n) => <Row key={n} cells={r} head={false} height={b.heights?.[n + (b.head ? 1 : 0)]} url={url} />)}</tbody>
      </table>
    )
  })
}

export const WordPart = memo(function WordPart({ part, number, url }: { part: Part; number: number; url: PictureUrl }) {
  return (
    <section data-part={number}>
      <Blocks blocks={part.blocks} url={url} />
      {part.notes.length > 0 && <div className="office-notes">{part.notes.map(n => <div key={n.mark} className="office-item"><span className="office-marker">{n.mark}</span><div><Blocks blocks={n.blocks} url={url} /></div></div>)}</div>}
    </section>
  )
})

function Shape({ box, url }: { box: Box; url: PictureUrl }) {
  const text = useRef<HTMLDivElement>(null)
  // Other letters than on the computer where it was made may need more room.
  useLayoutEffect(() => {
    const el = text.current
    if (!el) return
    el.style.zoom = ''
    for (let by = 0.95; by > 0.6 && el.scrollHeight > box.h - box.pad[1] - box.pad[3] + 4; by -= 0.05) el.style.zoom = String(by)
  }, [box])
  const { shape } = box
  const inner = box.blocks.length > 0 && (
    <div className="office-inner" style={{ padding: `${box.pad[1]}px ${box.pad[2]}px ${box.pad[3]}px ${box.pad[0]}px`, justifyContent: box.anchor, whiteSpace: box.wide ? 'pre' : 'pre-wrap', alignItems: box.wide ? 'center' : undefined }}>
      <div ref={text}><Blocks blocks={box.blocks} url={url} /></div>
    </div>
  )
  const at: CSSProperties = { left: box.x, top: box.y, width: box.w, height: box.h, ...box.turn && { rotate: `${box.turn}deg` } }
  const line = box.line && `${box.line.width}px solid ${box.line.color}`
  if (typeof shape === 'object' && 'path' in shape) return (
    <>
      <svg className="office-shape" style={{ ...at, width: Math.max(1, box.w), height: Math.max(1, box.h) }} viewBox={`0 0 ${shape.w} ${shape.h}`} preserveAspectRatio="none" aria-hidden>
        {shape.ends && <defs><marker id="office-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="context-stroke" /></marker></defs>}
        <path d={shape.path} fill={shape.ends ? 'none' : box.fill || 'none'} stroke={box.line?.color} strokeWidth={box.line?.width} vectorEffect="non-scaling-stroke" markerStart={shape.ends?.[0] ? 'url(#office-arrow)' : undefined} markerEnd={shape.ends?.[1] ? 'url(#office-arrow)' : undefined} />
      </svg>
      {inner && <div className="office-shape" style={at}>{inner}</div>}
    </>
  )
  const src = box.picture && url(box.picture)
  const [left, top, right, bottom] = box.crop ?? [0, 0, 0, 0]
  return (
    <div className="office-shape" style={{ ...at, borderRadius: shape === 'ellipse' ? '50%' : shape === 'round' ? Math.min(box.w, box.h) / 6 : undefined }}>
      <div className="office-fill" style={{ background: box.fill, border: line, borderRadius: 'inherit', clipPath: typeof shape === 'object' ? `polygon(${shape.cut})` : undefined }}>
        {src && <img src={src} alt="" loading="lazy" style={{ width: `${100 / (1 - left - right)}%`, height: `${100 / (1 - top - bottom)}%`, left: `${-left * 100 / (1 - left - right)}%`, top: `${-top * 100 / (1 - top - bottom)}%` }} />}
        {box.picture && !src && <span className="office-lost">{t`A picture that browsers cannot show`}</span>}
      </div>
      {inner}
    </div>
  )
}

export const SlideView = memo(function SlideView({ slide, number, size, width, url }: { slide: Slide; number: number; size: { width: number; height: number }; width: number; url: PictureUrl }) {
  const by = width / size.width
  const back = slide.backPicture && url(slide.backPicture)
  return (
    <section data-part={number} aria-label={t`Slide ${number}`} className="office-slide-box" style={{ width }}>
      <div className="office-slide md" style={{ height: size.height * by, containIntrinsicSize: `${width}px ${size.height * by}px` }}>
        <div style={{ width: size.width, height: size.height, transform: `scale(${by})`, background: back ? `center / cover url("${back}")` : slide.back || '#fff' }}>
          {slide.boxes.map((b, i) => <Shape key={i} box={b} url={url} />)}
        </div>
      </div>
      <div className="office-under">
        <span className="muted">{slide.hidden ? t`Slide ${number}, hidden` : t`Slide ${number}`}</span>
        {slide.notes.length > 0 && <details><summary>{t`Speaker notes`}</summary><div className="md"><Blocks blocks={slide.notes} url={url} /></div></details>}
      </div>
    </section>
  )
})
