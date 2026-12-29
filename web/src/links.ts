import { t } from './i18n.ts'

export * from '../../shared/links.ts'

/** Checks a name typed by the user. Returns the problem, or null. */
/** Whether the notes are on the disk of the server, and not in Nextcloud or on WebDAV. */
export const isLocal = (vaultUrl: string) => vaultUrl.startsWith('local://')
export function pathProblem(path: string): string | null {
  if (/[\\:*?"<>|#^[\]\x00-\x1f]/.test(path)) return t`Names cannot contain \\ : * ? " < > | # ^ [ ]`
  if (path.split('/').some(s => s.trim() === '' || s.startsWith('.'))) return t`Names cannot be empty or start with a dot`
  return null
}

/** A title without what no file name may have. */
export const fileName = (title: string) => title.replace(/[\\/:*?"<>|]+/g, '-')
