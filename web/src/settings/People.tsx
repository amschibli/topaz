import { useState } from 'react'
import { api, type OpenInvite, type Person } from '../api.ts'
import { locale, t } from '../i18n.ts'
import { MadeLink } from '../share/Shares.tsx'
import { when } from '../when.ts'
import { useAction, useLoad } from './useAction.ts'

const DATE = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' })
type Asking = { what: 'invite' } | { what: 'password' | 'remove'; who: Person }

/** The other accounts on this server. Only the first account sees them. */
export function People({ username }: { username: string }) {
  const [data, setData] = useState<{ users: Person[]; invites: OpenInvite[] } | null>(null)
  const [asking, setAsking] = useState<Asking | null>(null)
  const [made, setMade] = useState<{ url: string; title: string } | null>(null)
  const action = useAction()
  const { busy, message, setMessage, run } = action
  const load = async () => {
    const s = await api.session()
    if (s.state === 'ready' && s.manages) setData(await api.people())
  }
  useLoad(load, action)
  if (!data) return null
  const ask = (a: Asking | null) => { setAsking(a); setMade(null); setMessage(null) }
  const confirmed = (a: Asking, password: string) => run(async () => {
    if (a.what === 'remove') {
      const { kept } = await api.removePerson(a.who.id, password)
      setAsking(null)
      await load()
      return kept ? t`The account “${a.who.username}” is removed. Its notes are still on the server, in the folder ${kept} in the data of Topaz.` : t`The account “${a.who.username}” is removed.`
    }
    const { secret } = await api.invitePerson(password, a.what === 'password' ? a.who.id : undefined)
    setAsking(null)
    setMade({ url: `${location.origin}/#invite/${secret}`, title: a.what === 'password' ? t`Send this link to ${a.who.username}. With it they choose a new password.` : t`Send this link to the person you want to invite.` })
    await load()
  })
  return (
    <section aria-label={t`Other people`}>
      <h3>{t`Other people`}</h3>
      <p className="muted">{t`Family or classmates can have an account of their own here. Each has their own notes, flashcards and settings, and nobody sees those of the others. Whoever runs the server can reach all files on it.`}</p>
      <ul className="key-list">
        {data.users.filter(u => !u.here).map(u => (
          <li key={u.id}>
            <span><strong>{u.username}</strong><small className="muted">{u.seen ? t`last used ${when(u.seen)}` : t`not logged in anywhere`}</small></span>
            <button type="button" disabled={busy} aria-label={t`New password for ${u.username}`} onClick={() => ask({ what: 'password', who: u })}>{t`New password`}</button>
            <button type="button" disabled={busy} aria-label={t`Remove ${u.username}`} onClick={() => ask({ what: 'remove', who: u })}>{t`Remove`}</button>
          </li>
        ))}
        {data.invites.map(i => (
          <li key={`i${i.id}`}>
            <span><strong>{i.username ? t`Link for a new password for ${i.username}` : t`Open invitation`}</strong><small className="muted">{t`valid until ${DATE.format(i.expires)}`}</small></span>
            <button type="button" disabled={busy} aria-label={i.username ? t`Take back the link for ${i.username}` : t`Take back the invitation`} onClick={() => void run(async () => { await api.removeInvite(i.id); setMade(null); await load() })}>{t`Take back`}</button>
          </li>
        ))}
      </ul>
      {made && <><p><strong>{made.title}</strong> {t`It works once, for 7 days, and is shown only now.`}</p><MadeLink url={made.url} title="Topaz" action={action} /></>}
      {asking && (
        <form className="password" onSubmit={e => { e.preventDefault(); void confirmed(asking, String(new FormData(e.currentTarget).get('password'))) }}>
          <p>{asking.what === 'invite' ? t`Make a link with which someone can create an account.`
            : asking.what === 'password' ? t`Make a link with which ${asking.who.username} can choose a new password. When they use it, all their devices are logged out.`
            : t`Remove the account “${asking.who.username}”? Settings, old versions, links and learning statistics are deleted for good. Notes on this server are only put aside, and those in Nextcloud stay there.`}</p>
          <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
          <label>{t`Your password`}<input type="password" name="password" required autoFocus autoComplete="current-password" /></label>
          <div className="setting-actions">
            <button className={asking.what === 'remove' ? 'danger' : 'primary'} disabled={busy}>{asking.what === 'remove' ? t`Remove` : t`Create link`}</button>
            <button type="button" disabled={busy} onClick={() => ask(null)}>{t`Cancel`}</button>
          </div>
        </form>
      )}
      {message && <p className={message.error ? 'error' : 'muted'} role="status">{message.text}</p>}
      {!asking && <div className="setting-actions"><button type="button" disabled={busy} onClick={() => ask({ what: 'invite' })}>{t`Invite someone…`}</button></div>}
    </section>
  )
}
