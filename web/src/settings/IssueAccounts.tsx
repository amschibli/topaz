import { useState } from 'react'
import { api } from '../api.ts'
import { t } from '../i18n.ts'
import { ISSUES_CHANGED, type IssueAccount, type Service } from '../tasks/issues.ts'
import { Unencrypted } from './Unencrypted.tsx'
import { useAction, useLoad } from './useAction.ts'

const NAMES: Record<Service, string> = { github: 'GitHub', gitlab: 'GitLab', forgejo: 'Forgejo / Gitea' }
/** How to get a token that can do no more than needed. */
const HOW: Record<Service, string> = {
  github: t`On GitHub under Settings, Developer settings, Fine-grained tokens. It only needs to read issues and pull requests.`,
  gitlab: t`On GitLab under Preferences, Access tokens. It only needs “read_api”.`,
  forgejo: t`In your settings under Applications. It only needs to read “issue”.`,
}
const EMPTY = { service: 'github' as Service, name: '', url: '', token: '' }

/** Accounts whose issues are shown with the tasks. */
export function IssueAccounts() {
  const [accounts, setAccounts] = useState<IssueAccount[] | null>(null)
  const [form, setForm] = useState<typeof EMPTY | null>(null)
  const action = useAction()
  const { busy, message, setMessage, run } = action
  const load = async () => setAccounts(await api.issueAccounts())
  useLoad(load, action)
  const set = (c: Partial<typeof EMPTY>) => setForm(f => ({ ...f!, ...c }))
  const changed = async () => { await load(); window.dispatchEvent(new Event(ISSUES_CHANGED)) }
  const add = () => run(async () => {
    const { count } = await api.addIssueAccount({ ...form!, name: form!.name.trim() || NAMES[form!.service] })
    setForm(null)
    await changed()
    return count === 1 ? t`Connected. 1 open issue is assigned to you.` : t`Connected. ${count} open issues are assigned to you.`
  })
  return (
    <section>
      <h3>{t`Issues`}</h3>
      <p className="muted">{t`Issues and pull requests that are assigned to you are listed below your tasks. Topaz only reads them.`}</p>
      {!!accounts?.length && (
        <ul className="calendar-accounts">
          {accounts.map(a => (
            <li key={a.id}>
              <span><strong>{a.name}</strong><small className="muted">{NAMES[a.service]} · {new URL(a.url).host}</small></span>
              <button type="button" disabled={busy} aria-label={t`Remove ${a.name}`} onClick={() => { if (confirm(t`Remove “${a.name}” from Topaz? Nothing changes there.`)) void run(async () => { await api.removeIssueAccount(a.id); await changed() }) }}>{t`Remove`}</button>
            </li>
          ))}
        </ul>
      )}
      {form && (
        <form className="ai-provider" onSubmit={e => { e.preventDefault(); void add() }}>
          <label>{t`Service`}<select value={form.service} onChange={e => set({ service: e.target.value as Service })}>{Object.entries(NAMES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
          <label>{t`Address`}
            <input value={form.url} required={form.service === 'forgejo'} inputMode="url" autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder={{ github: 'https://github.com', gitlab: 'https://gitlab.com', forgejo: 'https://git.example.com' }[form.service]} onChange={e => set({ url: e.target.value })} />
            <Unencrypted url={form.url} />
            {form.service !== 'forgejo' && <small>{t`Only needed if you use a server of your own.`}</small>}
          </label>
          <label>{t`Name`}<input value={form.name} maxLength={60} autoComplete="off" placeholder={NAMES[form.service]} onChange={e => set({ name: e.target.value })} /></label>
          <label>{t`Token`}<input type="password" value={form.token} required autoComplete="new-password" onChange={e => set({ token: e.target.value })} />
            <small>{HOW[form.service]} {t`Stored encrypted on your server and never sent to the browser.`}</small>
          </label>
          <div className="setting-actions">
            <button className="primary" disabled={busy}>{busy ? t`Connecting…` : t`Connect`}</button>
            <button type="button" disabled={busy} onClick={() => { setForm(null); setMessage(null) }}>{t`Cancel`}</button>
          </div>
        </form>
      )}
      {message && <p className={message.error ? 'error' : 'muted'} role="status">{message.text}</p>}
      {!form && accounts && <div className="setting-actions"><button type="button" onClick={() => { setForm(EMPTY); setMessage(null) }}>{t`Add account`}</button></div>}
    </section>
  )
}
