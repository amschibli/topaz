/** What the views of PDF, Word and PowerPoint files have in common. */
import { GalleryVerticalEnd, Highlighter, Link, MessageSquareQuote, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import { t } from '../i18n.ts'
import { nameOf } from '../links.ts'
import { readPages, type Mark, type Place } from './place.ts'

/** Two fingers, or the wheel with Ctrl. */
export function useZoom(scroller: RefObject<HTMLElement | null>, zoomTo: (change: (z: number) => number) => void) {
  useEffect(() => {
    const el = scroller.current!
    // Two fingers on a touchpad arrive as a wheel with Ctrl.
    const wheel = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomTo(z => z * Math.exp(-e.deltaY / 300)) } }
    let apart = 0
    const distance = (e: TouchEvent) => Math.hypot(e.touches[0]!.clientX - e.touches[1]!.clientX, e.touches[0]!.clientY - e.touches[1]!.clientY)
    const touch = (e: TouchEvent) => {
      if (e.touches.length !== 2) { apart = 0; return }
      e.preventDefault()
      const d = distance(e)
      if (apart && Math.abs(d / apart - 1) < 0.02) return
      if (apart) zoomTo(z => z * (d / apart))
      apart = d
    }
    const end = () => { apart = 0 }
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('touchmove', touch, { passive: false })
    el.addEventListener('touchend', end)
    return () => { el.removeEventListener('wheel', wheel); el.removeEventListener('touchmove', touch); el.removeEventListener('touchend', end) }
  }, [zoomTo])
}

export function PageField({ page, pages, onGo }: { page: number; pages: number; onGo: (page: number) => void }) {
  const [value, setValue] = useState(String(page))
  const go = (e?: FormEvent) => { e?.preventDefault(); const n = Math.round(Number(value)); if (n >= 1 && n <= pages) { if (n !== page) onGo(n) } else setValue(String(page)) }
  return <form className="pdf-page-field" onSubmit={go}><input inputMode="numeric" value={value} aria-label={t`Page`} style={{ width: `${String(pages).length + 2}ch` }} onFocus={e => e.target.select()} onChange={e => setValue(e.target.value)} onBlur={() => go()} /><span className="muted">{t`of ${pages}`}</span></form>
}

/** The places of this file that notes lead to. */
export function MarksMenu({ marks, name, onShow }: { marks: Mark[]; name: (page: number) => string; onShow: (place: Place) => void }) {
  if (!marks.length) return null
  return (
    <details className="menu" onClick={e => { if ((e.target as HTMLElement).closest('.menu-items')) e.currentTarget.open = false }} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false }}>
      <summary aria-label={t`Places used in notes`} title={t`Places used in notes`}><Highlighter /><span>{marks.length}</span></summary>
      <div className="menu-items">
        {marks.slice(0, 100).map(m => <button key={`${m.note} ${m.from}`} onClick={() => onShow(m.place)}>{name(m.place.page)} <small className="muted">{nameOf(m.note)}</small></button>)}
      </div>
    </details>
  )
}

/** `onCreate` answers with what is wrong, or null. */
export function CardsMenu({ page, pages, chosen, slides, onCreate }: { page: number; pages: number; chosen: Place[]; slides?: boolean; onCreate: (places: Place[]) => Promise<string | null> }) {
  const menu = useRef<HTMLDetailsElement>(null)
  const [wanted, setWanted] = useState('')
  const [problem, setProblem] = useState('')
  const create = async (places: Place[]) => {
    const wrong = await onCreate(places)
    setProblem(wrong ?? '')
    if (!wrong && menu.current) menu.current.open = false
  }
  const fromPages = () => {
    const list = readPages(wanted || String(page), pages)
    if (!list) return setProblem(t`Write pages like 3-7, up to ${pages}`)
    if (list.length > 60) return setProblem(t`Choose 60 pages at most. A chapter at a time also gives better cards.`)
    void create(list.map(page => ({ page, selection: null })))
  }
  return (
    <details className="menu" ref={menu} onToggle={e => { if (!e.currentTarget.open) setProblem('') }} onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false }}>
      <summary aria-label={t`Create flashcards with AI`} title={t`Create flashcards with AI`}><GalleryVerticalEnd /></summary>
      <div className="menu-items pdf-cards">
        <form onSubmit={e => { e.preventDefault(); fromPages() }}>
          <label>{slides ? t`Flashcards from slide` : t`Flashcards from page`}<input value={wanted} placeholder={String(page)} autoComplete="off" onChange={e => { setWanted(e.target.value); setProblem('') }} /></label>
          <button className="primary">{t`Create`}</button>
        </form>
        {problem ? <p className="error" role="alert">{problem}</p> : <p className="muted">{slides ? t`One slide or several, like 3-7` : t`One page or several, like 3-7`}</p>}
        {chosen.length > 0 && <button onClick={() => void create(chosen)}>{chosen.length === 1 ? t`From the highlighted place` : t`From the ${chosen.length} highlighted places`}</button>}
      </div>
    </details>
  )
}

/** What can be done with the selected text. */
export function PickedBar({ more, into, onQuote, onCopy, onCards, onAsk }: { more?: ReactNode; into: string; onQuote: () => void; onCopy: () => void; onCards: () => void; onAsk: () => void }) {
  return (
    // The selection would be gone if a button took the focus.
    <div className="pdf-picked" role="toolbar" aria-label={t`Selected text`} onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()}>
      <button className="primary" onClick={onQuote} title={t`Goes to the end of “${into}”`}><MessageSquareQuote />{t`Quote in “${into}”`}</button>
      {more}
      <button onClick={onCopy}><Link />{t`Copy link`}</button>
      <button onClick={onCards} title={t`Create flashcards with AI`}><GalleryVerticalEnd />{t`Flashcards`}</button>
      <button onClick={onAsk}><Sparkles />{t`Ask AI`}</button>
    </div>
  )
}
