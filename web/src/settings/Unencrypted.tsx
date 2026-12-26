import { t } from '../i18n.ts'

/** Next to the address of a server that gets a password. On the same machine it does not matter. */
export function Unencrypted({ url }: { url: string }) {
  if (!/^\s*http:\/\//i.test(url) || /^\s*http:\/\/(localhost|127\.\d+\.\d+\.\d+|\[::1\])([:/]|$)/i.test(url)) return null
  return <small className="error">{t`Without https, others in the network can read your password and your notes on the way.`}</small>
}
