import { Copy, FilePlus2, ScanText, Sparkles, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { dollarMath, render } from './cards/markdown.ts'
import { toClipboard } from './clipboard.ts'
import { isPicture, usesOf, type FileTexts } from './fileTexts.ts'
import { Html } from './Html.tsx'
import { t } from './i18n.ts'
import { nameOf } from './links.ts'
import { useSettings } from './settings/store.ts'
import { useAction } from './settings/useAction.ts'
import { useReadState, useTextsVersion } from './useFileTexts.ts'
import type { Vault } from './vault.ts'

interface Props {
  vault: Vault
  texts: FileTexts
  path: string
  /** Of a PDF, counted from 1. */
  page?: number
  /** The note that is open, and gets the text if the picture is in no note. */
  openPath: string | null
  onOpen: (path: string, at: { from: number; to: number }) => void
  onInsert: (note: string, file: string, text: string) => void
  onQuote: (text: string, page: number) => void
  onAsk: (text: string, page?: number) => void
  onAiSettings: () => void
  onClose: () => void
}

/** What is written in a picture or on a scanned page, to read, copy and use. */
export function PictureText({ vault, texts, path, page, openPath, onOpen, onInsert, onQuote, onAsk, onAiSettings, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const s = useSettings()
  const { reading, done, total } = useReadState(texts)
  useTextsVersion(texts)
  const action = useAction()
  const [copied, setCopied] = useState(false)
  useEffect(() => { ref.current?.showModal() }, [])
  const pages = texts.of(path)
  const text = pages?.[(page ?? 1) - 1] ?? null
  const [uses] = useState(() => (page ? [] : usesOf(vault.notes.values(), path, (target, source) => vault.findFile(target, source))))
  const open = pages?.filter(p => p === null).length ?? 0
  const read = (one: boolean) => {
    if (!one && open > 20 && !confirm(t`${open} pages go to the AI, one after another. This takes a while, and may cost money. Go on?`)) return
    void action.run(async () => { await texts.read(path, one ? page : undefined).catch(e => { if ((e as Error).name !== 'AbortError') throw e }) })
  }
  // Into the note that shows it. It does not have to be the open one.
  const note = uses.some(u => u.path === openPath) ? openPath : uses[0]?.path ?? (openPath && vault.notes.has(openPath) ? openPath : null)
  const close = () => ref.current?.close()
  return (
    <dialog ref={ref} className="wide picture-text" aria-label={t`Text of ${nameOf(path)}`} onClose={onClose}>
      <header><h2>{nameOf(path)}{page ? `, ${t`Page ${page}`}` : ''}</h2><button className="icon" aria-label={t`Close`} onClick={close}><X /></button></header>
      {!page && isPicture(path) && <div className="md picture-text-picture"><img src={vault.fileUrl(path)} alt={nameOf(path)} /></div>}
      {uses.length > 0 && <p className="picture-text-uses">{t`In the note`} {uses.slice(0, 5).map(u => <button key={u.path} className="link" onClick={() => { close(); onOpen(u.path, { from: u.from, to: u.to }) }}>{nameOf(u.path)}</button>)}</p>}
      {text ? <Html className="md picture-text-text" html={render(dollarMath(text))} />
        : <p className="muted">{text === '' ? t`There is no text here that could be read.` : pages && !pages.length ? t`This file is damaged or has a password, so it cannot be read.` : t`Nobody has read this yet.`}</p>}
      {!s.readAi ? text === null && <p>{t`Choose an AI that can read pictures first.`} <button className="link" onClick={() => { close(); onAiSettings() }}>{t`Open the settings`}</button></p>
        : reading && action.busy ? <p className="muted" role="status">{total > 1 ? t`Reading… ${done} of ${total}` : t`Reading…`} <button className="link" onClick={() => texts.stop()}>{t`Stop`}</button></p> : null}
      {action.message && <p className="error" role="alert">{action.message.text}</p>}
      <div className="setting-actions">
        {text && <button onClick={() => { void toClipboard(text).then(() => setCopied(true), e => action.fail(e)) }}><Copy />{copied ? t`Copied` : t`Copy`}</button>}
        {text && (page ? <button onClick={() => { close(); onQuote(text, page) }}><FilePlus2 />{t`Quote in the note`}</button>
          : note && <button onClick={() => { close(); onInsert(note, path, text) }}><FilePlus2 />{t`Add to “${nameOf(note)}”`}</button>)}
        {text && <button onClick={() => { close(); onAsk(text, page) }}><Sparkles />{t`Ask AI`}</button>}
        {s.readAi && <button className={text ? '' : 'primary'} disabled={action.busy} onClick={() => read(true)}><ScanText />{text === null ? t`Read text` : t`Read again`}</button>}
        {s.readAi && page && open > 1 && <button disabled={action.busy} onClick={() => read(false)}>{t`Read all ${open} scanned pages`}</button>}
      </div>
    </dialog>
  )
}
