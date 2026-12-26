import { useEffect, useState } from 'react'
import { api, type CalendarAccount } from '../api.ts'
import { t } from '../i18n.ts'
import { Unencrypted } from './Unencrypted.tsx'

const EMPTY = { name: '', url: '', username: '', password: '', readOnly: false }

/** Calendars from other servers, next to those of the vault. */
export function CalendarAccounts() {
  const [accounts, setAccounts] = useState<CalendarAccount[] | null>(null)
  const [form, setForm] = useState<typeof EMPTY | null>(null)
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const fail = (e: unknown) => setMessage({ text: e instanceof Error ? e.message : t`Something went wrong`, error: true })
  useEffect(() => { api.calendarAccounts().then(setAccounts, fail) }, [])
  const set = (c: Partial<typeof EMPTY>) => setForm(f => ({ ...f!, ...c }))
  async function run(fn: () => Promise<string>) {
    setBusy(true)
    setMessage(null)
    try {
      const text = await fn()
      setAccounts(await api.calendarAccounts())
      setMessage({ text })
      window.dispatchEvent(new Event('samidian-calendars'))
    } catch (e) { fail(e) } finally { setBusy(false) }
  }
  const add = () => run(async () => {
    const { calendars } = await api.addCalendarAccount(form!)
    setForm(null)
    return t`Connected. Calendars: ${calendars.join(', ')}`
  })
  const remove = (a: CalendarAccount) => {
    if (!confirm(t`Remove “${a.name}” from Topaz? Its events stay on the server.`)) return
    void run(async () => { await api.removeCalendarAccount(a.id); return t`“${a.name}” was removed.` })
  }
  return (
    <section>
      <h3>{t`More calendars`}</h3>
      <p className="muted">{t`Show the calendars of another account too, for example from school or work. The server needs CalDAV.`}</p>
      {!!accounts?.length && (
        <ul className="calendar-accounts">
          {accounts.map(a => (
            <li key={a.id}>
              <span><strong>{a.name}</strong><small className="muted">{a.username} · {new URL(a.url).host}{a.readOnly && ` · ${t`read only`}`}</small></span>
              <button type="button" disabled={busy} aria-label={t`Remove ${a.name}`} onClick={() => remove(a)}>{t`Remove`}</button>
            </li>
          ))}
        </ul>
      )}
      {form && (
        <form className="ai-provider" onSubmit={e => { e.preventDefault(); void add() }}>
          <label>{t`Name`}<input value={form.name} required maxLength={60} autoFocus autoComplete="off" placeholder={t`School`} onChange={e => set({ name: e.target.value })} /></label>
          <label>{t`Address`}
            <input value={form.url} required inputMode="url" autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder="https://mail.example.org" onChange={e => set({ url: e.target.value })} />
            <Unencrypted url={form.url} />
            <small>{t`The CalDAV address, or just the address of the server. Topaz then looks for the calendars.`}</small>
          </label>
          <label>{t`Username`}<input value={form.username} required autoCapitalize="none" autoComplete="off" spellCheck={false} onChange={e => set({ username: e.target.value })} />
            <small>{t`Often the whole email address.`}</small>
          </label>
          <label>{t`Password`}<input type="password" value={form.password} required autoComplete="new-password" onChange={e => set({ password: e.target.value })} />
            <small>{t`If the account can make app passwords, use one.`} {t`Stored encrypted on your server and never sent to the browser.`}</small>
          </label>
          <label className="check"><input type="checkbox" checked={form.readOnly} onChange={e => set({ readOnly: e.target.checked })} />{t`Only show the events, never change them`}</label>
          <div className="setting-actions">
            <button className="primary" disabled={busy}>{busy ? t`Looking for calendars…` : t`Connect`}</button>
            <button type="button" disabled={busy} onClick={() => { setForm(null); setMessage(null) }}>{t`Cancel`}</button>
          </div>
        </form>
      )}
      {message && <p className={message.error ? 'error' : 'muted'} role="status">{message.text}</p>}
      {!form && accounts && <div className="setting-actions"><button type="button" onClick={() => { setForm(EMPTY); setMessage(null) }}>{t`Add calendar account`}</button></div>}
    </section>
  )
}
