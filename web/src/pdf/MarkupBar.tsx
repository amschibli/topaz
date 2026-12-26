import { Check, CloudOff, CloudUpload, Eraser, Hand, Highlighter, MessageSquarePlus, PenLine, Redo2, SquarePen, Trash2, TriangleAlert, Type, Undo2, X } from 'lucide-react'
import { useRef, useState, useSyncExternalStore } from 'react'
import { t } from '../i18n.ts'
import type { Marking } from './marking.ts'
import { HIGHLIGHTS, INKS, WIDTHS, type Color, type Item, type TextItem } from './markup.ts'
import { css, type Chosen, type Tool, type Tools } from './MarkupLayer.tsx'

const KEY = 'topaz-marks'
/** Letters while no text is being written. */
export const TOOL_KEYS: Record<string, Tool> = { h: 'highlight', p: 'pen', t: 'text', e: 'erase' }
const NAMES = () => new Map([...HIGHLIGHTS.map((c, i) => [c, [t`Yellow`, t`Green`, t`Blue`, t`Pink`, t`Orange`][i]!] as const), ...INKS.map((c, i) => [c, [t`Black`, t`Blue`, t`Red`, t`Green`, t`Orange`][i]!] as const)])

/** The colors and widths used last on this device. */
export function useTools(): [Tools, (change: Partial<Tools>) => void] {
  const [tools, setTools] = useState<Tools>(() => {
    let kept: Record<string, unknown> = {}
    try { kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as typeof kept } catch { /* damaged */ }
    const one = <T,>(list: readonly T[], i: unknown, otherwise: number) => list[Number(i)] ?? list[otherwise]!
    return { tool: null, highlight: one(HIGHLIGHTS, kept.highlight ?? 0, 0), ink: one(INKS, kept.ink ?? 1, 1), width: one(WIDTHS, kept.width ?? 1, 1), size: SIZES.includes(Number(kept.size)) ? Number(kept.size) : 12, finger: kept.finger !== false }
  })
  const change = (c: Partial<Tools>) => setTools(old => {
    const now = { ...old, ...c }
    try { localStorage.setItem(KEY, JSON.stringify({ highlight: HIGHLIGHTS.indexOf(now.highlight), ink: INKS.indexOf(now.ink), width: WIDTHS.indexOf(now.width), size: now.size, finger: now.finger })) } catch { /* storage is blocked */ }
    return now
  })
  return [tools, change]
}
const SIZES = [8, 10, 12, 14, 18, 24, 32]
/** The next larger or smaller size. */
export const sizeAfter = (size: number, by: 1 | -1) => (by > 0 ? SIZES.find(s => s > size) : SIZES.findLast(s => s < size)) ?? size

function Colors({ colors, chosen, onPick }: { colors: Color[]; chosen: Color; onPick: (c: Color) => void }) {
  const names = NAMES()
  return <span className="pdf-colors" role="group" aria-label={t`Color`}>{colors.map(c => <button key={String(c)} className="swatch" aria-label={names.get(c)} title={names.get(c)} aria-pressed={String(c) === String(chosen)} style={{ '--ink': css(c) } as React.CSSProperties} onClick={() => onPick(c)} />)}</span>
}

