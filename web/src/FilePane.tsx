import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { showBase } from './bases/showBase.ts'
import { t } from './i18n.ts'
import { isCanvas, nameOf } from './links.ts'
import { PaneHead } from './Pane.tsx'
import type { Vault } from './vault.ts'
import { problemOf } from './problem.ts'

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
/** A table (.base) of Obsidian, to look at. Drawings (.canvas) are only listed, so that they can be moved, deleted and downloaded. */
export function FilePane(props: Props) {
  const { path, vault, active, half, onActivate, onClose } = props
  if (!isCanvas(path)) return <TablePane {...props} />
  return (
    <section className={`pane page-file ${active ? 'active' : ''}`} aria-label={nameOf(path)} onFocusCapture={active ? undefined : onActivate} onPointerDownCapture={active ? undefined : onActivate}>
      {half && <PaneHead name={nameOf(path)} onClose={onClose} />}
      <div className="empty no-view">
        <p>{t`Topaz does not show canvas files. The file stays in your folder as it is, and other programs can open it.`}</p>
        <a className="button" href={vault.fileUrl(path)} download={path.split('/').at(-1)}>{t`Save this file on the device`}</a>
      </div>
    </section>
  )
}

function TablePane({ vault, path, active, half, onActivate, onClose }: Props) {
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
    })().catch((e: Error) => { if (!stop.signal.aborted) setError(problemOf(e)) })
    return () => stop.abort()
  }, [url])
  return (
    <section className={`pane page-file ${active ? 'active' : ''}`} aria-label={nameOf(path)} onFocusCapture={active ? undefined : onActivate} onPointerDownCapture={active ? undefined : onActivate}>
      {half && <PaneHead name={nameOf(path)} onClose={onClose} />}
      {error ? <p className="empty error" role="alert">{error}</p>
        : text === null ? <p className="empty muted" role="status">{t`Loading…`}</p>
        : <BaseView path={path} text={text} />}
    </section>
  )
}
