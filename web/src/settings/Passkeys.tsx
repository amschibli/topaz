import { useState } from 'react'
import { api, type Passkey } from '../api.ts'
import { locale, t } from '../i18n.ts'
import { addPasskey, passkeysPossible } from '../passkeys.ts'
import { useAction, useLoad } from './useAction.ts'

const DATE = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' })
/** A first guess, such as "Android". */
const thisDevice = () => /Android|iPhone|iPad|Windows|Mac|CrOS|Linux/.exec(navigator.userAgent)?.[0] ?? ''

export function Passkeys({ username }: { username: string }) {
  const [list, setList] = useState<Passkey[] | null>(null)
  const [adding, setAdding] = useState(false)
  const action = useAction()
  const { busy, message, setMessage, run } = action
  const load = async () => setList(await api.passkeys())
  useLoad(load, action)
  const possible = passkeysPossible()
  return (
    <section>
      <h3>{t`Passkeys`}</h3>
      <p className="muted">{t`Log in with a fingerprint, your face or a PIN instead of the password. The password keeps working.`}</p>
      {!!list?.length && (
        <ul className="key-list">
          {list.map(k => (
            <li key={k.id}>
              <span><strong>{k.name}</strong><small className="muted">{k.host} · {k.used ? t`last used ${DATE.format(k.used)}` : t`never used`}</small></span>
              <button type="button" disabled={busy} aria-label={t`Remove ${k.name}`} onClick={() => { if (confirm(t`Remove the passkey “${k.name}”? You can then no longer log in with it. Delete it on the device too.`)) void run(async () => { await api.removePasskey(k.id); await load() }) }}>{t`Remove`}</button>
            </li>
          ))}
        </ul>
      )}
      {adding ? (
        <form className="ai-provider" onSubmit={e => {
          e.preventDefault()
          const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
          void run(async () => { await addPasskey(f.name!, f.password!); setAdding(false); await load(); return t`Added. Next time, choose “Log in with a passkey”.` })
        }}>
          <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
          <label>{t`Name`}<input name="name" required maxLength={60} defaultValue={thisDevice()} autoComplete="off" /></label>
          <label>{t`Current password`}<input type="password" name="password" required autoFocus autoComplete="current-password" /></label>
          <div className="setting-actions">
            <button className="primary" disabled={busy}>{t`Continue`}</button>
            <button type="button" disabled={busy} onClick={() => { setAdding(false); setMessage(null) }}>{t`Cancel`}</button>
          </div>
        </form>
      ) : possible ? <div className="setting-actions"><button type="button" onClick={() => { setAdding(true); setMessage(null) }}>{t`Add passkey`}</button></div>
        : <p>{t`This browser cannot make passkeys here. Topaz has to be opened over HTTPS and by its name, not an IP address.`}</p>}
      {message && <p className={message.error ? 'error' : 'muted'} role="status">{message.text}</p>}
    </section>
  )
}
