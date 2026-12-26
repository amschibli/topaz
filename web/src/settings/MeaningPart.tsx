import { useEffect, useState } from 'react'
import { aiName, api, type AiStatus, type SavedAi } from '../api.ts'
import { t } from '../i18n.ts'
import type { Meaning } from '../meaning.ts'
import { useMeaningState } from '../useMeaning.ts'
import { settings, useSettings } from './store.ts'
import { useAction } from './useAction.ts'

/** All notes go through it once, so the services on the internet are not offered. */
const own = (a: SavedAi) => a.provider === 'ollama' || (a.provider === 'openai' && a.name !== '')

/** Which server and model compare notes by their meaning. */
export function MeaningPart({ meaning }: { meaning: Meaning | null }) {
  const s = useSettings()
  const state = useMeaningState(meaning)
  const [status, setStatus] = useState<AiStatus | null>(null)
  const [ai, setAi] = useState(s.meaningAi)
  const [model, setModel] = useState(s.meaningModel)
  const [models, setModels] = useState<string[]>([])
  const action = useAction()
  useEffect(() => { const load = () => void api.ai().then(setStatus, () => {}); load(); window.addEventListener('samidian-ai', load); return () => window.removeEventListener('samidian-ai', load) }, [])
  const able = status?.saved.filter(own) ?? []
  const chosen = able.find(a => a.id === ai) ?? able[0]
  useEffect(() => {
    setModels([])
    if (!chosen || status?.locked) return
    let gone = false
    // Only a help for typing.
    api.aiModels({ ...(chosen.name && { id: chosen.id, name: chosen.name }), provider: chosen.provider, model: chosen.model, baseUrl: chosen.baseUrl, apiKey: '' })
      .then(r => { if (!gone) setModels(r.models.filter(m => /embed|bge|e5-|gte|arctic|minilm/i.test(m))) }, () => {})
    return () => { gone = true }
  }, [chosen?.id])
  const on = !!s.meaningAi && !!s.meaningModel
  const save = () => action.run(async () => {
    await api.embed(chosen!.id, model.trim(), 'query', ['test'], AbortSignal.timeout(120_000))
    settings.set('meaningAi', chosen!.id)
    settings.set('meaningModel', model.trim())
  })
  const stop = () => { settings.set('meaningAi', ''); settings.set('meaningModel', ''); action.setMessage(null) }
  return (
    <section>
      <h3>{t`Search by meaning`}</h3>
      <p className="muted">{t`The search then also finds notes that say the same in other words: “server does not start” finds your note about GRUB. A small model on a server of your own compares the texts, so they do not leave your network.`}</p>
      {status && !able.length ? <p className="muted">{t`Add Ollama or another server of your own above first.`}</p> : status && (
        <form className="ai-provider" onSubmit={e => { e.preventDefault(); void save() }}>
          <label>{t`Service`}<select value={chosen?.id ?? ''} onChange={e => setAi(e.target.value)}>{able.map(a => <option key={a.id} value={a.id}>{aiName(a)}</option>)}</select></label>
          <label>{t`Model`}<input value={model} required list="meaning-models" maxLength={200} autoCapitalize="none" autoComplete="off" spellCheck={false} onChange={e => setModel(e.target.value)} />
            <datalist id="meaning-models">{models.map(m => <option key={m} value={m} />)}</datalist>
            <small>{t`One for embeddings, for example embeddinggemma in Ollama. It has to know the languages you write in.`}</small>
          </label>
          {on && state && (state.total > 0 || state.problem) && <p className={state.problem ? 'error' : 'muted'} role="status">{state.problem ?? (state.done < state.total ? t`${state.done} of ${state.total} notes are ready. The search works with these already.` : t`All ${state.total} notes are ready.`)}</p>}
          {action.message && <p className={action.message.error ? 'error' : 'muted'} role="alert">{action.message.text}</p>}
          <div className="setting-actions">
            <button className="primary" disabled={action.busy || (on && chosen?.id === s.meaningAi && model.trim() === s.meaningModel)}>{action.busy ? t`Trying it out…` : on ? t`Save` : t`Turn on`}</button>
            {on && <button type="button" disabled={action.busy} onClick={stop}>{t`Turn off`}</button>}
          </div>
        </form>
      )}
    </section>
  )
}
