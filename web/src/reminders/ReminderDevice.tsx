import { useEffect, useState } from 'react'
import { api } from '../api.ts'
import { t } from '../i18n.ts'
import { desktop } from '../desktop.ts'
import { pushRegistration, refreshPush, turnOff, turnOn, usePush } from './push.ts'

export function ReminderDevice({ dbName }: { dbName: string }) {
  const push = usePush()
  const [possible, setPossible] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null)
  const run = async (fn: () => Promise<string>) => {
    setBusy(true)
    setMessage(null)
    try { setMessage({ text: await fn() }) } catch (e) { setMessage({ text: e instanceof Error ? e.message : t`Something went wrong`, error: true }) } finally { setBusy(false) }
  }
  useEffect(() => {
    void pushRegistration().then(r => setPossible(!!desktop || !!r))
    refreshPush().catch(e => setMessage({ text: (e as Error).message, error: true }))
  }, [])
  return (
    <section>
      <h3>{t`This device`}</h3>
      <p className="muted">{desktop ? t`Reminders arrive as notifications while Topaz is open.` : t`Reminders arrive as notifications, also when Topaz is closed. They go through the push service of your browser, encrypted, so it cannot read them.`}</p>
      {possible === false && <p>{t`This browser cannot get reminders here. Topaz has to be opened over HTTPS, and on an iPhone it has to be on the home screen.`}</p>}
      {possible && push && (
        <div className="setting-actions">
          {push.on ? (
            <>
              <button type="button" disabled={busy} onClick={() => void run(async () => { await api.testReminder({ tag: 'test', title: 'Topaz', body: t`Reminders work on this device.`, url: '#learn' }); return t`Sent. It should arrive in a few seconds.` })}>{t`Send a test`}</button>
              {!desktop && <button type="button" disabled={busy} onClick={() => void run(async () => { await turnOff(dbName); return t`This device gets no more reminders.` })}>{t`Turn off on this device`}</button>}
            </>
          ) : <button type="button" className="primary" disabled={busy} onClick={() => void run(async () => { await turnOn(dbName); return t`This device gets reminders now.` })}>{t`Turn on on this device`}</button>}
        </div>
      )}
      {message && <p className={message.error ? 'error' : 'muted'} role="status">{message.text}</p>}
    </section>
  )
}
