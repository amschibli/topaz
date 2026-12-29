import { t } from '../i18n.ts'
import { useEffect, useState } from 'react'
import { AI_NAMES as NAMES, aiName, api, type AiForm, type AiProvider as Provider, type AiStatus, type SavedAi } from '../api.ts'
import { problemOf } from '../problem.ts'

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
  const fail = (e: unknown) => setMessage({ text: problemOf(e), error: true })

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
      : { provider: id as Provider, model: id === 'anthropic' ? status?.defaultModel ?? '' : id === 'claude-code' ? 'default' : '', baseUrl: '', apiKey: '' })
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
    window.dispatchEvent(new Event('topaz-ai'))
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
    window.dispatchEvent(new Event('topaz-ai'))
    setStatus(await api.ai())
    if (own) setForm({ name: '', provider: 'openai', model: '', baseUrl: '', apiKey: '' })
    else set({ apiKey: '', model: provider === 'claude-code' ? 'default' : '', baseUrl: '' })
    setMessage({ text: provider === 'claude-code' ? t`Topaz no longer uses Claude Code. You are still signed in there.` : t`${name || NAMES[provider]} and its key were removed.` })
  })
  const keyKept = saved?.hasKey && saved.baseUrl === form.baseUrl.trim().replace(/\/+$/, '')

  return (
      <form className="ai-provider" onSubmit={e => { e.preventDefault(); void save() }}>
        {status?.locked ? <p>{t`Development mode always uses a made-up AI, so no real key is stored here.`}</p> : (
          <>
            <fieldset>
              <legend>{t`Provider`}</legend>
              {[...(Object.keys(NAMES) as Provider[]).filter(id => id !== 'claude-code' || status?.claudeCode || status?.saved.some(s => s.id === id)).map(id => ({ id, label: NAMES[id] })), ...(status?.saved ?? []).filter(s => s.name).map(s => ({ id: s.id, label: aiName(s) })), { id: NEW, label: t`Another server…` }].map(({ id, label }) => (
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
            {provider === 'claude-code' && (
              <>
                <p className="muted">{t`Topaz asks the Claude Code that is installed where Topaz runs, with your own sign-in there, for example your Claude subscription. The answers count towards its limits. Topaz never sees the sign-in, and Claude Code gets no access to your files.`}</p>
                {status?.claudeCode === 'missing' && <p className="error">{t`Claude Code was not found. Install it as described on code.claude.com and enter “claude auth login” once in a terminal. Then open these settings again.`}</p>}
              </>
            )}
            {provider !== 'ollama' && provider !== 'claude-code' && (
              <label>{t`API key`}
                <input type="password" autoComplete="off" value={form.apiKey} onChange={e => set({ apiKey: e.target.value })} placeholder={keyKept ? t`Saved. Leave empty to keep it` : ''} />
                <small>{provider === 'anthropic' ? t`From platform.claude.com. It is billed separately from a Claude subscription.` : provider === 'gemini' ? t`From aistudio.google.com. With the free tier, Google may use what you send to improve its products.` : ''} {t`Stored encrypted on your server and never sent to the browser.`}</small>
              </label>
            )}
            <label>{t`Model`}
              <input value={form.model} list="ai-models" required autoCapitalize="none" autoComplete="off" onChange={e => set({ model: e.target.value })} />
              <datalist id="ai-models">{models.map(m => <option key={m} value={m} />)}</datalist>
              <small>{provider === 'claude-code' ? t`“default” is the one that Claude Code chooses itself.` : t`Test the connection to choose from a list.`}</small>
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
