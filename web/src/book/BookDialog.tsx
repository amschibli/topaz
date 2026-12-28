import { ArrowDown, ArrowUp } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { phoneApp } from '../desktop.ts'
import { locale, notesText, t } from '../i18n.ts'
import { folderOf, nameOf } from '../links.ts'
import type { Vault } from '../vault.ts'
import { fillBook, finish } from './book.ts'
import { picturesOf } from './pictures.ts'
import { wordFile } from './word.ts'

/** Which notes go into the document, in what order, and as what kind of file. */
export function BookDialog({ vault, start, tags, onDone, onClose }: { vault: Vault; start: { title: string; paths: string[] }; tags: string[]; onDone: (text: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const several = start.paths.length > 1
  const [title, setTitle] = useState(start.title)
  const [paths, setPaths] = useState(start.paths)
  const [out, setOut] = useState<ReadonlySet<string>>(new Set())
  const [titlePage, setTitlePage] = useState(several)
  const [contents, setContents] = useState(several)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const gone = useRef(false)
  useEffect(() => { gone.current = false; ref.current!.showModal(); return () => { gone.current = true } }, [])
  const chosen = paths.filter(p => !out.has(p) && vault.notes.has(p))
  const swap = (a: number, b: number) => setPaths(p => { const next = [...p]; [next[a], next[b]] = [next[b]!, next[a]!]; return next })
  const include = (list: string[], on: boolean) => setOut(o => { const next = new Set(o); for (const p of list) if (on) next.delete(p); else next.add(p); return next })

  const make = async (kind: 'pdf' | 'word') => {
    setBusy(true)
    setError('')
    const name = title.trim() || start.title
    const root = document.createElement('div')
    // Some browsers never say when printing is over.
    document.querySelector('body > .book')?.remove()
    // Before the browser draws, or its pictures would have no size.
    document.body.append(root)
    let printing = false
    try {
      fillBook(root, vault, { title: name, paths: chosen, titlePage, contents, tags })
      await finish(root, kind === 'word')
      if (gone.current) return
      if (kind === 'word') {
        const { pictures, failed } = await picturesOf(root)
        const url = URL.createObjectURL(new Blob([wordFile(root, name, pictures, locale) as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }))
        const a = document.createElement('a')
        a.href = url
        a.download = `${name.replace(/[\\/:*?"<>|]+/g, '-')}.docx`
        a.click()
        setTimeout(() => URL.revokeObjectURL(url), 60_000)
        onDone(t`The Word file has ${notesText(chosen.length)}.` + (contents ? ' ' + t`For page numbers in the contents, right-click them in Word and choose “Update field”.` : '') + (failed ? ' ' + t`Pictures that could not be loaded: ${failed}.` : ''))
        ref.current!.close()
        return
      }
      printing = true
      // The browser suggests the title of the page as the name of the file.
      const before = document.title
      const over = () => { document.title = before; document.body.classList.remove('printing-book'); root.remove() }
      addEventListener('afterprint', over, { once: true })
      document.title = name
      document.body.classList.add('printing-book')
      ref.current!.close()
      print()
    } catch (e) { setError(e instanceof Error ? e.message : t`Something went wrong`) } finally {
      if (!printing) root.remove()
      setBusy(false)
    }
  }
  return (
    <dialog ref={ref} className="reshape" aria-label={t`Export as one document`} onClose={onClose}>
      <form onSubmit={e => e.preventDefault()}>
        <h2>{several ? t`Export as one document` : t`Save as a Word file or PDF`}</h2>
        <label>{t`Title`}<input value={title} onChange={e => setTitle(e.target.value)} /></label>
        <div className="book-options">
          <label className="check"><input type="checkbox" checked={titlePage} onChange={e => setTitlePage(e.target.checked)} />{t`Title page`}</label>
          <label className="check"><input type="checkbox" checked={contents} onChange={e => setContents(e.target.checked)} />{t`Table of contents`}</label>
          {several && <label className="check"><input type="checkbox" checked={chosen.length === paths.length} ref={el => { if (el) el.indeterminate = chosen.length > 0 && chosen.length < paths.length }} onChange={e => include(paths, e.target.checked)} />{t`All notes`}</label>}
        </div>
        {several && (
          <ol className="book-list">
            {paths.map((p, i) => (
              <li key={p}>
                <label className="check"><input type="checkbox" checked={!out.has(p)} onChange={e => include([p], e.target.checked)} /><span>{nameOf(p)} <small>{folderOf(p)}</small></span></label>
                <button type="button" className="icon" disabled={i === 0} aria-label={t`Move “${nameOf(p)}” up`} title={t`Up`} onClick={() => swap(i, i - 1)}><ArrowUp /></button>
                <button type="button" className="icon" disabled={i === paths.length - 1} aria-label={t`Move “${nameOf(p)}” down`} title={t`Down`} onClick={() => swap(i, i + 1)}><ArrowDown /></button>
              </li>
            ))}
          </ol>
        )}
        <p className="muted">{several ? t`Each note is a chapter on a new page.` + ' ' : ''}{!phoneApp && t`For a PDF, the print window opens. Choose “Save as PDF” there.`}</p>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" onClick={() => ref.current!.close()}>{t`Cancel`}</button>
          <button type="button" className={phoneApp ? 'primary' : ''} disabled={busy || !chosen.length} onClick={() => void make('word')}>{busy ? t`One moment…` : t`Word file`}</button>
          {/* A page inside of an app cannot print. */}
          {!phoneApp && <button type="button" className="primary" disabled={busy || !chosen.length} onClick={() => void make('pdf')}>{t`PDF file`}</button>}
        </div>
      </form>
    </dialog>
  )
}
