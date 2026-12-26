/** Leads to files in the web pages of Nextcloud, where an office program such as OnlyOffice can change them. */
import { DavError, type WebDav } from './webdav.ts'

/** Where people open Nextcloud in the browser, or null if the vault is somewhere else. */
export function nextcloudHome(vaultUrl: string, wanted: unknown): string | null {
  const own = /^(https?:\/\/.*?)\/remote\.php\//.exec(vaultUrl)?.[1]
  if (!own) return null
  // This server may know Nextcloud by an address that only works in its own network.
  if (typeof wanted === 'string' && wanted.trim()) {
    try {
      const u = new URL(wanted.trim())
      if (/^https?:$/.test(u.protocol) && !u.username && !u.password) return u.origin + u.pathname.replace(/(?:\/index\.php.*|\/+)$/, '')
    } catch { /* not an address */ }
  }
  return own
}
const BODY = '<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:prop><oc:fileid/></d:prop></d:propfind>'
/** The address that opens a file, with the program that is set for it in Nextcloud. */
export async function nextcloudLink(dav: WebDav, home: string, path: string): Promise<string> {
  const res = await dav.request('PROPFIND', path, { headers: { Depth: '0', 'Content-Type': 'application/xml' }, body: BODY })
  const id = /<(?:[\w.-]+:)?fileid>\s*(\d+)\s*</.exec(await res.text())?.[1]
  if (!id) throw new DavError(502, 'Nextcloud did not say which file this is')
  return `${home}/index.php/f/${id}`
}
