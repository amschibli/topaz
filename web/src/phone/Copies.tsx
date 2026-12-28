import { useEffect, useState } from 'react'
import { locale, notesText, t } from '../i18n.ts'
import { useAction } from '../settings/useAction.ts'
import type { Vault } from '../vault.ts'
import { when } from '../when.ts'
import { copyPlace, KEEP, makeCopy, readState, startAgain } from './copies.ts'

const NUMBER = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })
/** Where the app for Android puts its daily copies. */
export function Copies({ vault }: { vault: Vault }) {
  const place = copyPlace()!
  const [folder, setFolder] = useState<Awaited<ReturnType<typeof place.folder>>>()
  const { busy, message, run } = useAction()
  useEffect(() => { void place.folder().then(setFolder, () => setFolder(null)) }, [place])
  const copy = async () => { await makeCopy(vault, true); return t`The copy is written.` }
  const choose = () => run(async () => {
    const chosen = await place.choose()
    if (!chosen) return
    setFolder(chosen)
    startAgain()
    return copy()
  })
  const { copies: [last], problem } = readState()
  return (
    <section>
      <h3>{t`Daily copy`}</h3>
      {folder === null && <p className="notice-text"><b>{t`The notes are only in this app.`}</b> {t`Whoever deletes the app also deletes the notes. Choose a folder, and Topaz puts a copy of everything there every day.`}</p>}
      {folder && (
        <dl className="facts">
          <dt>{t`Folder`}</dt><dd className={folder.ok ? '' : 'error'}>{folder.ok ? folder.name : t`Topaz can no longer write into the folder “${folder.name}”. Choose it again.`}</dd>
          <dt>{t`Last copy`}</dt><dd>{last ? `${when(last.at)} · ${notesText(last.notes)} · ${last.bytes < 2 ** 20 ? `${Math.ceil(last.bytes / 1024)} KB` : `${NUMBER.format(last.bytes / 2 ** 20)} MB`}` : t`None yet`}</dd>
          {problem && folder.ok && !message && <><dt>{t`Problem`}</dt><dd className="error">{problem.text}</dd></>}
        </dl>
      )}
      {folder !== undefined && <div className="setting-actions">
        <button type="button" className={folder === null ? 'primary' : ''} disabled={busy} onClick={() => void choose()}>{folder ? t`Another folder…` : t`Choose a folder…`}</button>
        {folder && <button type="button" disabled={busy || !folder.ok} onClick={() => void run(copy)}>{busy ? t`Writing the copy…` : t`Copy now`}</button>}
        {folder && <button type="button" disabled={busy} onClick={() => void run(async () => { await place.forget(); startAgain(); setFolder(null) })}>{t`No more copies`}</button>}
      </div>}
      {message && <p className={message.error ? 'error' : 'muted'} role={message.error ? 'alert' : 'status'}>{message.text}</p>}
      <p className="muted">{t`Topaz writes a ZIP file while it is open, if something has changed, and keeps the last ${KEEP}. Android does not allow “Downloads” itself, so choose “Documents” or a new folder. If the device gets lost, so does that folder: an SD card or a folder that another app takes to your computer or cloud is safer.`}</p>
    </section>
  )
}
