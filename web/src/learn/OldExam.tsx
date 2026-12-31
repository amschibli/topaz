import { FileText, Timer } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { forAi } from '../ai/hide.ts'
import { aiStyle } from '../ai/useAi.ts'
import { api, ApiError } from '../api.ts'
import { DraftList, type Draft } from '../cards/DraftCards.tsx'
import { dollarMath, render } from '../cards/markdown.ts'
import type { CardSettings } from '../cards/settings.ts'
import { isPicture, type FileTexts } from '../fileTexts.ts'
import { Html } from '../Html.tsx'
import { locale, t } from '../i18n.ts'
import { isDocument, nameOf, pathProblem } from '../links.ts'
import { problemOf } from '../problem.ts'
import { useSettings } from '../settings/store.ts'
import { useReadState } from '../useFileTexts.ts'
import type { Vault } from '../vault.ts'
import { attachmentFolder } from '../vaultSettings.ts'
import type { PickNote } from './NotesFrom.tsx'
import { again, cardsNote, clock, nameOfTask, paperOf, paperText, scoreOf, setPaper, timeLeft, titleOf, usedMinutes, type Paper, type Task } from './paper.ts'
import { summaryPath } from './summary.ts'

interface Props {
  vault: Vault
  texts: FileTexts
  dbName: string
  cards: CardSettings | null
  /** The setting of the vault, or null while it loads. */
  attachments: string | null
  onPick: PickNote
  onOpen: (path: string) => void
  onAiSettings: () => void
}
interface Problem { text: string; ai?: boolean }
const LARGEST = 200_000_000
/** The server takes a little more. */
const MOST = 120_000
const fileName = (path: string) => path.split('/').at(-1)!
const problemWith = (e: unknown): Problem => ({ text: problemOf(e), ai: e instanceof ApiError && e.status === 409 })
/** Next to each other, so that they do not lie about in the vault. */
const folderFor = (setting: string) => setting.trim().replace(/^\/+|\/+$/g, '') || t`Old exams`

/** An old exam to solve again, against the clock. */
export function OldExam(p: Props) {
  const [paper, setNow] = useState(() => paperOf(p.dbName))
  const [kept, setKept] = useState(true)
  const change = (next: Paper | null) => { setKept(setPaper(p.dbName, next)); setNow(next) }
  const all = { ...p, change }
  return (
    <div className="cards paper">
      {!kept && <p className="error" role="alert">{t`This device has no room left, so your answers are only kept until you close Topaz.`}</p>}
      {!paper ? <Choose {...all} /> : paper.started === null ? <Look {...all} paper={paper} /> : paper.ended === null ? <Solve {...all} paper={paper} /> : <Result {...all} paper={paper} />}
    </div>
  )
}
type Step = Props & { change: (p: Paper | null) => void }

function Trouble({ problem, onAiSettings }: { problem: Problem | null; onAiSettings: () => void }) {
  return problem && <p className="error" role="alert">{problem.text}{problem.ai && <> <button type="button" className="link" onClick={onAiSettings}>{t`Set up AI`}</button></>}</p>
}

