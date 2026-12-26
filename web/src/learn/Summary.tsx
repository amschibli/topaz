import { X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { aiStyle } from '../ai/useAi.ts'
import { api, ApiError } from '../api.ts'
import { render } from '../cards/markdown.ts'
import type { CardSettings } from '../cards/settings.ts'
import { linksFor } from '../embeds.ts'
import type { FileTexts } from '../fileTexts.ts'
import { Html } from '../Html.tsx'
import { locale, t } from '../i18n.ts'
import { pathProblem } from '../links.ts'
import type { Vault } from '../vault.ts'
import { ChooseNotes, ChosenNotes, sizeOf, useNotesFrom, useSources, type PickNote, type Start } from './NotesFrom.tsx'
import { MOST, summaryPath, summaryText, without, type Part, type Source } from './summary.ts'

interface Props {
  vault: Vault
  texts: FileTexts
  cards: CardSettings | null
  day: string
  templates: string
  start: Start
  onPick: PickNote
  onOpen: (path: string) => void
  onAiSettings: () => void
  onClose: () => void
}
/** Lets the AI write one page for an exam. Nothing is saved before the user has read it. */
export function Summary({ vault, texts, cards, day, templates, start, onPick, onOpen, onAiSettings, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const from = useNotesFrom(vault, texts, cards, day, templates, start)
  const { used } = from
  const [topic, setTopic] = useState(start.topic)
  const [made, setMade] = useState<{ parts: Part[]; sources: Source[]; notes: number } | null>(null)
  const [all, setAll] = useState(false)
  const [edited, setEdited] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [path, setPath] = useState('')
  const [error, setError] = useState('')
  const [noAi, setNoAi] = useState(false)
  const [busy, setBusy] = useState<AbortController | null>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  useEffect(() => () => busy?.abort(), [busy])

  const to = path || used[0] || ''
  const sources = useSources(from, to)
  const size = sizeOf(sources)
  const title = topic.trim() ? t`Summary ${topic.trim()}` : t`Summary`

  async function write() {
    const stop = new AbortController()
    setBusy(stop)
    setError('')
    try {
      const { parts } = await api.examSummary(topic.trim(), sources.map(s => s.text), aiStyle(), stop.signal)
      if (!parts.length) return setError(t`The AI found nothing for a summary in these notes.`)
      setPath(summaryPath(title, used, p => [...vault.notes.keys()].some(k => k.toLowerCase() === p.toLowerCase())).replace(/\.md$/, ''))
      setMade({ parts, sources, notes: used.length })
      setEdited(null)
    } catch (e) {
      if (stop.signal.aborted) return
      setNoAi(e instanceof ApiError && e.status === 409)
      setError(e instanceof Error ? e.message : t`Something went wrong`)
    } finally { setBusy(null) }
  }
  const text = made && (edited ?? summaryText(title, made.parts, made.sources, { all, about: t`Written by the AI from ${made.notes} of my notes, ${new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(new Date(`${day}T12:00`))}` }))
  const unsure = made ? without(made.parts) : 0
  const links = useMemo(() => linksFor(vault, path + '.md'), [vault, path])
  /** The passages behind each link of the page, to compare them with what the AI made of them. */
  const behind = useMemo(() => {
    const m = new Map<string, Source[]>()
    const cited = new Set(made?.parts.flatMap(p => p.points.flatMap(x => x.sources)))
    made?.sources.forEach((s, i) => {
      const href = cited.has(i + 1) && /href="([^"]*)"/.exec(render(s.link, links))?.[1]
      if (href) m.set(href.replaceAll('&amp;', '&'), [...m.get(href.replaceAll('&amp;', '&')) ?? [], s])
    })
    return m
  }, [made, links])
  const [source, setSource] = useState<Source[] | null>(null)
  const showSource = (e: MouseEvent) => {
    const a = (e.target as Element).closest('a')
    const found = a && behind.get(a.getAttribute('href') ?? '')
    if (!a || a.getAttribute('href')?.startsWith('http')) return
    // The note would open behind this window.
    e.preventDefault()
    e.stopPropagation()
    if (found) setSource(found)
  }
  function save() {
    const at = path.trim().replace(/^\/+|\/+$/g, '').replace(/\.md$/i, '') + '.md'
    const problem = pathProblem(at) ?? ([...vault.notes.keys()].some(k => k.toLowerCase() === at.toLowerCase()) ? t`There is a note with this name already` : null)
    if (problem) return setError(problem)
    try { vault.create(at, text!) } catch (e) { return setError(e instanceof Error ? e.message : t`Something went wrong`) }
    onClose()
    onOpen(at)
  }
  const leave = () => { if (!made || confirm(t`Discard this summary?`)) onClose() }

  return (
    <dialog ref={ref} className="summary" aria-label={t`Exam summary`} onCancel={e => { if (e.target !== ref.current) return; e.preventDefault(); leave() }} onClose={e => { if (e.target === ref.current) onClose() }}>
      <form onSubmit={e => { e.preventDefault(); if (made) save(); else void write() }}>
        <h2>{t`Exam summary`}</h2>
        {!made ? (
          <>
            <p className="muted">{t`The AI writes one page from the notes you choose. Each point links to where it comes from, and nothing is saved before you have read it.`}</p>
            <div className="summary-from">
              <label>{t`Topic`}<input value={topic} maxLength={100} autoComplete="off" autoFocus={!start.topic} onChange={e => setTopic(e.target.value)} placeholder={t`Such as “Cells” or “Networks”`} /></label>
              <ChooseNotes from={from} />
            </div>
            <ChosenNotes from={from} sources={sources} onPick={onPick} />
            {busy && <p className="muted" role="status">{t`The AI is writing. That can take a minute…`}</p>}
          </>
        ) : (
          <>
            {editing
              ? <textarea className="summary-text" value={text!} aria-label={t`Text`} onChange={e => setEdited(e.target.value)} />
              : <div onClickCapture={showSource}><Html className="md summary-text" html={render(text!, links)} /></div>}
            {source && !editing && (
              <section className="summary-source" aria-label={t`Source`}>
                <button type="button" className="icon" aria-label={t`Close the source`} onClick={() => setSource(null)}><X /></button>
                {source.map((s, i) => { const at = s.text.indexOf('\n'); return <div key={i}><strong>{at < 0 ? s.text : s.text.slice(0, at)}</strong>{at > 0 && <p>{s.text.slice(at + 1)}</p>}</div> })}
              </section>
            )}
            <div className="summary-size">
              <button type="button" onClick={() => setEditing(!editing)}>{editing ? t`Preview` : t`Change the text`}</button>
              {unsure > 0 && edited === null && <label><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} />{unsure === 1 ? t`Also show the point without a source` : t`Also show the ${unsure} points without a source`}</label>}
            </div>
            <label>{t`Save as`}<input value={path} required autoComplete="off" onChange={e => setPath(e.target.value)} /></label>
            <small className="muted">{t`An AI can be wrong. Click a source to see what your note says.`}</small>
          </>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          {made && <button type="button" className="first" onClick={() => { setMade(null); setEditing(false); setSource(null) }}>{t`Back`}</button>}
          <button type="button" onClick={leave}>{t`Cancel`}</button>
          {noAi ? <button type="button" className="primary" onClick={onAiSettings}>{t`Set up AI`}</button>
            : made ? <button className="primary">{t`Save`}</button>
            : <button className="primary" disabled={!sources.length || size > MOST || !!busy}>{t`Write summary`}</button>}
        </div>
      </form>
    </dialog>
  )
}
