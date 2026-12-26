import { useEffect, useRef, useState } from 'react'
import { aiName, api, type AiStatus, type SavedAi } from '../api.ts'
import { t } from '../i18n.ts'
import { nameOf } from '../links.ts'
import { settings, useSettings } from '../settings/store.ts'
import type { Vault } from '../vault.ts'
import { decode, pieces, wav } from './sound.ts'

/** Claude cannot listen, and Ollama has no address for it. */
const canHear = (a: SavedAi) => a.provider === 'openai' || a.provider === 'gemini'

/** Which service turns speech into text. */
export function TranscribePart() {
  const s = useSettings()
  const [status, setStatus] = useState<AiStatus | null>(null)
  useEffect(() => { const load = () => void api.ai().then(setStatus, () => {}); load(); window.addEventListener('samidian-ai', load); return () => window.removeEventListener('samidian-ai', load) }, [])
  const able = status?.saved.filter(canHear) ?? []
  const chosen = able.find(a => a.id === s.transcribeAi)
  return (
    <section>
      <h3>{t`Write out recordings`}</h3>
      <p className="muted">{t`A service that understands speech turns your recordings into text. This works with OpenAI, Gemini, and servers of your own such as Lemonade, so that nothing leaves your network.`}</p>
      {status && !able.length ? <p className="muted">{t`Set up such a service above first.`}</p> : (
        <div className="ai-provider">
          <label>{t`Service`}<select value={chosen?.id ?? ''} onChange={e => settings.set('transcribeAi', e.target.value)}>
            <option value="">{t`None`}</option>
            {able.map(a => <option key={a.id} value={a.id}>{aiName(a)}</option>)}
          </select></label>
          {chosen?.provider === 'openai' && <label>{t`Model`}<input value={s.transcribeModel} autoCapitalize="none" autoComplete="off" onChange={e => settings.set('transcribeModel', e.target.value)} />
            <small>{t`One for speech, for example whisper-1 at OpenAI or Whisper-Large-v3-Turbo in Lemonade.`}</small></label>}
        </div>
      )}
    </section>
  )
}

interface Props { vault: Vault; /** Recordings to choose from. */ files: string[]; onInsert: (file: string, text: string) => void; onAiSettings: () => void; onClose: () => void }

/** Turns a recording into text. The text is shown first and only goes into the note if the user wants it. */
export function TranscribeDialog({ vault, files, onInsert, onAiSettings, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const running = useRef<AbortController | null>(null)
  const s = useSettings()
  const [file, setFile] = useState(files[0]!)
  const [progress, setProgress] = useState<[number, number] | null>(null)
  const [text, setText] = useState('')
  const [problem, setProblem] = useState('')
  useEffect(() => { ref.current!.showModal(); return () => running.current?.abort() }, [])

  async function start() {
    const c = running.current = new AbortController()
    setProblem('')
    setText('')
    setProgress([0, 0])
    try {
      const res = await fetch(vault.fileUrl(file), { signal: c.signal })
      if (!res.ok) throw new Error(t`The recording could not be loaded.`)
      const all = pieces(await decode(await res.arrayBuffer()))
      const speech = settings.get().voiceLang
      const language = (speech === 'auto' ? navigator.language : speech).slice(0, 2)
      for (const [i, p] of all.entries()) {
        if (c.signal.aborted) return
        setProgress([i + 1, all.length])
        const { text: more } = await api.transcribe(s.transcribeAi, s.transcribeModel, language, wav(p), c.signal)
        setText(old => [old, more.trim()].filter(Boolean).join('\n\n'))
      }
    } catch (e) { if (!c.signal.aborted) setProblem(e instanceof Error && e.name !== 'EncodingError' ? e.message : t`This browser cannot read the recording.`) } finally { if (!c.signal.aborted) setProgress(null) }
  }
  return (
    <dialog ref={ref} className="wide" onClose={onClose}>
      <form className="clip-form" onSubmit={e => { e.preventDefault(); if (text && !progress) { onInsert(file, text); onClose() } else void start() }}>
        <h2>{t`Write out a recording`}</h2>
        {!s.transcribeAi ? (
          <>
            <p>{t`Choose first which service should listen.`}</p>
            <div className="actions"><button type="button" onClick={onClose}>{t`Cancel`}</button><button type="button" className="primary" onClick={onAiSettings}>{t`Set up AI`}</button></div>
          </>
        ) : (
          <>
            {files.length > 1 ? <label>{t`Recording`}<select value={file} disabled={!!progress} onChange={e => { setFile(e.target.value); setText('') }}>{files.map(f => <option key={f} value={f}>{nameOf(f)}</option>)}</select></label> : <p className="muted">{nameOf(file)}</p>}
            {(text || progress) && <label>{t`Text`}<textarea rows={10} value={text} readOnly={!!progress} onChange={e => setText(e.target.value)} /></label>}
            {progress && <p className="muted" role="status">{progress[1] ? t`Part ${progress[0]} of ${progress[1]}…` : t`Preparing the recording…`}</p>}
            {problem && <p role="alert" className="error">{problem}</p>}
            <div className="actions">
              <button type="button" onClick={onClose}>{t`Cancel`}</button>
              <button className="primary" disabled={!!progress}>{text && !progress ? t`Insert into the note` : t`Start`}</button>
            </div>
          </>
        )}
      </form>
    </dialog>
  )
}
