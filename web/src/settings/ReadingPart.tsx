import { useEffect, useState } from 'react'
import { aiName, api, type AiStatus, type SavedAi } from '../api.ts'
import { tryReading, type FileTexts } from '../fileTexts.ts'
import { t } from '../i18n.ts'
import { useReadState, useTextsVersion } from '../useFileTexts.ts'
import { settings, useSettings } from './store.ts'
import { useAction } from './useAction.ts'

const own = (a: SavedAi) => a.provider === 'ollama' || (a.provider === 'openai' && a.name !== '')

/** Which AI reads pictures and scans, and how far it is. */
export function ReadingPart({ texts }: { texts: FileTexts }) {
  const s = useSettings()
  const state = useReadState(texts)
  useTextsVersion(texts)
  const [status, setStatus] = useState<AiStatus | null>(null)
  const [ai, setAi] = useState(s.readAi)
  const [model, setModel] = useState(s.readModel)
  const action = useAction()
  const reading = useAction()
  useEffect(() => { const load = () => void api.ai().then(setStatus, () => {}); load(); window.addEventListener('topaz-ai', load); return () => window.removeEventListener('topaz-ai', load) }, [])
  const chosen = status?.saved.find(a => a.id === ai) ?? status?.saved[0]
  const on = !!s.readAi && !!status?.saved.some(a => a.id === s.readAi)
  const missing = texts.missing()
  const count = missing.pictures.length + missing.pages
  const save = () => action.run(async () => {
    await tryReading(chosen!.id, model.trim(), AbortSignal.timeout(180_000))
    settings.set('readAi', chosen!.id)
    settings.set('readModel', model.trim())
    return t`This works. The model can read pictures.`
  })
  const readAll = () => {
    if (!confirm(t`Pictures: ${missing.pictures.length}, scanned pages: ${missing.pages}. They go to ${aiName(chosen!)}, one after another. This takes a while, and may cost money. Go on?`)) return
    void reading.run(async () => { await texts.readAll().catch(e => { if ((e as Error).name !== 'AbortError') throw e }) })
  }
  return (
    <section>
      <h3>{t`Text in pictures and files`}</h3>
      <p className="muted">{t`An AI writes down what is in your handwriting, on photos of the blackboard, on worksheets and on scanned pages. The search and the AI chat then find it. Every picture is only read once, and the text is stored encrypted on your server.`}</p>
      {status && !status.saved.length ? <p className="muted">{t`Set up an AI above first.`}</p> : chosen && (
        <form className="ai-provider" onSubmit={e => { e.preventDefault(); void save() }}>
          <label>{t`Service`}<select value={chosen.id} onChange={e => { setAi(e.target.value); setModel('') }}>{status!.saved.map(a => <option key={a.id} value={a.id}>{aiName(a)}</option>)}</select></label>
          <label>{t`Model`}<input value={model} placeholder={chosen.model} maxLength={200} autoCapitalize="none" autoComplete="off" spellCheck={false} onChange={e => setModel(e.target.value)} />
            <small>{own(chosen) ? t`It has to understand pictures, for example a Qwen-VL or Gemma model. The pictures stay in your network.` : t`Empty for the one above. The pictures go to ${aiName(chosen)}, also passwords that can be seen on them.`}</small></label>
          {action.message && <p className={action.message.error ? 'error' : 'muted'} role={action.message.error ? 'alert' : 'status'}>{action.message.text}</p>}
          <div className="setting-actions">
            <button className="primary" disabled={action.busy || (on && chosen.id === s.readAi && model.trim() === s.readModel)}>{action.busy ? t`Trying it out…` : on ? t`Save` : t`Turn on`}</button>
            {on && <button type="button" disabled={action.busy} onClick={() => { texts.stop(); settings.set('readAi', ''); settings.set('readModel', ''); settings.set('readNew', false); action.setMessage(null) }}>{t`Turn off`}</button>}
          </div>
        </form>
      )}
      {on && <div className="setting toggle"><div><label htmlFor="setting-readNew">{t`Read new pictures and scans by itself`}</label><small id="setting-readNew-hint">{t`Otherwise only when you choose “Read text” at a picture, or here.`}</small></div>
        <input id="setting-readNew" type="checkbox" role="switch" aria-describedby="setting-readNew-hint" checked={s.readNew} onChange={e => settings.set('readNew', e.target.checked)} /></div>}
      <div className="setting toggle"><div><label htmlFor="setting-readPdfs">{t`Search in PDF, Word and PowerPoint files`}</label><small id="setting-readPdfs-hint">{t`This device looks once into each of these files. It needs no AI.`}</small></div>
        <input id="setting-readPdfs" type="checkbox" role="switch" aria-describedby="setting-readPdfs-hint" checked={s.readPdfs} onChange={e => settings.set('readPdfs', e.target.checked)} /></div>
      <p className={state.problem ? 'error' : 'muted'} role="status">{state.problem ?? (state.reading ? t`Reading… ${state.done} of ${state.total}`
        : count + missing.pdfs.length ? t`Not read yet: pictures ${missing.pictures.length}, scanned pages ${missing.pages}, documents ${missing.pdfs.length}.` : t`Everything has been read.`)}</p>
      {reading.message && reading.message.text !== state.problem && <p className="error" role="alert">{reading.message.text}</p>}
      <div className="setting-actions">
        {on && !state.reading && count > 0 && <button onClick={readAll}>{t`Read all now`}</button>}
        {state.reading && <button onClick={() => texts.stop()}>{t`Stop`}</button>}
        {texts.docs().length > 0 && <button disabled={reading.busy} onClick={() => { if (confirm(t`Delete all texts of pictures and documents? The files stay as they are. Reading them again takes a while, and may cost money.`)) void reading.run(() => texts.forgetAll()) }}>{t`Delete all texts`}</button>}
      </div>
    </section>
  )
}
