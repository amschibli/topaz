import { useState } from 'react'
import { api } from '../api.ts'
import { t } from '../i18n.ts'
import { hostOf } from '../own/mcp.ts'
import { OWN_CHANGED, questionsOf, type Gets, type OwnTool } from '../own/ownTools.ts'
import { Unencrypted } from './Unencrypted.tsx'
import { useAction, useLoad } from './useAction.ts'

const GETS: [Gets, string][] = [['nothing', t`Nothing`], ['selection', t`The selected text`], ['note', t`The open note, and what is selected in it`]]
interface Form { id?: number; name: string; url: string; secret: string; gets: Gets; form: string; confirm: boolean }
const EMPTY: Form = { name: '', url: '', secret: '', gets: 'nothing', form: '', confirm: false }

/** Scripts and services of the user, which become commands. */
export function OwnTools() {
  const [tools, setTools] = useState<OwnTool[] | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const action = useAction()
  const { busy, message, setMessage, run } = action
  const load = async () => setTools(await api.ownTools())
  useLoad(load, action)
  const set = (c: Partial<Form>) => setForm(f => ({ ...f!, ...c }))
  const changed = async () => { await load(); window.dispatchEvent(new Event(OWN_CHANGED)) }
  const old = form?.id !== undefined ? tools?.find(x => x.id === form.id) : undefined
  const questions = form ? questionsOf(form.form) : []
  const save = () => run(async () => {
    const { lost } = await api.saveOwnTool(form!)
    setForm(null)
    await changed()
    return lost ? t`Saved, but without the secret: it only goes to the server it was saved for. Enter it again if the new one needs it.` : t`Saved. It is in the list of commands now (Ctrl+P), and under “Shortcuts” you can give it a key.`
  })
  return (
    <section>
      <h3>{t`Scripts and services`}</h3>
      <p className="muted">{t`A script of yours behind a web address becomes a command. Topaz sends it what you choose here, and shows what it answers. You can put that into a note or make a task of it.`}</p>
      {!!tools?.length && (
        <ul className="calendar-accounts">
          {tools.map(x => (
            <li key={x.id}>
              <span><strong>{x.name}</strong><small className="muted">{[hostOf(x.url), x.gets !== 'nothing' && GETS.find(g => g[0] === x.gets)![1], ...questionsOf(x.form).map(q => q.name)].filter(Boolean).join(' · ')}</small></span>
              <button type="button" disabled={busy} aria-label={t`Change ${x.name}`} onClick={() => { setMessage(null); setForm({ id: x.id, name: x.name, url: x.url, secret: '', gets: x.gets, form: x.form, confirm: x.confirm }) }}>{t`Change`}</button>
              <button type="button" disabled={busy} aria-label={t`Remove ${x.name}`} onClick={() => { if (confirm(t`Remove “${x.name}” from Topaz? Nothing changes there.`)) void run(async () => { await api.removeOwnTool(x.id); if (form?.id === x.id) setForm(null); await changed() }) }}>{t`Remove`}</button>
            </li>
          ))}
        </ul>
      )}
      {form && (
        <form className="ai-provider" onSubmit={e => { e.preventDefault(); void save() }}>
          <label>{t`Name`}<input value={form.name} required maxLength={60} autoComplete="off" placeholder={t`Check a host`} onChange={e => set({ name: e.target.value })} /></label>
          <label>{t`Address`}
            <input value={form.url} required inputMode="url" autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder={'https://tools.example.com/check-host'} onChange={e => set({ url: e.target.value })} />
            <Unencrypted url={form.url} />
            <small>{t`As the server of Topaz reaches it.`}</small>
          </label>
          <label>{t`Secret`}<input type="password" value={form.secret} autoComplete="new-password" placeholder={old?.secret ? t`Saved. Leave empty to keep it` : ''} onChange={e => set({ secret: e.target.value })} />
            <small>{t`Your script can check it, so that nobody else uses it. Topaz sends it as “Authorization: Bearer …”.`} {t`Stored encrypted on your server and never sent to the browser.`}</small>
          </label>
          <label>{t`What it gets`}<select value={form.gets} onChange={e => set({ gets: e.target.value as Gets })}>{GETS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
          <label>{t`What it asks you`}
            <textarea rows={4} value={form.form} spellCheck={false} placeholder={t`Host` + '\n' + t`Environment: test | live`} onChange={e => set({ form: e.target.value })} />
            <small>{t`One question per line, or nothing. “Host = web1” fills it in, “A | B” after a colon is a choice, and three dots at the end make a large field.`}</small>
            {questions.length > 0 && <small>{t`Asks for: ${questions.map(q => q.name + (q.kind === 'choice' ? ` (${q.options.join(' / ')})` : '')).join(', ')}`}</small>}
          </label>
          {!questions.length && <label className="check"><input type="checkbox" checked={form.confirm} onChange={e => set({ confirm: e.target.checked })} />{t`Ask before it runs`}</label>}
          <div className="setting-actions">
            <button className="primary" disabled={busy}>{busy ? t`Saving…` : t`Save`}</button>
            <button type="button" disabled={busy} onClick={() => { setForm(null); setMessage(null) }}>{t`Cancel`}</button>
          </div>
        </form>
      )}
      {message && <p className={message.error ? 'error' : 'muted'} role="status">{message.text}</p>}
      {!form && tools && <div className="setting-actions"><button type="button" onClick={() => { setForm(EMPTY); setMessage(null) }}>{t`Add a tool`}</button></div>}
    </section>
  )
}