function Choose({ vault, texts, attachments, change, onPick, onAiSettings }: Step) {
  const { readAi, newNoteFolder } = useSettings()
  const { reading, done, total } = useReadState(texts)
  const [files, setFiles] = useState<string[]>([])
  const [busy, setBusy] = useState<'files' | 'tasks' | null>(null)
  const [problem, setProblem] = useState<Problem | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const stop = useRef<AbortController | null>(null)
  useEffect(() => () => stop.current?.abort(), [])
  const add = (more: string[]) => setFiles(f => [...new Set([...f, ...more])])

  async function upload(list: File[]) {
    setProblem(null)
    for (const f of list) {
      const name = f.name.replace(/[\\/:*?"<>|#^[\]]+/g, ' ').replace(/\s+/g, ' ').trim()
      try {
        if (!isPicture(name) && !isDocument(name)) throw new Error(t`Choose a PDF, Word or PowerPoint file, or a picture.`)
        if (f.size > LARGEST) throw new Error(t`“${name}” is larger than 200 MB.`)
        add([await vault.addFile([attachmentFolder(attachments!, folderFor(newNoteFolder)), name].filter(Boolean).join('/'), f)])
      } catch (e) { setProblem({ text: t`“${name}” was not added: ${problemOf(e)}` }) }
    }
  }
  /** Scans and photos need an AI that can see. */
  async function textOf(path: string): Promise<string> {
    const note = vault.notes.get(path)
    if (note) return forAi(note.text)
    const unread = () => { const pages = texts.of(path); return !pages || pages.includes(null) }
    const blind = () => !readAi && (isPicture(path) || !!texts.of(path)?.includes(null))
    if (unread() && !blind()) await texts.read(path).catch(e => { if (!blind()) throw e })
    if (unread() && blind()) throw new ApiError(409, t`“${fileName(path)}” is a scan or a photo. Choose an AI that can read pictures first.`)
    return forAi(texts.docs().find(d => d.path === path)?.text ?? '')
  }
  async function read() {
    const mine = stop.current = new AbortController()
    setProblem(null)
    try {
      setBusy('files')
      const read: { name: string; text: string }[] = []
      for (const path of files) {
        const text = await textOf(path)
        if (mine.signal.aborted) return
        if (!text.trim()) throw new Error(t`There is no text in “${fileName(path)}” that could be read.`)
        read.push({ name: fileName(path), text })
      }
      if (JSON.stringify(read).length > MOST) throw new Error(t`That is too much text for one exam. Choose fewer files`)
      setBusy('tasks')
      const { title, minutes, tasks } = await api.paper(read, aiStyle(), mine.signal)
      if (mine.signal.aborted) return
      if (!tasks.length) throw new Error(t`The AI found no tasks in this text. Is it an exam?`)
      change({ title, minutes, files, tasks: tasks.map(x => ({ ...x, points: x.points ?? 1 })), answers: tasks.map(() => ''), started: null, ended: null, checks: null })
    } catch (e) {
      if (!mine.signal.aborted && (e as Error).name !== 'AbortError') setProblem(problemWith(e))
    } finally { if (!mine.signal.aborted) setBusy(null) }
  }
  const cancel = () => { stop.current?.abort(); if (busy === 'files') texts.stop(); setBusy(null) }
  const pick = () => onPick(t`Add a note or document`, [...vault.notes.keys(), ...vault.files.keys()].filter(f => (vault.notes.has(f) || isDocument(f) || isPicture(f)) && !files.includes(f)), f => add([f]))

  return (
    <form className="done exam-start" onSubmit={e => { e.preventDefault(); void read() }}>
      <h2>{t`Practise an old exam`}</h2>
      <p>{t`Choose an old exam as a PDF, Word file or photo. The AI finds the tasks, you solve them against the clock, and then you see what is still missing.`}</p>
      <p>{t`If you have a sheet with the solutions, add it too. Topaz only shows it at the end.`}</p>
      {files.length > 0 && <ul className="paper-files">{files.map(f => <li key={f}><FileText /><span>{fileName(f)}</span><button type="button" className="link" disabled={!!busy} aria-label={t`Remove ${fileName(f)}`} onClick={() => setFiles(l => l.filter(x => x !== f))}>{t`Remove`}</button></li>)}</ul>}
      <input ref={input} type="file" hidden multiple accept=".pdf,.docx,.pptx,image/*" aria-label={t`Upload files…`} onChange={e => { const list = [...e.target.files ?? []]; e.target.value = ''; void upload(list) }} />
      <div className="deck-actions">
        <button type="button" disabled={!!busy || attachments === null} onClick={() => input.current!.click()}>{t`Upload files…`}</button>
        <button type="button" disabled={!!busy} onClick={pick}>{t`From my notes and files…`}</button>
      </div>
      <p className="muted">{t`The text goes to your AI service. Only use exams that you are allowed to have.`}</p>
      {busy && <p role="status">{busy === 'tasks' ? t`The AI is looking for the tasks. That can take a minute…` : reading && total > 1 ? t`Reading… ${done} of ${total}` : t`Reading…`}</p>}
      <Trouble problem={problem} onAiSettings={onAiSettings} />
      <div className="deck-actions">
        <button className="primary" disabled={!files.length || !!busy}>{t`Find the tasks`}</button>
        <button type="button" onClick={() => { if (busy) cancel(); else location.hash = '#learn' }}>{t`Cancel`}</button>
      </div>
    </form>
  )
}

/** Before the clock runs: is it all there? */
function Look({ paper, change }: Step & { paper: Paper }) {
  const task = (i: number, c: Partial<Task>) => change({ ...paper, tasks: paper.tasks.map((x, n) => (n === i ? { ...x, ...c } : x)) })
  const remove = (i: number) => change({ ...paper, tasks: paper.tasks.filter((_, n) => n !== i), answers: paper.answers.slice(1) })
  const solutions = paper.tasks.filter(x => x.solution).length
  const total = paper.tasks.reduce((n, x) => n + x.points, 0)
  return (
    <form className="done exam-start" onSubmit={e => { e.preventDefault(); change({ ...paper, started: Date.now() }) }}>
      <h2>{t`Before you begin`}</h2>
      <label>{t`Name`}<input value={paper.title} maxLength={100} autoComplete="off" onChange={e => change({ ...paper, title: e.target.value })} /></label>
      <label>{t`Minutes, empty for no limit`}<input type="number" min={1} max={600} value={paper.minutes ?? ''} onChange={e => change({ ...paper, minutes: e.target.value ? Math.min(600, Math.max(1, Math.round(Number(e.target.value)))) : null })} /></label>
      <p>{paper.tasks.length === 1 ? t`1 task` : t`${paper.tasks.length} tasks`}, {t`${Math.round(total * 100) / 100} points`}. {solutions ? t`Solutions for ${solutions} of them are in the files.` : t`There are no solutions in the files, so the AI can only estimate how good your answers are.`}</p>
      <details><summary>{t`Look at the tasks and correct them`}</summary>
        <p className="muted">{t`If the exam does not say how many points a task has, it counts 1.`}</p>
        <ol className="paper-tasks">{paper.tasks.map((x, i) => (
          <li key={`${i} ${paper.tasks.length}`}>
            <div className="paper-head"><strong>{nameOfTask(x, i)}</strong>
              <label>{t`Points`}<Points value={x.points} least={0.25} most={1000} label={t`Points for task ${x.number || i + 1}`} onChange={points => task(i, { points })} /></label>
              {paper.tasks.length > 1 && <button type="button" className="link" aria-label={t`Remove ${nameOfTask(x, i)}`} onClick={() => remove(i)}>{t`Remove`}</button>}
            </div>
            <textarea rows={4} value={x.text} aria-label={nameOfTask(x, i)} onChange={e => task(i, { text: e.target.value })} />
          </li>
        ))}</ol>
      </details>
      <div className="deck-actions">
        <button className="primary" disabled={paper.tasks.some(x => !x.text.trim())}>{t`Start`}</button>
        <button type="button" onClick={() => { if (confirm(t`Discard this exam? The files stay.`)) change(null) }}>{t`Discard`}</button>
      </div>
    </form>
  )
}

/** Keeps what is typed until it is a number that fits. */
function Points({ value, least, most, label, onChange }: { value: number | null; least: number; most: number; label: string; onChange: (n: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null)
  return <input type="number" step="any" inputMode="decimal" min={least} max={most} value={typed ?? value ?? ''} aria-label={label} onBlur={() => setTyped(null)}
    onChange={e => { setTyped(e.target.value); const n = Number(e.target.value); if (e.target.value !== '' && n >= least && n <= most) onChange(n) }} />
}

function useNow(on: boolean): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!on) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [on])
  return now
}

