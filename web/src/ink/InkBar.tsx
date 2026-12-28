import { Eraser, Hand, Highlighter, PenLine, Redo2, Undo2 } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { HIGHLIGHTS, INKS } from '../pdf/markup.ts'
import { t } from '../i18n.ts'
import type { InkStore } from './store.ts'
import { inkTools, type InkTools } from './tools.ts'

const css = (c: readonly number[]) => `rgb(${c.join(' ')})`
/** The pens for writing on the page of a note. It is there as long as somebody writes. */
export function InkBar({ store, onDone }: { store: InkStore; onDone: () => void }) {
  const tools = useSyncExternalStore(inkTools.subscribe, inkTools.get)
  useSyncExternalStore(store.subscribe, () => store.version)
  const [touch] = useState(() => navigator.maxTouchPoints > 0)
  const marker = tools.tool === 'marker'
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      const k = e.key.toLowerCase()
      if (k === 'escape' && !e.defaultPrevented) return onDone()
      // If something was typed last, the keys are about the text.
      if (!(e.ctrlKey || e.metaKey) || e.altKey || store.typed) return
      if (k === 'z' && !e.shiftKey && store.canUndo) store.undo()
      else if ((k === 'y' || (k === 'z' && e.shiftKey)) && store.canRedo) store.redo()
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [store, onDone])
  const button = (tool: InkTools['tool'], name: string, Icon: typeof PenLine) => <button type="button" className="icon" aria-label={name} title={name} aria-pressed={tools.tool === tool} onClick={() => inkTools.set({ tool })}><Icon /></button>
  const names = marker ? [t`Yellow`, t`Green`, t`Blue`, t`Pink`, t`Orange`] : [t`Black`, t`Blue`, t`Red`, t`Green`, t`Orange`]
  return (
    <div className="pdf-tools ink-bar" role="toolbar" aria-label={t`Write on the page`} onPointerDown={e => { if (e.pointerType !== 'touch') e.preventDefault() }}>
      {button('pen', t`Pen`, PenLine)}
      {button('marker', t`Highlight`, Highlighter)}
      {button('erase', t`Eraser`, Eraser)}
      {tools.tool !== 'erase' && <span className="pdf-colors" role="group" aria-label={t`Color`}>{(marker ? HIGHLIGHTS : INKS).map((c, i) => <button type="button" key={i} className={`swatch ${!marker && !i ? 'as-text' : ''}`} aria-label={names[i]} title={names[i]} aria-pressed={i === (marker ? tools.light : tools.ink)} style={{ '--ink': css(c) } as React.CSSProperties} onClick={() => inkTools.set(marker ? { light: i } : { ink: i })} />)}</span>}
      {tools.tool === 'pen' && <span className="pdf-widths" role="group" aria-label={t`Width`}>{[2, 3.5, 6].map((w, i) => { const name = [t`Thin`, t`Medium`, t`Thick`][i]!; return <button type="button" key={w} className="icon" aria-label={name} title={name} aria-pressed={i === tools.width} onClick={() => inkTools.set({ width: i })}><i style={{ height: w }} /></button> })}</span>}
      {touch && <button type="button" className="icon" aria-label={t`Draw with the finger`} title={tools.finger ? t`One finger draws, two fingers scroll` : t`Fingers scroll, only the pen draws`} aria-pressed={tools.finger} onClick={() => inkTools.set({ finger: !tools.finger })}><Hand /></button>}
      <span className="pdf-widths">
        <button type="button" className="icon" aria-label={t`Undo`} title={t`Undo`} disabled={!store.canUndo} onClick={() => store.undo()}><Undo2 /></button>
        <button type="button" className="icon" aria-label={t`Redo`} title={t`Redo`} disabled={!store.canRedo} onClick={() => store.redo()}><Redo2 /></button>
      </span>
      <span className="pdf-steps"><button type="button" className="primary" onClick={onDone}>{t`Finish writing`}</button></span>
    </div>
  )
}
