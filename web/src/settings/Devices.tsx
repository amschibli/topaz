import { useState } from 'react'
import { api, type Login } from '../api.ts'
import { t } from '../i18n.ts'
import { when } from '../when.ts'
import { useAction, useLoad } from './useAction.ts'

export const deviceName = (l: Pick<Login, 'device'>) => l.device || t`Unknown device`

/** Where someone is logged in, each with a button to end it. */
export function Devices() {
  const [list, setList] = useState<Login[] | null>(null)
  const action = useAction()
  const { busy, message, run } = action
  const load = async () => setList(await api.logins())
  useLoad(load, action)
  const others = list?.filter(l => !l.here).length ?? 0
  const known = !!list?.find(l => l.here)?.known
  return (
    <section aria-label={t`Devices`}>
      <h3>{t`Devices`}</h3>
      <p className="muted">{t`You are logged in on these devices. After a new login, Topaz tells your other devices, at once if reminders are on there.`}</p>
      {list && (
        <ul className="key-list">
          {[...list].sort((a, b) => Number(b.here) - Number(a.here)).map(l => (
            <li key={l.id}>
              <span>
                <strong>{deviceName(l)}{l.here && <em> {t`this device`}</em>}</strong>
                <small className="muted">{[l.here || !l.seen ? '' : t`last used ${when(l.seen)}`, l.address && t`from ${l.address}`, l.created && (l.how === 'passkey' ? t`logged in with a passkey ${when(l.created)}` : t`logged in ${when(l.created)}`)].filter(Boolean).join(' · ')}</small>
                {!l.known && !l.here && <small className="error">{t`New. Was this you?`} {known && <button type="button" className="link" disabled={busy} onClick={() => void run(async () => { await api.knowLogin(l.id); await load() })}>{t`Yes`}</button>}</small>}
                {!l.known && l.here && others > 0 && <small className="muted">{t`Not confirmed yet. Do that here on a device you have used for longer.`}</small>}
              </span>
              {!l.here && <button type="button" disabled={busy} aria-label={t`Log out ${deviceName(l)}`} onClick={() => void run(async () => { await api.endLogin(l.id); await load(); return t`${deviceName(l)} is logged out.` })}>{t`Log out`}</button>}
            </li>
          ))}
        </ul>
      )}
      {others > 1 && <div className="setting-actions"><button type="button" disabled={busy} onClick={() => void run(async () => { await api.logoutOthers(); await load(); return t`All other devices are logged out.` })}>{t`Log out all other devices`}</button></div>}
      {message && <p className={message.error ? 'error' : 'muted'} role="status">{message.text}</p>}
    </section>
  )
}
