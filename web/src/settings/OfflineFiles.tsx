import { useSyncExternalStore } from 'react'
import { allFolders } from '../files.ts'
import { locale, t } from '../i18n.ts'
import { OfflineFiles } from '../offlineFiles.ts'
import type { Vault } from '../vault.ts'

const NUMBER = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })
const order = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
export const fileSize = (bytes: number) => (bytes < 1e5 ? `${Math.ceil(bytes / 1e3)} KB` : `${NUMBER.format(bytes / 1e6)} MB`)

/** Which folders are kept with their images, PDFs and other files. Notes always are. */
export function OfflinePart({ vault, files }: { vault: Vault; files: OfflineFiles }) {
  const s = useSyncExternalStore(files.subscribe, () => files.state)
  const { folders } = files
  const all = allFolders(vault).filter(f => !files.has(f)).sort(order.compare)
  return (
    <section>
      <h3>{t`Files without a connection`}</h3>
      <p className="muted">{t`Notes are always on this device. Images, PDFs and other files are loaded when you open them, except for the folders you choose here: their files are fetched in advance.`} {t`Only on this device.`}</p>
      {!OfflineFiles.possible() ? <p className="muted">{t`This only works in the installed app or over HTTPS.`}</p> : (
        <>
          {folders.length > 0 && (
            <ul className="offline-folders">
              {folders.map(f => <li key={f}><span>{f ? f.replaceAll('/', ' / ') : t`The whole vault`}</span><button aria-label={f ? t`Do not keep the files of “${f}”` : t`Do not keep all files`} onClick={() => void files.toggle(f, vault)}>{t`Remove`}</button></li>)}
            </ul>
          )}
          {folders.length > 0 && (
            <p role="status" className={s.problem ? 'error' : 'muted'}>
              {s.problem === 'space' ? t`There is not enough space on this device. ${s.done} of ${s.total} files are here.`
                : s.problem ? t`${s.done} of ${s.total} files are here. The rest follows with the next sync.`
                : s.done < s.total ? t`Fetching: ${s.done} of ${s.total} files` : s.total ? t`All ${s.total} files are here, ${fileSize(s.bytes)}.` : t`There are no files in it yet.`}
            </p>
          )}
          {!folders.includes('') && (
            <select aria-label={t`Add a folder`} value="" onChange={e => void files.toggle(e.target.value === '/' ? '' : e.target.value, vault)}>
              <option value="" disabled>{t`Add a folder…`}</option>
              <option value="/">{t`The whole vault`}</option>
              {all.map(f => <option key={f} value={f}>{f.replaceAll('/', ' / ')}</option>)}
            </select>
          )}
        </>
      )}
    </section>
  )
}
