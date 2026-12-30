/**
 * Mails that lie in one folder of a mailbox and become notes. The mailbox is opened for reading only, so nothing in it changes.
 * Which mails are new follows from their number, which only ever grows within a folder.
 */
import { OutsideError } from './outside.ts'

export interface MailServer { host: string; port: number; username: string; password: string }
export interface MailAccount extends MailServer { name: string; folder: string; as: 'note' | 'task'; /** The number of the last mail that is in the notes. */ last: number; /** Another one means that the numbers began anew. */ validity: string }
export interface MailFile { name: string; type: string; data: Buffer }
export interface Mail { uid: number; subject: string; from: string; address: string; date: string | null; text: string | null; html: string | null; files: MailFile[]; /** Too large, so only its beginning is here. */ cut: boolean }

const MAX_MAIL = 40 * 1024 * 1024
const MAX_TEXT = 300_000
const AT_ONCE = 5

export function checkMailServer(v: { host?: unknown; port?: unknown; username?: unknown; password?: unknown }): MailServer {
  const host = String(v.host ?? '').trim().replace(/^imaps?:\/\//i, '').replace(/\/+$/, '')
  const [, name, at] = /^([a-z\d][a-z\d.-]*|\[[a-f\d:]+\])(?::(\d+))?$/i.exec(host) ?? []
  const port = Number(at ?? (v.port || 993))
  if (!name || name.length > 255 || !Number.isInteger(port) || port < 1 || port > 65535) throw new OutsideError('The address of the mail server is invalid')
  const username = String(v.username ?? '').trim()
  const password = String(v.password ?? '')
  if (!username || !password || username.length > 300 || password.length > 1000) throw new OutsideError('User name or password is missing')
  return { host: name, port, username, password }
}

/** Always encrypted. Only the made-up mailbox of the development server and the tests is not. */
async function open<T>(server: MailServer, only: string[] | undefined, fn: (client: import('imapflow').ImapFlow) => Promise<T>): Promise<T> {
  const address = `imap://${server.host}:${server.port}`
  if (only && !only.includes(address)) throw new OutsideError('Development mode only uses made-up servers')
  const { ImapFlow } = await import('imapflow')
  const client = new ImapFlow({
    host: server.host.replace(/^\[|\]$/g, ''), port: server.port, auth: { user: server.username, pass: server.password }, logger: false, disableAutoIdle: true, clientInfo: { name: 'Topaz' },
    ...(only ? { secure: false, doSTARTTLS: false } : server.port === 143 ? { secure: false, doSTARTTLS: true } : { secure: true }),
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 30_000, maxLiteralSize: MAX_MAIL + 1024 * 1024,
  })
  // Without a listener, a broken connection would end the whole server.
  client.on('error', () => {})
  try {
    try { await client.connect() } catch (e) {
      const x = e as { authenticationFailed?: boolean; code?: string }
      if (x.authenticationFailed) throw new OutsideError('The mail server refused the user name or the password')
      throw new OutsideError(/CERT|SELF_SIGNED|ALTNAME/i.test(String(x.code)) ? 'The certificate of the mail server is not valid' : 'The mail server could not be reached')
    }
    return await fn(client)
  } catch (e) {
    if (e instanceof OutsideError) throw e
    throw new OutsideError('The mail server did not answer as expected')
  } finally {
    // A server that does not say goodbye must not hold anything up.
    await Promise.race([client.logout().catch(() => {}), new Promise(done => setTimeout(done, 2000).unref())])
    client.close()
  }
}

/** The folders of the mailbox, with the number of mails in them. */
export const mailFolders = (server: MailServer, only?: string[]) => open(server, only, async client =>
  (await client.list()).filter(f => !f.flags.has('\\Noselect') && !f.flags.has('\\NonExistent')).map(f => f.path).slice(0, 500))

/** Where the folder stands now: from here on, mails are new. */
export const mailStart = (server: MailServer, folder: string, only?: string[]) => open(server, only, async client => {
  const s = await client.status(folder, { uidNext: true, uidValidity: true, messages: true }).catch(() => false as const)
  if (!s || !s.uidNext) throw new OutsideError('This mail folder does not exist')
  return { last: s.uidNext - 1, validity: String(s.uidValidity), count: s.messages ?? 0 }
})

const one = (s: unknown, max: number) => String(s ?? '').replace(/[\s\x00-\x1f\x7f]+/g, ' ').trim().slice(0, max)
export async function readMail(uid: number, source: Buffer, cut: boolean): Promise<Mail> {
  const { default: PostalMime } = await import('postal-mime')
  const m = await PostalMime.parse(source, { attachmentEncoding: 'arraybuffer' })
  const from = m.from && 'address' in m.from ? m.from : undefined
  const at = m.date ? new Date(m.date) : null
  const text = m.text?.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').trim()
  return {
    uid, subject: one(m.subject, 300), from: one(from?.name || from?.address, 200), address: one(from?.address, 300), date: at && !Number.isNaN(at.getTime()) ? at.toISOString() : null,
    text: text ? text.slice(0, MAX_TEXT) : null, html: !text && m.html ? m.html.slice(0, 2 * MAX_TEXT) : null, cut,
    // Pictures that belong to the design of the mail are mostly logos.
    files: cut ? [] : m.attachments.filter(a => !(a.related && a.mimeType.startsWith('image/')) && typeof a.content !== 'string').slice(0, 30)
      .map((a, i) => ({ name: one(a.filename, 150).replace(/[/\\:*?"<>|]/g, '-').replace(/^\.+/, '') || `file ${i + 1}`, type: one(a.mimeType, 100), data: Buffer.from(a.content as ArrayBuffer) })),
  }
}

/** The next mails after the last one that is in the notes, the oldest first. */
export const newMails = (a: MailAccount, only?: string[]) => open(a, only, async client => {
  const lock = await client.getMailboxLock(a.folder, { readOnly: true }).catch(() => { throw new OutsideError('This mail folder does not exist') })
  try {
    const box = client.mailbox as { uidNext: number; uidValidity: bigint }
    // The folder was made anew, so nobody knows which mails were there before.
    if (String(box.uidValidity) !== a.validity) return { mails: [], restart: { last: box.uidNext - 1, validity: String(box.uidValidity) } }
    // The star also stands for the last mail if there are no newer ones.
    const uids = ((await client.search({ uid: `${a.last + 1}:*` }, { uid: true })) || []).filter(u => u > a.last).sort((x, y) => x - y).slice(0, AT_ONCE)
    const mails: Mail[] = []
    let size = 0
    for (const uid of uids) {
      // They wait in memory, so large ones come one after the other.
      if (size > MAX_MAIL / 2) break
      const about = await client.fetchOne(String(uid), { uid: true, size: true }, { uid: true })
      if (!about) continue
      const cut = (about.size ?? 0) > MAX_MAIL
      const got = await client.fetchOne(String(uid), { uid: true, source: cut ? { maxLength: 200_000 } : true }, { uid: true })
      if (got && got.source) { size += got.source.length; mails.push(await readMail(uid, got.source, cut)) }
    }
    return { mails, restart: null }
  } finally { lock.release() }
})
