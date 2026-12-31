import type { BackupStatus } from '../api.ts'
import { locale, t, translateMessage } from '../i18n.ts'
import { settings } from './store.ts'

export const TIME = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' })
/** After this long without a backup, something is wrong: there is one each night. */
export const TOO_OLD = 48 * 3600_000

/** What to warn about, or null if all is well or not decided yet. */
export function backupWarning(b: BackupStatus, now = Date.now()): string | null {
  if (!b.on || settings.get().backup === 'off') return null
  const why = b.problem ? ' ' + translateMessage(b.problem) + '.' : ''
  if (!b.last) return b.problem ? t`There is no backup of your notes yet.` + why : null
  if (now - b.last.at > TOO_OLD) return t`The last backup is from ${TIME.format(b.last.at)}.` + why
  const o = b.offsite
  if (o?.whole === null) return t`There are several accounts now, so the encrypted copy only has your notes. A new server cannot be started from it. Choose what it should contain.`
  // One day more than agreed, because each hour there is another try.
  if (!o?.problem || (o.last && now - o.last.at < (o.every + 1) * 24 * 3600_000)) return null
  return (o.last ? t`The last encrypted copy of the backup is from ${TIME.format(o.last.at)}.` : t`There is no encrypted copy of the backup yet.`) + ' ' + translateMessage(o.problem) + '.'
}
