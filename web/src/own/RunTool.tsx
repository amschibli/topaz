import { Zap } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api } from '../api.ts'
import { render } from '../cards/markdown.ts'
import { toClipboard } from '../clipboard.ts'
import { onForget } from '../forget.ts'
import { propertyValues } from '../Fill.tsx'
import { Html } from '../Html.tsx'
import { t, translateMessage } from '../i18n.ts'
import { nameOf } from '../links.ts'
import { hostOf } from './mcp.ts'
import { asBlock, questionsOf, taskIn, valuesFor, type OwnTool, type Spot, type ToolAnswer } from './ownTools.ts'
import { problemOf } from '../problem.ts'

/** Where a tool was started. `spot` is missing if the answer cannot go into that note. */
export interface Source { path: string | null; text: string; selection: string; spot: Spot | null }

/** What was typed the last time for each tool. Only in memory, because it may be a password. */
const typed = new Map<number, Record<string, string>>()
onForget(() => typed.clear())

/** Starts one of the user's tools and shows what it answers. Without `start`, the user chooses one first. */
export function RunTool({ tools, start, source, onPlace, onTask, onNote, onSettings, onClose }: {
  tools: OwnTool[]; start: OwnTool | null; source: Source
  onPlace: (how: 'replace' | 'below', text: string) => void
  onTask: (text: string, done: () => void) => void
  onNote: (text: string, done: () => void) => void
  onSettings: () => void; onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [tool, setTool] = useState<OwnTool | null>(null)
  const [values, setValues] = useState<Record<string, string>>({})
  const [answer, setAnswer] = useState<ToolAnswer | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const running = useRef<AbortController | null>(null)
  const questions = tool ? questionsOf(tool.form) : []
  /** What it needs and does not have. */
  const lacks = (x: OwnTool) => (x.gets === 'selection' && !source.selection.trim() ? t`Select some text first. This tool works with it.` : x.gets === 'note' && source.path === null ? t`Open a note first. This tool works with it.` : '')

  async function run(x: OwnTool, input: Record<string, string>) {
    const stop = running.current = new AbortController()
    typed.set(x.id, Object.fromEntries(Object.entries(input).map(([k, v]) => [k.toLowerCase(), v])))
    setBusy(true)
    setError('')
    setAnswer(null)
    setCopied(false)
    try {
      setAnswer(await api.runOwnTool({
        id: x.id, input, ...(x.gets !== 'nothing' && source.selection.trim() && { selection: source.selection }),
        ...(x.gets === 'note' && source.path !== null && { note: { name: source.path.replace(/\.md$/i, ''), text: source.text } }),
      }, stop.signal))
    } catch (e) { if (!stop.signal.aborted) setError(problemOf(e)) }
    if (running.current === stop) { running.current = null; setBusy(false) }
  }
  const choose = (x: OwnTool) => {
    const q = questionsOf(x.form)
    const input = valuesFor(q, propertyValues(source.text), typed.get(x.id) ?? {})
    setTool(x)
    setValues(input)
    // Nothing to fill in or to confirm: that was the click already.
    if (!q.length && !x.confirm && !lacks(x)) void run(x, input)
  }
  const begun = useRef(false)
  useEffect(() => {
    ref.current?.showModal()
    if (start && !begun.current) { begun.current = true; choose(start) }
  }, [])
  const close = () => ref.current?.close()
  const problem = tool && lacks(tool)
  const sends = tool && [
    questions.length > 0 && t`what you fill in`, tool.gets !== 'nothing' && source.selection.trim() && t`the selected text`, tool.gets === 'note' && source.path !== null && t`the note “${nameOf(source.path)}”`,
  ].filter(Boolean).join(', ')
  const text = answer?.ok ? answer.text : ''
  const small = matchMedia('(pointer: coarse)').matches
  return (
    <dialog ref={ref} className="wide run-tool" aria-label={tool?.name ?? t`Own tools`} onClose={() => { running.current?.abort(); onClose() }}>
      {!tool ? (
        <>
          <h2>{t`Own tools`}</h2>
          <ul className="tool-list">{tools.map(x => <li key={x.id}><button onClick={() => choose(x)}><Zap /><span>{x.name}</span><small className="muted">{hostOf(x.url)}</small></button></li>)}</ul>
          {!tools.length && <p className="muted">{t`A script or service of yours can become a command here. You add it in the settings.`}</p>}
          <div className="actions"><button onClick={onSettings}>{t`Settings`}</button><button onClick={close}>{t`Close`}</button></div>
        </>
      ) : (
        <form onSubmit={e => { e.preventDefault(); void run(tool, values) }}>
          <h2>{tool.name}</h2>
          {questions.map((q, i) => (
            <label key={q.name}>{q.name}
              {q.kind === 'choice' ? <select value={values[q.name]} disabled={busy} onChange={e => setValues(v => ({ ...v, [q.name]: e.target.value }))}>{q.options.map(o => <option key={o}>{o}</option>)}</select>
                : q.kind === 'text' ? <textarea rows={4} value={values[q.name]} disabled={busy} autoFocus={!i && !small} onChange={e => setValues(v => ({ ...v, [q.name]: e.target.value }))} />
                : <input value={values[q.name]} disabled={busy} autoFocus={!i && !small} autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={e => setValues(v => ({ ...v, [q.name]: e.target.value }))} />}
            </label>
          ))}
          <p className="muted">{sends ? t`Goes to ${hostOf(tool.url)}: ${sends}.` : t`Runs on ${hostOf(tool.url)}. Nothing from your notes goes there.`}</p>
          {problem && <p className="error" role="alert">{problem}</p>}
          {busy && <p className="muted" role="status">{t`Running…`}</p>}
          {error && <p className="error" role="alert">{error}</p>}
          {answer && !answer.ok && <p className="error" role="alert">{translateMessage(answer.title)}</p>}
          {answer && (
            <section className="tool-answer" aria-label={t`Answer`}>
              {answer.ok && answer.title && <h3>{answer.title}</h3>}
              {!answer.text ? answer.ok && <p className="muted" role="status">{t`Done. The tool sent no text.`}</p>
                : answer.ok && answer.markdown ? <Html className="md" html={render(answer.text)} /> : <pre tabIndex={0}>{answer.text}</pre>}
            </section>
          )}
          {text && (
            <div className="actions tool-uses">
              {source.spot?.text && tool.gets !== 'nothing' && <button type="button" className="primary" onClick={() => { close(); onPlace('replace', text) }}>{t`Replace the selected text`}</button>}
              {source.spot && <button type="button" onClick={() => { close(); onPlace('below', asBlock(answer!)) }}>{source.spot.text ? t`Insert below` : t`Insert into the note`}</button>}
              <button type="button" onClick={() => onTask(taskIn(answer!), close)}>{t`As a task`}</button>
              <button type="button" onClick={() => onNote((answer!.title ? `# ${answer!.title}\n\n` : '') + asBlock(answer!), close)}>{t`As a note`}</button>
              <button type="button" onClick={() => toClipboard(text).then(() => setCopied(true), e => setError(problemOf(e)))}>{copied ? t`Copied` : t`Copy`}</button>
            </div>
          )}
          <div className="actions">
            {busy ? <button type="button" onClick={() => { running.current?.abort(); running.current = null; setBusy(false) }}>{t`Stop`}</button> : <button type="button" onClick={close}>{t`Close`}</button>}
            <button className={text ? '' : 'primary'} disabled={busy || !!problem}>{answer || error ? t`Run again` : t`Run`}</button>
          </div>
        </form>
      )}
    </dialog>
  )
}
