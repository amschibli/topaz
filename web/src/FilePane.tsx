import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { showBase } from './bases/showBase.ts'
import { CanvasView } from './canvas/CanvasView.tsx'
import { t } from './i18n.ts'
import { isCanvas, nameOf } from './links.ts'
import { PaneHead } from './Pane.tsx'
import type { Vault } from './vault.ts'

const MAX = 5_000_000

function BaseView({ path, text }: { path: string; text: string }) {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = document.createElement('div')
    box.current!.replaceChildren(el)
    showBase(el, text, path, 'file')
  }, [path, text])
  return <div className="base-page" ref={box} tabIndex={0} role="region" aria-label={nameOf(path)} />
}

interface Props { vault: Vault; path: string; active: boolean; half: boolean; onActivate: () => void; onClose: () => void }
/** A table (.base) or canvas (.canvas) of Obsidian, to look at. */
export function FilePane({ vault, path, active, half, onActivate, onClose }: Props) {
  const url = vault.fileUrl(path)
  const [text, setText] = useState<string | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const stop = new AbortController()
    setError('')
    void (async () => {
      const res = await fetch(url, { signal: stop.signal }).catch(() => null)
      if (stop.signal.aborted) return
      if (!res?.ok) throw new Error(t`This file could not be loaded.`)
      const got = await res.text()
      if (got.length > MAX) throw new Error(t`This file is too large to show.`)
      if (!stop.signal.aborted) setText(got)
    })().catch((e: Error) => { if (!stop.signal.aborted) setError(e.message) })
    return () => stop.abort()
  }, [url])
  return (
    <section className={`pane page-file ${active ? 'active' : ''}`} aria-label={nameOf(path)} onFocusCapture={active ? undefined : onActivate} onPointerDownCapture={active ? undefined : onActivate}>
      {half && <PaneHead name={nameOf(path)} onClose={onClose} />}
      {error ? <p className="empty error" role="alert">{error}</p>
        : text === null ? <p className="empty muted" role="status">{t`Loading…`}</p>
        : isCanvas(path) ? <CanvasView vault={vault} path={path} text={text} /> : <BaseView path={path} text={text} />}
    </section>
  )
}
