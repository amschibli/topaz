/** What the user has connected besides the vault: a grammar server, issues, mail and own tools. */
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { checkGrammar, checkPieces, grammarHome, lookAtGrammar } from './grammar.ts'
import { assignedIssues, issueHome, SERVICES, type Issue, type IssueAccount } from './issues.ts'
import { checkMailServer, mailFolders, mailStart, newMails, type Mail, type MailAccount } from './mail.ts'
import { OutsideError } from './outside.ts'
import { ownToolRoutes } from './ownTools.ts'
import { pluginRoutes } from './plugins.ts'
import type { Store } from './store.ts'

const ISSUES_MS = 5 * 60_000
/** A mailbox is asked at most this often, no matter how many devices there are. */
const MAIL_MS = 4 * 60_000
/** So long a device may take to put a mail into the notes. */
const LEASE_MS = 10 * 60_000
const MANY = 20
const word = (v: unknown, name: string, max = 500): string => {
  const s = typeof v === 'string' ? v.trim() : ''
  if (!s || s.length > max) throw new OutsideError(`${name} is missing or invalid`)
  return s
}

export function connectedRoutes(app: FastifyInstance, { store, userOf, only }: { store: Store; userOf: (req: FastifyRequest) => number; only?: string[] }) {
  ownToolRoutes(app, { store, userOf, only })
  pluginRoutes(app, { store, userOf })

  // ---- Grammar ----
  const home = (user: number) => {
    const url = store.getPreferences(user).grammarUrl
    if (typeof url !== 'string' || !url.trim()) throw new OutsideError('No grammar server is set up yet')
    return grammarHome(url, only)
  }
  app.post<{ Body: Record<string, unknown> | null }>('/api/grammar', { bodyLimit: 512 * 1024 }, async req => {
    const pieces = checkPieces(req.body?.pieces)
    if (!pieces) throw new OutsideError('This text is too long for the grammar server')
    const { language, variants, picky, mother } = req.body ?? {}
    return checkGrammar(home(userOf(req)), pieces, { language, variants, picky, mother })
  })
  app.get('/api/grammar', async req => ({ languages: await lookAtGrammar(home(userOf(req))) }))

  // ---- Issues ----
  const seen = new Map<number, { at: number; issues: Issue[] }>()
  const strict = { config: { rateLimit: { max: 20, timeWindow: '5 minutes' } } }
  app.get('/api/issue-accounts', async req => store.connections<IssueAccount>(userOf(req), 'issues').map(({ id, service, name, url }) => ({ id, service, name, url })))
  app.post<{ Body: Record<string, unknown> | null }>('/api/issue-accounts', strict, async req => {
    const user = userOf(req)
    const service = SERVICES.find(s => s === req.body?.service)
    if (!service) throw new OutsideError('The settings are invalid')
    if (store.connections(user, 'issues').length >= MANY) throw new OutsideError('There are too many connections')
    const url = issueHome(service, String(req.body?.url ?? '').slice(0, 2000), only)
    const account = { service, url, name: word(req.body?.name || new URL(url).host, 'Name', 60), token: word(req.body?.token, 'Token', 1000) }
    // The host stands in the name while it is tried, as the user may not have given one.
    const issues = await assignedIssues(account)
    const id = store.saveConnection(user, 'issues', account)
    seen.set(id, { at: Date.now(), issues })
    return { count: issues.length }
  })
  app.delete<{ Querystring: { id?: string } }>('/api/issue-accounts', async req => {
    const id = Number(req.query.id) || 0
    if (store.connections(userOf(req), 'issues').some(a => a.id === id)) { store.removeConnection(userOf(req), 'issues', id); seen.delete(id) }
    return { ok: true }
  })
  /** Asked at most every five minutes, unless the user wants to know it now. */
  app.get<{ Querystring: { fresh?: string } }>('/api/issues', async req => {
    const accounts = store.connections<IssueAccount>(userOf(req), 'issues')
    const failed: string[] = []
    const lists = await Promise.all(accounts.map(async a => {
      const old = seen.get(a.id)
      if (old && Date.now() - old.at < (req.query.fresh ? 10_000 : ISSUES_MS)) return old.issues.map(i => ({ ...i, account: a.name }))
      try {
        const issues = await assignedIssues({ ...a, url: issueHome(a.service, a.url, only) })
        seen.set(a.id, { at: Date.now(), issues })
        return issues.map(i => ({ ...i, account: a.name }))
      } catch (e) {
        failed.push(e instanceof OutsideError ? e.message : `${a.name} could not be reached`)
        return (old?.issues ?? []).map(i => ({ ...i, account: a.name }))
      }
    }))
    return { accounts: accounts.length, issues: lists.flat(), failed }
  })

  // ---- Mails that become notes ----
  /** Mails that wait here until a device has put them into the notes. Only one device gets each. */
  const mails = new Map<number, { at: number; fetched: number; waiting: Map<number, { mail: Mail; given: number }>; top: number }>()
  /** One look at a mailbox at a time, or two devices would get the same mail. */
  const looking = new Map<number, Promise<unknown>>()
  const pruneCaches = (now = Date.now()) => {
    for (const [id, x] of seen) if (now - x.at > 6 * ISSUES_MS) seen.delete(id)
    for (const [id, box] of mails) if (now - box.fetched > 6 * LEASE_MS && !looking.has(id)) mails.delete(id)
  }
  app.get('/api/mail-accounts', async req => store.connections<MailAccount>(userOf(req), 'mail').map(({ id, name, host, username, folder, as }) => ({ id, name, host, username, folder, as })))
  app.post<{ Body: Record<string, unknown> | null }>('/api/mail-accounts/folders', strict, async req => ({ folders: await mailFolders(checkMailServer(req.body ?? {}), only) }))
  app.post<{ Body: Record<string, unknown> | null }>('/api/mail-accounts', strict, async req => {
    const user = userOf(req)
    const server = checkMailServer(req.body ?? {})
    if (store.connections(user, 'mail').length >= MANY) throw new OutsideError('There are too many connections')
    const folder = word(req.body?.folder, 'Folder')
    const start = await mailStart(server, folder, only)
    store.saveConnection(user, 'mail', {
      ...server, name: word(req.body?.name || server.username, 'Name', 60), folder, as: req.body?.as === 'task' ? 'task' : 'note', last: req.body?.all === true ? 0 : start.last, validity: start.validity,
    } satisfies MailAccount)
    return { count: start.count }
  })
  app.delete<{ Querystring: { id?: string } }>('/api/mail-accounts', async req => {
    const id = Number(req.query.id) || 0
    if (store.connections(userOf(req), 'mail').some(a => a.id === id)) { store.removeConnection(userOf(req), 'mail', id); mails.delete(id) }
    return { ok: true }
  })
  app.get<{ Querystring: { fresh?: string } }>('/api/mails', async req => {
    pruneCaches()
    const accounts = store.connections<MailAccount>(userOf(req), 'mail')
    const failed: { name: string; error: string }[] = []
    const lists = await Promise.all(accounts.map(async a => {
      const look = async () => {
        let box = mails.get(a.id)
        if (!box) mails.set(a.id, box = { at: 0, fetched: Date.now(), waiting: new Map(), top: 0 })
        if (!box.waiting.size && Date.now() - box.at >= (req.query.fresh ? 5000 : MAIL_MS)) {
          box.at = Date.now()
          box.fetched = box.at
          try {
            const now = store.connections<MailAccount>(userOf(req), 'mail').find(x => x.id === a.id)
            if (!now) return []
            const { mails: found, restart } = await newMails(now, only)
            if (restart) { const { id, ...rest } = now; store.saveConnection(userOf(req), 'mail', { ...rest, ...restart }, id) }
            for (const mail of found) { box.waiting.set(mail.uid, { mail, given: 0 }); box.top = Math.max(box.top, mail.uid) }
            // There may be more of them. They are asked for as soon as these are done.
            if (found.length) box.at = 0
          } catch (e) { failed.push({ name: a.name, error: e instanceof OutsideError ? e.message : 'The mail server did not answer as expected' }) }
        }
        return [...box.waiting.values()].filter(w => Date.now() - w.given > LEASE_MS).map(w => {
          w.given = Date.now()
          const { files, ...mail } = w.mail
          return { ...mail, account: a.id, as: a.as, files: files.map(({ name, type, data }) => ({ name, type, size: data.length })) }
        })
      }
      const mine = (looking.get(a.id) ?? Promise.resolve()).then(look, look)
      looking.set(a.id, mine)
      try { return await mine } finally { if (looking.get(a.id) === mine) looking.delete(a.id) }
    }))
    return { accounts: accounts.length, mails: lists.flat(), failed }
  })
  const waitingMail = (user: number, account: unknown, uid: unknown) => {
    const a = store.connections<MailAccount>(user, 'mail').find(x => x.id === Number(account))
    const box = a && mails.get(a.id)
    return { a, box, mail: box?.waiting.get(Number(uid))?.mail }
  }
  app.get<{ Querystring: { account?: string; uid?: string; n?: string } }>('/api/mails/file', async (req, reply) => {
    const file = waitingMail(userOf(req), req.query.account, req.query.uid).mail?.files[Number(req.query.n)]
    if (!file) throw new OutsideError('This mail is not here any more')
    return reply.header('Content-Type', 'application/octet-stream').header('Content-Disposition', 'attachment').header('X-Content-Type-Options', 'nosniff').header('Cache-Control', 'no-store').send(file.data)
  })
  /** The mail is in the notes. It is never handed out again. */
  app.post<{ Body: { account?: unknown; uid?: unknown } | null }>('/api/mails/done', async req => {
    const user = userOf(req)
    const { a, box } = waitingMail(user, req.body?.account, req.body?.uid)
    if (!a || !box?.waiting.delete(Number(req.body?.uid))) return { ok: false }
    const { id, ...rest } = a
    // An older one that still waits must not be forgotten if the server restarts now.
    const left = Math.min(...box.waiting.keys())
    store.saveConnection(user, 'mail', { ...rest, last: Math.max(a.last, Number.isFinite(left) ? left - 1 : box.top) }, id)
    return { ok: true, more: !box.waiting.size && box.at === 0 }
  })
}
