import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { checkMailServer, readMail } from '../src/mail.ts'
import { MockImap } from '../src/mock-imap.ts'

let imap: MockImap
let dataDir: string
let ctx: Awaited<ReturnType<typeof buildApp>>
let cookies: Record<string, string>
beforeEach(async () => {
  imap = new MockImap()
  await imap.listen()
  dataDir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  ctx = await buildApp({ dataDir, secureCookie: false, lockTools: [imap.address] })
  cookies = {}
  await call('POST', '/api/setup', { code: ctx.setupCode, username: 'sam', password: 'long enough pw' })
})
afterEach(async () => { await ctx.app.close(); await imap.close(); rmSync(dataDir, { recursive: true }) })
async function call(method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) {
  const res = await ctx.app.inject({ method, url, payload, cookies })
  for (const c of res.cookies) cookies[c.name] = c.value
  return { status: res.statusCode, body: /json/.test(String(res.headers['content-type'])) ? res.json() : res.rawPayload }
}
const account = (more: object = {}) => ({ host: '127.0.0.1', port: imap.port, username: imap.username, password: imap.password, folder: 'Topaz', as: 'task', ...more })
const simple = (subject: string, text = 'Text') => `From: Ana <ana@mail.example>\nSubject: ${subject}\n\n${text}`
const subjects = (b: { mails: { subject: string }[] }) => b.mails.map(m => m.subject)

