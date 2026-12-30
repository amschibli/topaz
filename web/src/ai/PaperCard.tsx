import { useState } from 'react'
import type { FileKind } from '../book/save.ts'
import type { Links } from '../cards/markdown.ts'
import { dollarMath, render } from '../cards/markdown.ts'
import { phoneApp } from '../desktop.ts'
import { linksFor } from '../embeds.ts'
import { Html } from '../Html.tsx'
import { t } from '../i18n.ts'
import { fileName, nameOf } from '../links.ts'
import { problemOf } from '../problem.ts'
import type { Vault } from '../vault.ts'
import { sourceOf, type Paper } from './document.ts'

/** A document in the chat, with the buttons that make a file of it. */
export function PaperCard({ paper, vault, tags, links, saved, onSave, onOpen }: { paper: Paper; vault: Vault; tags: string[]; links: Links; saved?: string; onSave: () => void; onOpen: (path: string) => void }) {
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<{ text: string; error?: boolean } | null>(null)
  const make = async (kind: FileKind) => {
    setBusy(true)
    setSaid(null)
    try {
      const { saveBook } = await import('../book/save.ts')
      const from = sourceOf(vault, paper)
      const paths = from.paths.filter(p => from.vault.notes.has(p))
      if (!paths.length) throw new Error(t`These notes no longer exist.`)
      const several = paths.length > 1
      const done = await saveBook(from.vault, { title: paper.title, paths, titlePage: several, contents: several, tags }, kind)
      if (kind === 'word') setSaid({ text: t`The Word file is saved.` + (done?.failed ? ' ' + t`Pictures that could not be loaded: ${done.failed}.` : '') })
    } catch (e) { setSaid({ text: problemOf(e), error: true }) } finally { setBusy(false) }
  }
  return (
    <section className="change paper" aria-label={t`Document “${paper.title}”`}>
      <p><strong>{t`Document`}: </strong>{paper.title}</p>
      {paper.paths ? <ul>{paper.paths.map(p => <li key={p}><button onClick={() => onOpen(p)}>{nameOf(p)}</button></li>)}</ul>
        : <details><summary>{t`Preview`}</summary><Html className="md" html={render(dollarMath(paper.content!), { ...links, ...linksFor(vault, `${fileName(paper.title)}.md`) })} /></details>}
      {said && <p className={said.error ? 'error' : 'muted'} role={said.error ? 'alert' : 'status'}>{said.text}</p>}
      {saved && <p className="step">{t`Saved in`} <button onClick={() => onOpen(saved)}>{nameOf(saved)}</button></p>}
      <div className="actions">
        {paper.content && !saved && <button onClick={onSave}>{t`Save in a note`}</button>}
        <button className={phoneApp ? 'primary' : ''} disabled={busy} onClick={() => void make('word')}>{busy ? t`One moment…` : t`Word file`}</button>
        {/* A page inside of an app cannot print. */}
        {!phoneApp && <button className="primary" disabled={busy} title={t`For a PDF, the print window opens. Choose “Save as PDF” there.`} onClick={() => void make('pdf')}>{t`PDF file`}</button>}
      </div>
    </section>
  )
}
