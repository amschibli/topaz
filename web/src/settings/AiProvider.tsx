import { t } from '../i18n.ts'
import { useEffect, useState } from 'react'
import { AI_NAMES as NAMES, aiName, api, type AiForm, type AiProvider as Provider, type AiStatus, type SavedAi } from '../api.ts'

/** Stands for a server that is not saved yet. */
const NEW = 'new'
const formOf = (s: SavedAi): AiForm => ({ ...(s.name && { id: s.id, name: s.name }), provider: s.provider, model: s.model, baseUrl: s.baseUrl, apiKey: '' })

/** Which AI answers, and its key. Besides the known services there can be any number of own servers. */
export function AiProvider() {
  const [status, setStatus] = useState<AiStatus | null>(null)
  const [form, setForm] = useState<AiForm>({ provider: 'anthropic', model: '', baseUrl: '', apiKey: '' })
  const [models, setModels] = useState<string[]>([])
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const fail = (e: unknown) => setMessage({ text: e instanceof Error ? e.message : t`Something went wrong`, error: true })

  useEffect(() => {
    api.ai().then(s => {
      setStatus(s)
      setForm(s.ai ? formOf(s.ai) : f => ({ ...f, model: s.defaultModel }))
    }, fail)
  }, [])

  const set = (c: Partial<AiForm>) => setForm(f => ({ ...f, ...c }))
  const choose = (id: string) => {
    setModels([])
    setMessage(null)
    const saved = status?.saved.find(s => s.id === id)
    setForm(saved ? formOf(saved) : id === NEW ? { name: '', provider: 'openai', model: '', baseUrl: '', apiKey: '' }
      : { provider: id as Provider, model: id === 'anthropic' ? status?.defaultModel ?? '' : '', baseUrl: '', apiKey: '' })
  }
  async function run(fn: () => Promise<void>) {
    setBusy(true)
    setMessage(null)
    try { await fn() } catch (e) { fail(e) } finally { setBusy(false) }
  }
  const test = () => run(async () => {
    const r = await api.aiModels(form)
    setModels(r.models)
    setMessage({ text: r.models.length === 1 ? t`Connected. 1 model is available.` : t`Connected. ${r.models.length} models are available.` })
  })
  const save = () => run(async () => {
    const { id } = await api.saveAi(form)
    window.dispatchEvent(new Event('samidian-ai'))
    const s = await api.ai()
    setStatus(s)
    set({ apiKey: '', ...(own && { id }) })
    setMessage({ text: t`Saved.` })
  })
  const { provider } = form
  const own = form.name !== undefined
  const current = own ? form.id ?? NEW : provider
  const saved = status?.saved.find(s => s.id === current)
  const remove = () => run(async () => {
    const { id, name } = saved!
    await api.removeAi(id)
    window.dispatchEvent(new Event('samidian-ai'))
    setStatus(await api.ai())
    if (own) setForm({ name: '', provider: 'openai', model: '', baseUrl: '', apiKey: '' })
    else set({ apiKey: '', model: '', baseUrl: '' })
    setMessage({ text: t`${name || NAMES[provider]} and its key were removed.` })
  })
  const keyKept = saved?.hasKey && saved.baseUrl === form.baseUrl.trim().replace(/\/+$/, '')

  return (
      <form className="ai-provider" onSubmit={e => { e.preventDefault(); void save() }}>
        {status?.locked ? <p>{t`Development mode always uses a made-up AI, so no real key is stored here.`}</p> : (
          <>
            <fieldset>
              <legend>{t`Provider`}</legend>
              {[...(Object.keys(NAMES) as Provider[]).map(id => ({ id, label: NAMES[id] })), ...(status?.saved ?? []).filter(s => s.name).map(s => ({ id: s.id, label: aiName(s) })), { id: NEW, label: t`Another server…` }].map(({ id, label }) => (
                <label key={id}><input type="radio" name="provider" checked={current === id} onChange={() => choose(id)} /> {label} {status?.ai?.id === id ? t`(in use)` : status?.saved.some(s => s.id === id) ? t`(saved)` : ''}</label>
              ))}
            </fieldset>
            {own && <label>{t`Name`}<input value={form.name} required maxLength={60} autoComplete="off" onChange={e => set({ name: e.target.value })} placeholder={t`For example Lemonade`} /></label>}
            {(provider === 'openai' || provider === 'ollama') && (
              <label>{t`Address`}
                <input type="url" required={own} value={form.baseUrl} onChange={e => set({ baseUrl: e.target.value })} placeholder={own ? 'http://10.0.0.5:13305/v1' : provider === 'ollama' ? 'http://127.0.0.1:11434/v1' : 'https://api.openai.com/v1'} />
                <small>{own ? t`As seen from the Topaz server, usually with /v1 at the end. Usual ports: Lemonade 13305, Hermes Agent 8642, Ollama 11434.` : provider === 'ollama' ? t`As seen from the Topaz server. Leave empty if Ollama runs on the same machine.` : t`Leave empty for OpenAI.`}</small>
              </label>
            )}
            {provider !== 'ollama' && (
              <label>{t`API key`}
                <input type="password" autoComplete="off" value={form.apiKey} onChange={e => set({ apiKey: e.target.value })} placeholder={keyKept ? t`Saved. Leave empty to keep it` : ''} />
                <small>{provider === 'anthropic' ? t`From platform.claude.com. It is billed separately from a Claude subscription.` : provider === 'gemini' ? t`From aistudio.google.com. With the free tier, Google may use what you send to improve its products.` : ''} {t`Stored encrypted on your server and never sent to the browser.`}</small>
              </label>
            )}
            <label>{t`Model`}
              <input value={form.model} list="ai-models" required autoCapitalize="none" autoComplete="off" onChange={e => set({ model: e.target.value })} />
              <datalist id="ai-models">{models.map(m => <option key={m} value={m} />)}</datalist>
              <small>{t`Test the connection to choose from a list.`}</small>
            </label>
          </>
        )}
        {own && /(^|\/)hermes-agent/i.test(form.model) && <p className="muted">{t`Hermes Agent uses its own tools, not those of Topaz. To let it search your notes, connect it with an access token (Settings, Account, Access tokens). It can run commands on its machine, so be careful with notes you did not write yourself.`}</p>}
        {message && <p className={message.error ? 'error' : 'muted'} role="status">{message.text}</p>}
        {status && !status.locked && (
          <div className="setting-actions">
            <button className="primary" disabled={busy}>{t`Save and use`}</button>
            <button type="button" disabled={busy} onClick={test}>{t`Test connection`}</button>
            {saved && <button type="button" disabled={busy} onClick={remove}>{t`Remove`}</button>}
          </div>
        )}
      </form>
  )
}
