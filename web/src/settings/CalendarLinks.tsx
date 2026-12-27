import { useState } from 'react'
import { api, type CalendarLink } from '../api.ts'
import { t } from '../i18n.ts'
import { Unencrypted } from './Unencrypted.tsx'
import { useAction, useLoad } from './useAction.ts'

const EMPTY = { name: '', url: '' }

/** Calendars that are published under a link, such as those of Outlook. They can only be read. */
export function CalendarLinks() {
  const [links, setLinks] = useState<CalendarLink[] | null>(null)
  const [form, setForm] = useState<typeof EMPTY | null>(null)
  const action = useAction()
  const { busy, message, setMessage, run } = action
  const load = async () => setLinks(await api.calendarLinks())
  useLoad(load, action)
  const changed = async () => { await load(); window.dispatchEvent(new Event('topaz-calendars')) }
  const add = () => run(async () => {
    const { name } = await api.addCalendarLink(form!)
    setForm(null)
    await changed()
    return t`Connected. Calendars: ${name}`
  })
  const remove = (l: CalendarLink) => {
    if (!confirm(t`Remove “${l.name}” from Topaz? Its events stay on the server.`)) return
    void run(async () => { await api.removeCalendarLink(l.id); await changed(); return t`“${l.name}” was removed.` })
  }
  return (
    <section>
      <h3>{t`Calendars by link`}</h3>
      <p className="muted">{t`For Outlook, Microsoft 365, Google and schools that give you a link ending in .ics. Its events are only shown, never changed. In Outlook on the web you find the link in the settings under Calendar, Shared calendars, Publish a calendar.`}</p>
      {!!links?.length && (
        <ul className="calendar-accounts">
          {links.map(l => (
            <li key={l.id}>
              <span><strong>{l.name}</strong><small className="muted">{l.host} · {t`read only`}</small></span>
              <button type="button" disabled={busy} aria-label={t`Remove ${l.name}`} onClick={() => remove(l)}>{t`Remove`}</button>
            </li>
          ))}
        </ul>
      )}
      {form && (
        <form className="ai-provider" onSubmit={e => { e.preventDefault(); void add() }}>
          <label>{t`Link`}
            <input value={form.url} required autoFocus inputMode="url" autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder="https://outlook.example.com/calendar.ics" onChange={e => setForm({ ...form, url: e.target.value })} />
            <Unencrypted url={form.url} />
            <small>{t`Whoever knows this link can read the calendar.`} {t`Stored encrypted on your server and never sent to the browser.`}</small>
          </label>
          <label>{t`Name`}<input value={form.name} maxLength={60} autoComplete="off" placeholder={t`School`} onChange={e => setForm({ ...form, name: e.target.value })} />
            <small>{t`If you leave it empty, the calendar keeps its own name.`}</small>
          </label>
          <div className="setting-actions">
            <button className="primary" disabled={busy}>{busy ? t`Looking for calendars…` : t`Connect`}</button>
            <button type="button" disabled={busy} onClick={() => { setForm(null); setMessage(null) }}>{t`Cancel`}</button>
          </div>
        </form>
      )}
      {message && <p className={message.error ? 'error' : 'muted'} role="status">{message.text}</p>}
      {!form && links && <div className="setting-actions"><button type="button" onClick={() => { setForm(EMPTY); setMessage(null) }}>{t`Add calendar by link`}</button></div>}
    </section>
  )
}