function Solve({ paper, change, onOpen }: Step & { paper: Paper }) {
  const now = useNow(paper.minutes !== null)
  const left = timeLeft(paper, now)
  const over = left !== null && left <= 0
  const empty = paper.answers.filter(a => !a.trim()).length
  const handIn = () => {
    if (!over && empty && !confirm(empty === 1 ? t`1 task has no answer yet. Hand in anyway?` : t`${empty} tasks have no answer yet. Hand in anyway?`)) return
    change({ ...paper, ended: Date.now() })
  }
  return (
    <div className="paper-page">
      <div className="paper-bar">
        <strong>{titleOf(paper)}</strong>
        <span className="muted">{t`${paper.tasks.length - empty} of ${paper.tasks.length} answered`}</span>
        {left !== null && <span role="timer" className={left < 300_000 ? 'paper-clock short' : 'paper-clock'}><Timer aria-hidden="true" />{clock(left)}</span>}
        <button className="primary" onClick={handIn}>{t`Hand in`}</button>
      </div>
      <p role="status" className={over ? 'paper-over' : 'muted'}>{over ? t`The time is over. Hand in what you have, or take some more time.` : left !== null && left < 300_000 ? t`Less than 5 minutes left.` : ''}</p>
      {over && <div className="deck-actions"><button onClick={() => change({ ...paper, minutes: Math.ceil((Date.now() - paper.started!) / 60_000) + 10 })}>{t`10 more minutes`}</button></div>}
      <ol className="paper-tasks">{paper.tasks.map((x, i) => (
        <li key={i}>
          <div className="paper-head"><strong>{nameOfTask(x, i)}</strong><span className="muted">{x.points === 1 ? t`1 point` : t`${x.points} points`}</span></div>
          <Html className="md" html={render(dollarMath(x.text))} />
          <textarea rows={5} value={paper.answers[i]} readOnly={over} aria-label={t`Answer to task ${x.number || i + 1}`} placeholder={t`Your answer`} onChange={e => change({ ...paper, answers: paper.answers.map((a, n) => (n === i ? e.target.value : a)) })} />
        </li>
      ))}</ol>
      <div className="deck-actions">
        <button className="primary" onClick={handIn}>{t`Hand in`}</button>
        {paper.files.map(f => <button key={f} onClick={() => onOpen(f)}>{t`Open “${fileName(f)}”`}</button>)}
        <button onClick={() => { if (confirm(t`Discard this exam and your answers? The files stay.`)) change(null) }}>{t`Discard`}</button>
      </div>
    </div>
  )
}