it('hands out new mails once, and changes nothing in the mailbox', async () => {
  imap.put('Topaz', simple('Old one'))
  expect((await call('POST', '/api/mail-accounts/folders', account())).body).toEqual({ folders: ['INBOX', 'Topaz'] })
  expect((await call('POST', '/api/mail-accounts', account())).body).toEqual({ count: 1 })
  expect((await call('GET', '/api/mails')).body).toEqual({ accounts: 1, mails: [], failed: [] })
  imap.put('Topaz', simple('First')); imap.put('Topaz', simple('Second')); imap.put('INBOX', simple('Private'))
  // Another device has just looked, so the mailbox is left alone for a while. Unless the user wants to know it now.
  imap.asked = []
  expect([(await call('GET', '/api/mails')).body.mails, imap.asked]).toEqual([[], []])
  const old = Date.now
  Date.now = () => old() + 5 * 60_000
  try {
    const [one, two] = await Promise.all([call('GET', '/api/mails'), call('GET', '/api/mails')])
    expect([subjects(one.body), subjects(two.body)].sort()).toEqual([[], ['First', 'Second']].sort())
    const all = [...one.body.mails, ...two.body.mails]
    expect(all[0]).toMatchObject({ from: 'Ana', address: 'ana@mail.example', text: 'Text', as: 'task', files: [], cut: false })
    // It is opened for reading, and fetched without marking it as read.
    expect(imap.asked.filter(a => /SELECT|STORE|MOVE|EXPUNGE|APPEND|COPY|BODY\[/.test(a))).toEqual([])
    expect(imap.asked.some(a => a.startsWith('EXAMINE'))).toBe(true)
    // The second one is done first. If the server restarts now, the first one comes again.
    const last = () => ctx.store.connections<{ last: number }>(1, 'mail')[0]!.last
    await call('POST', '/api/mails/done', { account: all[1].account, uid: all[1].uid })
    expect(last()).toBe(1)
    await call('POST', '/api/mails/done', { account: all[0].account, uid: all[0].uid })
    expect(last()).toBe(3)
    expect((await call('GET', '/api/mails?fresh=1')).body.mails).toEqual([])
    // A device that never says that it is done.
    imap.put('Topaz', simple('Third'))
    Date.now = () => old() + 10 * 60_000
    expect(subjects((await call('GET', '/api/mails')).body)).toEqual(['Third'])
    expect((await call('GET', '/api/mails')).body.mails).toEqual([])
    Date.now = () => old() + 21 * 60_000
    expect(subjects((await call('GET', '/api/mails')).body)).toEqual(['Third'])
  } finally { Date.now = old }
})
it('takes what is there already if the user wants that, a few at a time, with files', async () => {
  for (let i = 1; i <= 6; i++) imap.put('Topaz', simple('Mail ' + i))
  imap.put('Topaz', `From: b@mail.example\nSubject: File\nMIME-Version: 1.0\nContent-Type: multipart/mixed; boundary=x\n\n--x\nContent-Type: text/html\n\n<p>Hi</p>\n--x\nContent-Type: application/pdf; name="../a.pdf"\nContent-Disposition: attachment; filename="../a.pdf"\nContent-Transfer-Encoding: base64\n\nJVBERg==\n--x--`)
  await call('POST', '/api/mail-accounts', account({ all: true, as: 'x' }))
  const seen: string[] = []
  for (let i = 0; i < 3; i++) {
    const { body } = await call('GET', '/api/mails')
    for (const m of body.mails) {
      seen.push(m.subject)
      expect(m.as).toBe('note')
      if (m.files.length) {
        expect([m.files, m.html, m.text]).toEqual([[{ name: '..-a.pdf', type: 'application/pdf', size: 4 }], '<p>Hi</p>', null])
        const file = await ctx.app.inject({ url: `/api/mails/file?account=${m.account}&uid=${m.uid}&n=0`, cookies })
        expect([file.body, file.headers['content-type'], file.headers['content-disposition']]).toEqual(['%PDF', 'application/octet-stream', 'attachment'])
      }
      await call('POST', '/api/mails/done', { account: m.account, uid: m.uid })
    }
  }
  expect(seen).toEqual(['Mail 1', 'Mail 2', 'Mail 3', 'Mail 4', 'Mail 5', 'Mail 6', 'File'])
  // A folder that was made anew counts its mails from the start again.
  imap.folders.set('Topaz', { validity: 8, next: 1, mails: new Map() })
  imap.put('Topaz', simple('Who knows'))
  const old = Date.now
  Date.now = () => old() + 6000
  try { expect((await call('GET', '/api/mails?fresh=1')).body.mails).toEqual([]) } finally { Date.now = old }
  expect(ctx.store.connections(1, 'mail')[0]).toMatchObject({ last: 1, validity: '8' })
})
it('says what is wrong, and keeps the password to itself', async () => {
  const error = async (more: object) => (await call('POST', '/api/mail-accounts', account(more))).body.error
  expect(await error({ password: 'wrong' })).toBe('The mail server refused the user name or the password')
  expect(await error({ folder: 'Nope' })).toBe('This mail folder does not exist')
  expect(await error({ password: '' })).toBe('User name or password is missing')
  expect(await error({ port: 1 })).toBe('Development mode only uses made-up servers')
  expect(await error({})).toBeUndefined()
  const list = await call('GET', '/api/mail-accounts')
  expect([list.body.length, JSON.stringify(list.body).includes(imap.password), readFileSync(join(dataDir, 'topaz.db')).includes(imap.password)]).toEqual([1, false, false])
  await imap.close()
  expect((await call('GET', '/api/mails')).body.failed).toEqual([{ name: imap.username, error: 'The mail server could not be reached' }])
  await imap.listen()
  await call('DELETE', `/api/mail-accounts?id=${list.body[0].id}`)
  expect((await call('GET', '/api/mails')).body.accounts).toBe(0)
  for (const url of ['/api/mails', '/api/mail-accounts', '/api/mails/file?account=1&uid=1&n=0']) expect((await ctx.app.inject({ url })).statusCode).toBe(401)
})
it('never sends the password without encryption', async () => {
  const real = await buildApp({ dataDir: join(dataDir, 'b'), secureCookie: false })
  try {
    const setup = await real.app.inject({ method: 'POST', url: '/api/setup', payload: { code: real.setupCode, username: 'sam', password: 'long enough pw' } })
    const res = await real.app.inject({ method: 'POST', url: '/api/mail-accounts/folders', cookies: Object.fromEntries(setup.cookies.map(c => [c.name, c.value])), payload: account() })
    expect([res.statusCode, res.json().error, imap.asked]).toEqual([400, 'The mail server could not be reached', []])
  } finally { await real.app.close() }
})
it('reads addresses and mails as people and programs write them', async () => {
  const at = (host: string, port?: number) => { const s = checkMailServer({ host, port, username: 'a', password: 'b' }); return `${s.host}:${s.port}` }
  expect([at('imap.example.com'), at('imaps://imap.example.com/'), at('imap.example.com:143'), at('mail', 1993)]).toEqual(['imap.example.com:993', 'imap.example.com:993', 'imap.example.com:143', 'mail:1993'])
  for (const bad of ['', 'a b', 'http://x', 'x/y', 'x:99999']) expect(() => at(bad)).toThrow()
  const m = await readMail(1, Buffer.from('From: =?utf-8?B?SsO8cmc=?= <j@mail.example>\r\nSubject: =?utf-8?Q?Pr=C3=BCfung?=\r\n =?utf-8?Q?_morgen?=\r\nDate: Sat, 26 Dec 2026 10:00:00 +0100\r\nContent-Type: text/plain; charset=iso-8859-1\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\nGr=FCsse'), false)
  expect(m).toMatchObject({ from: 'Jürg', subject: 'Prüfung morgen', date: '2026-12-26T09:00:00.000Z', text: 'Grüsse' })
  expect(await readMail(2, Buffer.from('Nothing'), false)).toMatchObject({ subject: '', from: '', date: null })
})
