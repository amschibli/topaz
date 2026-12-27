import { useEffect, useRef, useState } from 'react'
import { api, type BackupStatus } from '../api.ts'
import { locale, notesText, t, translateMessage } from '../i18n.ts'
import { when } from '../when.ts'
import { TIME, TOO_OLD } from './backupWarning.ts'
import { Offsite } from './Offsite.tsx'
import { settings } from './store.ts'
import { useAction, useLoad } from './useAction.ts'

const NUMBER = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })
export function Backup({ username, local }: { username: string; /** The notes are on this server, too. */ local: boolean }) {
  const [b, setB] = useState<BackupStatus | null>(null)
  const action = useAction()
  const { busy, message, run } = action
  const gone = useRef(false)
  useLoad(async () => setB(await api.backup()), action)
  useEffect(() => { gone.current = false; return () => { gone.current = true } }, [])
  // Turned off for this server.
  if (b && !b.on) return <section><p className="muted">{t`Nightly backups are turned off on the server (TOPAZ_BACKUP_KEEP).`}</p></section>
  const start = () => run(async () => {
    await settings.sync()
    let s = await api.startBackup()
    while ((s.running || s.offsite?.running) && !gone.current) { setB(s); await new Promise(r => setTimeout(r, 1000)); s = await api.backup() }
    setB(s)
    const problem = s.problem ?? s.offsite?.problem
    if (problem) throw new Error(translateMessage(problem))
    return t`Done, and read back without a mistake.`
  })
  return (
    <section>
      {b && (
        <dl className="facts">
          <dt>{t`Last backup`}</dt><dd>{b.last ? `${when(b.last.at)} · ${notesText(b.last.notes)}${b.last.others ? ` · ${t`${b.last.others} other files`}` : ''} · ${NUMBER.format(b.last.bytes / 2 ** 20)} MB` : t`None yet`}</dd>
          {b.kept > 1 && <><dt>{t`Kept`}</dt><dd>{t`${b.kept} days`}</dd></>}
          {b.problem && !message && <><dt>{t`Problem`}</dt><dd className="error">{translateMessage(b.problem)}</dd></>}
        </dl>
      )}
      <div className="setting-actions"><button type="button" disabled={busy || !b} onClick={() => void start()}>{busy ? t`Making a backup…` : t`Back up now`}</button></div>
      {message && <p className={message.error ? 'error' : 'muted'} role="status">{message.text}</p>}
      {b && <Offsite status={b} local={local} username={username} onStatus={setB} onSaved={() => void start()} busy={busy} />}
    </section>
  )
}
