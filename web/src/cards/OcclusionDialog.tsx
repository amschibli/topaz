import { Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { embeddedFiles } from '../../../shared/links.ts'
import { t } from '../i18n.ts'
import { mediaKind, nameOf } from '../links.ts'
import type { Vault } from '../vault.ts'
import { boxesOf, type Box } from './occlusion.ts'
import { putBoxes } from './occlusionEdit.ts'
import { locate, parseNote, type Question } from './parse.ts'
import type { CardConfig } from './useCardSettings.ts'
import { problemOf } from '../problem.ts'

interface Props { vault: Vault; path: string; /** The picture to begin with. */ first?: string; config: CardConfig; onClose: () => void; onSaved: (n: number) => void }
type Shape = Box & { id: number }
/** Smaller ones, in percent, were not meant to be a box. */
const LEAST = 1.5
const between = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
const inPicture = <T extends Box>(b: T): T => { const w = between(b.w, LEAST, 100); const h = between(b.h, LEAST, 100); return { ...b, w, h, x: between(b.x, 0, 100 - w), y: between(b.y, 0, 100 - h) } }

/** Draws boxes on a picture of a note. Each becomes a card that asks what is below it. */
export function OcclusionDialog({ vault, path, first, config, onClose, onSaved }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const ids = useRef(0)
  const s = config.settings
  const blocked = config.problem ?? (s ? '' : t`The flashcard settings of your vault are not loaded yet. Try again in a moment.`)
  // As the note was when the dialog opened. Saving looks for the question again.
  const [{ pictures, made }] = useState(() => {
    const text = vault.notes.get(path)?.text ?? ''
    const pictures = [...embeddedFiles(text, path, vault.files.keys())].filter(([target]) => mediaKind(target) === 'image').map(([target, file]) => ({ target, file }))
    const made = new Map<string, Question>()
    if (s && !blocked) for (const q of parseNote(path, text, s)) { const b = boxesOf(q); if (b && !made.has(b.target)) made.set(b.target, q) }
    return { pictures, made }
  })
  const start = (target: string): Shape[] => { const q = made.get(target); return q ? boxesOf(q)!.boxes.map(b => ({ ...b, id: ++ids.current })) : [] }
  const [target, setTarget] = useState((pictures.find(p => p.target === first) ?? pictures[0])?.target ?? '')
  const [boxes, setBoxes] = useState<Shape[]>(() => start(target))
  const [chosen, setChosen] = useState(0)
  const [error, setError] = useState('')
  const drag = useRef<{ id: number; kind: 'new' | 'move' | 'size'; x: number; y: number; from: Shape } | null>(null)
  const before = useMemo(() => start(target).length, [target])

  useEffect(() => { ref.current!.showModal() }, [])
  const change = (id: number, c: Partial<Box>) => setBoxes(all => all.map(b => (b.id === id ? inPicture({ ...b, ...c }) : b)))
  const remove = (id: number) => setBoxes(all => all.filter(b => b.id !== id))
  const focus = (id: number) => { setChosen(id); setTimeout(() => list.current?.querySelector<HTMLInputElement>(`[data-box="${id}"]`)?.focus({ preventScroll: true })) }
  const at = (e: PointerEvent) => { const r = stage.current!.getBoundingClientRect(); return { x: between(((e.clientX - r.left) / r.width) * 100, 0, 100), y: between(((e.clientY - r.top) / r.height) * 100, 0, 100) } }

  const down = (e: PointerEvent) => {
    if (e.button !== 0 || drag.current) return
    const p = at(e)
    const on = (e.target as Element).closest<HTMLElement>('[data-id]')
    const old = on && boxes.find(b => b.id === Number(on.dataset.id))
    stage.current!.setPointerCapture?.(e.pointerId)
    if (old) {
      drag.current = { id: old.id, kind: (e.target as Element).closest('.corner') ? 'size' : 'move', ...p, from: old }
      setChosen(old.id)
    } else {
      e.preventDefault()
      const box: Shape = { id: ++ids.current, label: '', ...p, w: 0, h: 0 }
      drag.current = { id: box.id, kind: 'new', ...p, from: box }
      setBoxes(all => [...all, box])
      setChosen(box.id)
    }
  }
  const moved = (e: PointerEvent) => {
    const d = drag.current
    if (!d) return
    const p = at(e)
    const { from } = d
    if (d.kind === 'move') change(d.id, { x: from.x + p.x - d.x, y: from.y + p.y - d.y })
    else if (d.kind === 'size') change(d.id, { w: between(from.w + p.x - d.x, LEAST, 100 - from.x), h: between(from.h + p.y - d.y, LEAST, 100 - from.y) })
    else setBoxes(all => all.map(b => (b.id === d.id ? { ...b, x: Math.min(p.x, d.x), y: Math.min(p.y, d.y), w: Math.abs(p.x - d.x), h: Math.abs(p.y - d.y) } : b)))
  }
  const up = (e: PointerEvent) => {
    const d = drag.current
    drag.current = null
    if (d?.kind !== 'new') return
    const p = at(e)
    if (Math.abs(p.x - d.x) < LEAST || Math.abs(p.y - d.y) < LEAST) remove(d.id)
    else focus(d.id)
  }
  const cancel = () => { const d = drag.current; drag.current = null; if (d) setBoxes(all => (d.kind === 'new' ? all.filter(b => b.id !== d.id) : all.map(b => (b.id === d.id ? d.from : b)))) }
  const keys = (b: Shape) => (e: KeyboardEvent) => {
    const [dx, dy] = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key] ?? [0, 0]
    if (e.key === 'Delete' || e.key === 'Backspace') remove(b.id)
    else if (!dx && !dy) return
    else if (e.shiftKey) change(b.id, { w: between(b.w + dx, LEAST, 100 - b.x), h: between(b.h + dy, LEAST, 100 - b.y) })
    else change(b.id, { x: b.x + dx, y: b.y + dy })
    e.preventDefault()
  }
  const add = () => { const box = { id: ++ids.current, label: '', x: 40, y: 45, w: 20, h: 10 }; setBoxes(all => [...all, box]); focus(box.id) }

  function save() {
    if (!s) return
    if (boxes.some(b => !b.label.trim())) { focus(boxes.find(b => !b.label.trim())!.id); return setError(t`Every box needs an answer.`) }
    try {
      const old = made.get(target) ?? null
      const text = vault.notes.get(path)?.text ?? ''
      const now = old && locate(text, old, s)
      if (old && !now) throw new Error(t`This card was changed in the meantime. Close this window and open it again.`)
      vault.update(path, () => putBoxes(path, text, now, target, boxes, s))
      onSaved(boxes.length)
      onClose()
    } catch (e) { setError(problemOf(e)) }
  }
  const file = pictures.find(p => p.target === target)?.file
  return (
    <dialog ref={ref} className="wide occlusion-dialog" onClose={onClose} aria-labelledby="occlusion-title">
      <form onSubmit={e => { e.preventDefault(); save() }}>
        <h2 id="occlusion-title">{t`Hide parts of a picture`}</h2>
        {blocked ? <p className="error" role="alert">{blocked}</p> : !file ? <p>{t`There is no picture from your vault in this note. Insert one first.`}</p> : (
          <>
            {pictures.length > 1 && <label>{t`Picture`}<select value={target} onChange={e => { setTarget(e.target.value); setBoxes(start(e.target.value)); setError('') }}>{pictures.map(p => <option key={p.target} value={p.target}>{nameOf(p.target)}</option>)}</select></label>}
            <p className="muted">{t`Draw a box over each part you want to be asked about, and write what is there. Every box becomes a flashcard.`}</p>
            <div className="occlusion-stage" ref={stage} onPointerDown={down} onPointerMove={moved} onPointerUp={up} onPointerCancel={cancel}>
              <img src={vault.fileUrl(file)} alt={nameOf(target)} draggable={false} />
              {boxes.map((b, i) => (
                <div key={b.id} data-id={b.id} className={`box ${chosen === b.id ? 'chosen' : ''}`} role="button" tabIndex={0} aria-label={t`Box ${i + 1}: move with the arrow keys, change the size with Shift`}
                  style={{ left: `${b.x}%`, top: `${b.y}%`, width: `${b.w}%`, height: `${b.h}%` }} onKeyDown={keys(b)} onFocus={() => setChosen(b.id)}>{i + 1}<span className="corner" /></div>
              ))}
            </div>
            <ul className="occlusion-list" ref={list}>
              {boxes.map((b, i) => (
                <li key={b.id} className={chosen === b.id ? 'chosen' : ''}><span>{i + 1}</span>
                  <input data-box={b.id} value={b.label} aria-label={t`Answer ${i + 1}`} placeholder={t`What is hidden here?`} onFocus={() => setChosen(b.id)} onChange={e => change(b.id, { label: e.target.value })} onKeyDown={e => { if (e.key === 'Enter' && !e.ctrlKey) e.preventDefault() }} />
                  <button type="button" className="icon" aria-label={t`Delete box ${i + 1}`} onClick={() => remove(b.id)}><Trash2 /></button></li>
              ))}
            </ul>
            <button type="button" onClick={add}>{t`Add a box`}</button>
            {before > 0 && <p className="muted">{t`Boxes that stay keep their review dates. Those you delete here lose them.`}</p>}
          </>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" onClick={onClose}>{t`Cancel`}</button>
          {!blocked && file && <button className="primary" disabled={!boxes.length}>{t`Save`}</button>}
        </div>
      </form>
    </dialog>
  )
}