function Result({ paper, vault, cards, change, onOpen, onAiSettings }: Step & { paper: Paper }) {
  const { newNoteFolder } = useSettings()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [drafts, setDrafts] = useState<Draft[]>(() => draftsOf(paper))
  const taken = (p: string) => [...vault.notes.keys()].some(k => k.toLowerCase() === p.toLowerCase())
  const [path, setPath] = useState(() => summaryPath(titleOf(paper), [folderFor(newNoteFolder) + '/x'], taken).replace(/\.md$/, ''))
  const stop = useRef<AbortController | null>(null)
  const { checks } = paper

  async function check() {
    stop.current?.abort()
    const mine = stop.current = new AbortController()
    setBusy(true)
    setProblem(null)
    try {
      const r = await api.checkPaper(paper.tasks.map((x, i) => ({ text: x.text, points: x.points, solution: x.solution, answer: paper.answers[i]! })), aiStyle(), mine.signal)
      if (mine.signal.aborted) return
      const next = { ...paper, checks: r.checks }
      change(next)
      setDrafts(draftsOf(next))
    } catch (e) { if (!mine.signal.aborted) setProblem(problemWith(e)) } finally { if (!mine.signal.aborted) setBusy(false) }
  }
  // Right after handing in, and when the app was closed before the AI had answered.
  useEffect(() => { if (!checks) void check(); return () => stop.current?.abort() }, [])

  if (!checks) {
    return (
      <div className="done exam-start">
        <h2>{t`Handed in`}</h2>
        {busy && <p role="status">{t`The AI is looking at your answers. That can take a minute…`}</p>}
        <Trouble problem={problem} onAiSettings={onAiSettings} />
        <p className="muted">{t`Your answers are kept on this device.`}</p>
        <div className="deck-actions">
          <button className="primary" disabled={busy} onClick={() => void check()}>{t`Check my answers`}</button>
          <button onClick={() => { if (confirm(t`Discard this exam and your answers? The files stay.`)) change(null) }}>{t`Discard`}</button>
        </div>
      </div>
    )
  }
  const score = scoreOf(paper)
  const used = usedMinutes(paper)
  const time = paper.minutes === null ? t`${used} min` : t`${used} of ${paper.minutes} min`
  const estimate = paper.tasks.some(x => !x.solution)
  const chosen = drafts.filter(d => d.use)
  const grade = (i: number, points: number) => change({ ...paper, checks: checks.map((c, n) => (n === i ? { good: '', missing: '', cards: [], ...c, points } : c)) })

  function save() {
    const base = path.trim().replace(/^\/+|\/+$/g, '').replace(/\.md$/i, '')
    const at = base + '.md'
    const cardsAt = `${base} ${t`Flashcards`}.md`
    try {
      for (const p of chosen.length ? [at, cardsAt] : [at]) {
        const wrong = pathProblem(p) ?? (taken(p) ? t`There is a note with this name already` : null)
        if (wrong) throw new Error(wrong)
      }
      const date = new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(paper.ended!)
      const link = (f: string) => { const name = vault.notes.has(f) ? f.replace(/\.md$/i, '') : f; return `[[${name}|${vault.notes.has(f) ? nameOf(f) : fileName(f)}]]` }
      const text = paperText(paper, { about: t`${date}: ${score.points} of ${score.most} points in ${time}, assessed by the AI`, files: paper.files.filter(f => vault.notes.has(f) || vault.files.has(f)).map(link) })
      // Made before anything is written, because a card can be wrong.
      const extra = chosen.length ? cardsNote(cardsAt, titleOf(paper), `[[${base}|${nameOf(at)}]]`, chosen, cards!) : null
      vault.create(at, text)
      if (extra) vault.create(cardsAt, extra)
    } catch (e) { return setProblem({ text: problemOf(e) }) }
    change(null)
    onOpen(at)
  }
  return (
    <form className="paper-page" onSubmit={e => { e.preventDefault(); save() }}>
      <h2>{titleOf(paper)}</h2>
      <p className="paper-score" role="status"><strong>{t`${score.points} of ${score.most} points`}</strong>{score.most > 0 && ` · ${Math.round(score.points / score.most * 100)} %`} · {time}</p>
      {score.open > 0 && <p>{score.open === 1 ? t`The AI left out 1 task. It does not count until you enter points for it.` : t`The AI left out ${score.open} tasks. They do not count until you enter points for them.`}</p>}
      <p className="muted">{estimate ? t`This is an estimate by the AI, and it can be wrong. For some tasks there was no solution to compare with. Correct the points if you see it differently.` : t`The AI compared your answers with the solutions, and it can be wrong. Correct the points if you see it differently.`}</p>
      <ol className="paper-tasks">{paper.tasks.map((x, i) => {
        const c = checks[i]
        return (
          <li key={i} className={!c ? '' : c.points >= x.points ? 'full' : c.points > 0 ? 'part' : 'none'}>
            <div className="paper-head"><strong>{nameOfTask(x, i)}</strong><label><Points value={c?.points ?? null} least={0} most={x.points} label={t`Points for task ${x.number || i + 1}`} onChange={n => grade(i, n)} />{x.points === 1 ? t`of 1 point` : t`of ${x.points} points`}</label></div>
            <Html className="md" html={render(dollarMath(x.text))} />
            <p className="paper-answer">{paper.answers[i]!.trim() || <em className="muted">{t`No answer`}</em>}</p>
            {!c && <p className="muted">{t`Not checked`}</p>}
            {c?.good && <Html className="md" html={render(dollarMath(`**${t`Right`}:** ${c.good}`))} />}
            {c?.missing && <Html className="md" html={render(dollarMath(`**${t`Missing`}:** ${c.missing}`))} />}
            {x.solution && <details><summary>{t`Solution`}</summary><Html className="md" html={render(dollarMath(x.solution))} /></details>}
          </li>
        )
      })}</ol>
      {drafts.length > 0 && cards && <section><h3>{t`Flashcards for your gaps`}</h3><DraftList drafts={drafts} onChange={(i, c) => setDrafts(d => d.map((x, n) => (n === i ? { ...x, ...c } : x)))} /></section>}
      <label className="paper-path">{t`Save as`}<input value={path} required autoComplete="off" onChange={e => setPath(e.target.value)} /></label>
      <Trouble problem={problem} onAiSettings={onAiSettings} />
      <div className="deck-actions">
        <button className="primary">{chosen.length ? (chosen.length === 1 ? t`Save as a note, with 1 card` : t`Save as a note, with ${chosen.length} cards`) : t`Save as a note`}</button>
        <button type="button" onClick={() => { if (confirm(t`Solve this exam again? This result is discarded unless you have saved it.`)) change(again(paper)) }}>{t`Solve again`}</button>
        <button type="button" onClick={() => { if (confirm(t`Discard this exam and your answers? The files stay.`)) change(null) }}>{t`Discard`}</button>
      </div>
    </form>
  )
}
const draftsOf = (p: Paper): Draft[] => (p.checks ?? []).flatMap(c => c?.cards.map(x => ({ ...x, use: true })) ?? [])
