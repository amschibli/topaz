import { X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { aiStyle } from '../ai/useAi.ts'
import { api, ApiError } from '../api.ts'
import type { CardSettings } from '../cards/settings.ts'
import type { FileTexts } from '../fileTexts.ts'
import { locale, t } from '../i18n.ts'
import { nameOf, pathProblem } from '../links.ts'
import type { Vault } from '../vault.ts'
import { ChooseNotes, ChosenNotes, sizeOf, useNotesFrom, useSources, type PickNote, type Start } from './NotesFrom.tsx'
import { goalsIn, MOST_GOALS, objectivesText, ORDER, resultsOf, TITLES, type Result } from './objectives.ts'
import { MOST, summaryPath, type Source } from './summary.ts'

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

/** Shows which learning goals for an exam are not in the notes yet. The AI compares, and each answer leads to the place in the notes. */
export function Objectives({ vault, texts, cards, day, templates, start, onPick, onOpen, onAiSettings, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const from = useNotesFrom(vault, texts, cards, day, templates, start)
  const [topic, setTopic] = useState(start.topic)
  const [text, setText] = useState('')
  const goals = useMemo(() => goalsIn(text), [text])
  const title = topic.trim() ? t`Learning goals ${topic.trim()}` : t`Learning goals`
  const [path, setPath] = useState('')
  const sources = useSources(from, path || from.used[0] || '')
  const size = sizeOf(sources)
  const [results, setResults] = useState<Result[] | null>(null)
  const [notes, setNotes] = useState(0)
  const [tasks, setTasks] = useState(false)
  const [source, setSource] = useState<{ goal: string; source: Source } | null>(null)
  const [error, setError] = useState('')
  const [noAi, setNoAi] = useState(false)
  const [busy, setBusy] = useState<AbortController | null>(null)
  useEffect(() => { ref.current!.showModal() }, [])
  useEffect(() => () => busy?.abort(), [busy])

  async function check() {
    const stop = new AbortController()
    setBusy(stop)
    setError('')
    try {
      const { goals: checks } = await api.objectives(goals, sources.map(s => s.text), aiStyle(), stop.signal)
      setResults(resultsOf(goals, checks, sources))
      setNotes(from.used.length)
      setPath(summaryPath(title, from.used, p => [...vault.notes.keys()].some(k => k.toLowerCase() === p.toLowerCase())).replace(/\.md$/, ''))
    } catch (e) {
      if (stop.signal.aborted) return
      setNoAi(e instanceof ApiError && e.status === 409)
      setError(e instanceof Error ? e.message : t`Something went wrong`)
    } finally { setBusy(null) }
  }
  function save() {
    const at = path.trim().replace(/^\/+|\/+$/g, '').replace(/\.md$/i, '') + '.md'
    const problem = pathProblem(at) ?? ([...vault.notes.keys()].some(k => k.toLowerCase() === at.toLowerCase()) ? t`There is a note with this name already` : null)
    if (problem) return setError(problem)
    const about = t`Compared by the AI with ${notes} of my notes, ${new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(new Date(`${day}T12:00`))}`
    try { vault.create(at, objectivesText(title, results!, { about, tasks })) } catch (e) { return setError(e instanceof Error ? e.message : t`Something went wrong`) }
    onClose()
    onOpen(at)
  }
  const leave = () => { if (!results || confirm(t`Discard this result?`)) onClose() }
  const take = () => onPick(t`Learning goals from a note or document`, [...vault.notes.keys(), ...from.docs.map(d => d.path)], p => setText(vault.notes.get(p)?.text ?? from.docs.find(d => d.path === p)?.text ?? ''))
  const count = (state: Result['state']) => results!.filter(r => r.state === state).length
  const gaps = results ? count('missing') + count('partly') : 0

  return (
    <dialog ref={ref} className="summary objectives" aria-label={t`Learning goals`} onCancel={e => { if (e.target !== ref.current) return; e.preventDefault(); leave() }} onClose={e => { if (e.target === ref.current) onClose() }}>
      <form onSubmit={e => { e.preventDefault(); if (results) save(); else void check() }}>
        <h2>{t`Learning goals`}</h2>
        {!results ? (
          <>
            <p className="muted">{t`Paste what you have to know for an exam. The AI compares it with your notes and shows what is still missing in them.`}</p>
            <label>{t`Learning goals, one on each line`}<textarea rows={7} value={text} autoFocus placeholder={`- ${t`I can explain osmosis.`}\n- ${t`I know the phases of mitosis.`}`} onChange={e => setText(e.target.value)} /></label>
            <div className="summary-size">
              <button type="button" onClick={take}>{t`From a note or document…`}</button>
              {goals.length > 0 && <small className={goals.length > MOST_GOALS ? 'error' : 'muted'} role="status">{goals.length > MOST_GOALS ? t`Those are too many learning goals at once. Check them in parts` : goals.length === 1 ? t`1 learning goal` : t`${goals.length} learning goals`}</small>}
            </div>
            {goals.length > 0 && <details className="goal-list"><summary>{t`How Topaz reads them`}</summary><ol>{goals.map((g, i) => <li key={i}>{g}</li>)}</ol></details>}
            <div className="summary-from">
              <label>{t`Topic`}<input value={topic} maxLength={100} autoComplete="off" onChange={e => setTopic(e.target.value)} placeholder={t`Such as “Cells” or “Networks”`} /></label>
              <ChooseNotes from={from} />
            </div>
            <ChosenNotes from={from} sources={sources} onPick={onPick} />
            {busy && <p className="muted" role="status">{t`The AI is comparing. That can take a minute…`}</p>}
          </>
        ) : (
          <>
            <p className="goal-count" role="status">{ORDER.filter(s => count(s)).map(s => <span key={s} className={s}>{TITLES[s]}: <strong>{count(s)}</strong></span>)}</p>
            <div className="goal-results">{ORDER.filter(s => count(s)).map(state => (
              <section key={state}><h3>{TITLES[state]}</h3>
                <ul>{results.filter(r => r.state === state).map(r => (
                  <li key={r.goal} className={state}>
                    <strong>{r.goal}</strong>
                    {r.missing && <span>{r.missing}</span>}
                    {r.sources.length > 0 && <span className="goal-sources">{r.sources.map((s, i) => <button key={i} type="button" className="link" aria-expanded={source?.goal === r.goal && source.source === s} onClick={() => setSource(o => (o?.goal === r.goal && o.source === s ? null : { goal: r.goal, source: s }))}>{vault.notes.has(s.path) ? nameOf(s.path) : s.path.split('/').at(-1)}</button>)}</span>}
                    {source?.goal === r.goal && <Passage key={source.source.path + source.source.text.length} source={source.source} onClose={() => setSource(null)} />}
                  </li>
                ))}</ul>
              </section>
            ))}</div>
            <label>{t`Save as`}<input value={path} required autoComplete="off" onChange={e => setPath(e.target.value)} /></label>
            {gaps > 0 && <label className="check"><input type="checkbox" checked={tasks} onChange={e => setTasks(e.target.checked)} />{gaps === 1 ? t`Write the gap as a task` : t`Write the ${gaps} gaps as tasks`}</label>}
            <small className="muted">{t`An AI can be wrong. Click a source to see what your note says.`}</small>
          </>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          {results && <button type="button" className="first" onClick={() => { setResults(null); setSource(null) }}>{t`Back`}</button>}
          <button type="button" onClick={leave}>{t`Cancel`}</button>
          {noAi ? <button type="button" className="primary" onClick={onAiSettings}>{t`Set up AI`}</button>
            : results ? <button className="primary">{t`Save as a note`}</button>
            : <button className="primary" disabled={!goals.length || goals.length > MOST_GOALS || !sources.length || size > MOST || !!busy}>{t`Compare`}</button>}
        </div>
      </form>
    </dialog>
  )
}

function Passage({ source, onClose }: { source: Source; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  // The list scrolls, and the last ones would open below its edge.
  useEffect(() => { ref.current!.scrollIntoView({ block: 'nearest' }) }, [])
  const at = source.text.indexOf('\n')
  return (
    <div ref={ref} className="summary-source" role="region" aria-label={t`Source`}>
      <button type="button" className="icon" aria-label={t`Close the source`} onClick={onClose}><X /></button>
      <div><strong>{at < 0 ? source.text : source.text.slice(0, at)}</strong>{at > 0 && <p>{source.text.slice(at + 1)}</p>}</div>
    </div>
  )
}
