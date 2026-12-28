import { t } from './i18n.ts'

/**
 * What went wrong, in words that help. Messages of Topaz are such words already. Those of the browser are in English and only
 * make sense to programmers, so they go into its console.
 */
export function problemOf(e: unknown): string {
  const browser = typeof DOMException !== 'undefined' && e instanceof DOMException
  if (!browser && !(e instanceof Error)) return t`That did not work. Try again.`
  const technical = e instanceof TypeError || e instanceof RangeError || e instanceof ReferenceError || e instanceof SyntaxError
  if (!technical && !browser) return e.message
  console.error(e)
  if (e.name === 'QuotaExceededError') return t`This device has no room left. Delete something you no longer need, then try again.`
  if (e.name === 'NotAllowedError' || e.name === 'SecurityError') return t`The browser does not allow this. Allow it in the settings of the browser for this page, then try again.`
  if (e.name === 'NotFoundError') return t`Nothing was found. Check whether the device or the file is there, then try again.`
  return t`That did not work. Try again. If it keeps happening, load Topaz again.`
}