/** The tools to mark up a file with, and whether everything is saved. */
export function MarkupBar({ marking, tools, onTools }: { marking: Marking; tools: Tools; onTools: (change: Partial<Tools>) => void }) {
  useSyncExternalStore(marking.subscribe, () => marking.version)
  // Only where a finger could draw. A mouse always does.
  const [touch] = useState(() => navigator.maxTouchPoints > 0)
  const { tool } = tools
  if (marking.locked) return <div className="pdf-tools"><p className="muted">{marking.locked}</p></div>
  const button = (id: Tool, name: string, Icon: typeof PenLine, key: string) => <button className="icon" aria-label={name} title={`${name} (${key})`} aria-pressed={tool === id} onClick={() => onTools({ tool: tool === id ? null : id })}><Icon /></button>
  const state = {
    saved: null, waiting: null,
    saving: [CloudUpload, t`Saving…`], offline: [CloudOff, t`On this device. It is sent when there is a connection.`], failed: [TriangleAlert, marking.problem],
  }[marking.save] as [typeof Check, string] | null
  const [Icon, text] = state ?? (marking.dirty ? [CloudUpload, t`Not saved yet`] as const : marking.canUndo ? [Check, t`Saved in the file`] as const : [null, ''] as const)
  return (
    <div className="pdf-tools" role="toolbar" aria-label={t`Mark up`}>
      {button('highlight', t`Highlight`, Highlighter, 'H')}
      {button('pen', t`Pen`, PenLine, 'P')}
      {button('text', t`Text`, Type, 'T')}
      {button('erase', t`Eraser`, Eraser, 'E')}
      {tool === 'highlight' && <Colors colors={HIGHLIGHTS} chosen={tools.highlight} onPick={highlight => onTools({ highlight })} />}
      {(tool === 'pen' || tool === 'text') && <Colors colors={INKS} chosen={tools.ink} onPick={ink => onTools({ ink })} />}
      {tool === 'pen' && <span className="pdf-widths" role="group" aria-label={t`Width`}>{WIDTHS.map((w, i) => { const name = [t`Thin`, t`Medium`, t`Thick`][i]!; return <button key={w} className="icon" aria-label={name} title={name} aria-pressed={w === tools.width} onClick={() => onTools({ width: w })}><i style={{ height: [2, 4, 7][i] }} /></button> })}</span>}
      {tool === 'text' && <Size size={tools.size} onSize={size => onTools({ size })} />}
      {touch && tool && tool !== 'text' && <button className="icon" aria-label={t`Draw with the finger`} title={tools.finger ? t`One finger draws, two fingers scroll` : t`Fingers scroll, only the pen draws`} aria-pressed={tools.finger} onClick={() => onTools({ finger: !tools.finger })}><Hand /></button>}
      <span className="pdf-steps">
        {Icon && <span className={`pdf-saved ${marking.save}`} role="status" title={text}><Icon /><span>{text}</span></span>}
        {marking.save === 'failed' && <button onClick={() => void marking.send()}>{t`Try again`}</button>}
        <button className="icon" aria-label={t`Undo`} title={`${t`Undo`} (Ctrl+Z)`} disabled={!marking.canUndo} onClick={() => marking.undo()}><Undo2 /></button>
        <button className="icon" aria-label={t`Redo`} title={`${t`Redo`} (Ctrl+Y)`} disabled={!marking.canRedo} onClick={() => marking.redo()}><Redo2 /></button>
      </span>
      {marking.signed && <p className="muted">{t`Somebody has signed this file. Other programs will show that it was changed after that.`}</p>}
    </div>
  )
}
function Size({ size, onSize }: { size: number; onSize: (size: number) => void }) {
  return <span className="pdf-widths"><button className="icon" aria-label={t`Smaller text`} title={t`Smaller text`} onClick={() => onSize(sizeAfter(size, -1))}>A−</button><button className="icon" aria-label={t`Larger text`} title={t`Larger text`} onClick={() => onSize(sizeAfter(size, 1))}>A+</button></span>
}

/** What can be done with one mark. */
export function ChosenBar({ mark, writing, locked, onChange, onSize, onEdit, onRemove, onClose }: { mark: Chosen; /** Starts with the comment. */ writing: boolean; locked: boolean; onChange: (change: Partial<Item>) => void; onSize: (size: number) => void; onEdit: () => void; onRemove: () => void; onClose: () => void }) {
  const item = 'kind' in mark ? mark : mark.item
  const [comment, setComment] = useState(mark.comment)
  /** The field is there, and also takes the focus. */
  const [open, setOpen] = useState<false | 'shown' | 'writing'>(writing ? 'writing' : mark.comment ? 'shown' : false)
  const kept = useRef({ comment, before: mark.comment, onChange })
  kept.current = { comment, before: mark.comment, onChange }
  const keep = () => { const { comment, before, onChange } = kept.current; if (comment.trim() !== before) onChange({ comment: comment.trim() }) }
  const kind = item?.kind
  return (
    <div className="pdf-picked pdf-mark" role="toolbar" aria-label={t`Selected mark`} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); keep(); onClose() } }}>
      {!locked && item && <Colors colors={kind === 'highlight' || (item.kind === 'ink' && item.marker) ? HIGHLIGHTS : INKS} chosen={item.color} onPick={color => onChange({ color })} />}
      {!locked && kind === 'text' && <><Size size={(item as TextItem).size} onSize={onSize} /><button onClick={onEdit}><SquarePen />{t`Change the text`}</button></>}
      {!locked && item && kind !== 'text' && !open && <button onClick={() => setOpen('writing')}><MessageSquarePlus />{t`Comment`}</button>}
      {!locked && <button className="icon" aria-label={t`Delete`} title={t`Delete`} onClick={onRemove}><Trash2 /></button>}
      <button className="icon" aria-label={t`Close`} title={t`Close`} onClick={() => { keep(); onClose() }}><X /></button>
      {open && kind !== 'text' && (item && !locked
        ? <textarea autoFocus={open === 'writing'} rows={2} value={comment} aria-label={t`Comment`} placeholder={t`Comment`} onChange={e => setComment(e.target.value)} onBlur={keep} onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); keep(); onClose() } }} />
        : mark.comment && <p>{mark.comment}</p>)}
    </div>
  )
}
