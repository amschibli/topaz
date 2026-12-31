import cookie from '@fastify/cookie'
import rateLimit from '@fastify/rate-limit'
import fastifyStatic from '@fastify/static'
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify'
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { AiError, chat, DEFAULT_MODEL, checkObjectives, checkPaper, draftCards, writeMinutes, writeSummary, improveCard, listModels, MOST_TASKS, readPaper, readPicture, readStyle, transcribe, tutorSystem, type AiConfig, type ChatMessage } from './ai.ts'
import { askFull, type Approve } from './fullMode.ts'
import { findClaudeCode, NO_ADDRESS, type ClaudeCodeOptions } from './claudeCode.ts'
import { accountRoutes } from './accounts.ts'
import { ApkgError, exportName, isExport, readApkg, writeApkg } from './apkg.ts'
import { isLocal } from './localVault.ts'
import { nextcloudHome, nextcloudLink } from './nextcloud.ts'
import { CalDav, calendarHome, CalendarError, checkIcs, checkName } from './caldav.ts'
import { CalendarLinks, linkOf, type CalendarLink } from './calendarLinks.ts'
import { failedOwn, OWN, OwnCalendar } from './ownCalendar.ts'
import { findCalendars, loadAccount, loadCalendars, serverUrl, splitId, type Loaded } from './calendarAccounts.ts'
import { checkOwnTools, checkTurns, forFull, respond, type Turn } from './assistant.ts'
import { Access, accessRoutes, isTokenName, isZone } from './access.ts'
import { Backups } from './backup.ts'
import { clearFiles, deletedFileRoutes, discardFile, tooOld } from './deletedFiles.ts'
import { embed } from './embed.ts'
import { OffsiteError, tryPlace, type PlaceForm } from './offsite.ts'
import { addAttachment, checkAttachmentPath, mediaType } from './attachments.ts'
import { deviceOf, loginFrom, tellOthers, type LoginFrom } from './logins.ts'
import { mcpRoutes } from './mcp.ts'
import { checkNotePath, checkPath, PathError } from './paths.ts'
import { PasskeyError, Passkeys } from './passkeys.ts'
import { checkReminders, GROUPS, Reminders, type Notice } from './reminders.ts'
import { readMany, saveNote } from './save.ts'
import { Store, type SavedAi, type User } from './store.ts'
import { readVaultSettings } from './vaultSettings.ts'
import { zipProblem, zipVault } from './zip.ts'
import { connectedRoutes } from './connected.ts'
import { OutsideError } from './outside.ts'
import { shareRoutes } from './shares.ts'
import { Trees } from './trees.ts'
import { isPdf } from '../../shared/links.ts'
import { todoRoutes } from './todoSync.ts'
import { cleanEtag, DavError, PreconditionFailed, WebDav, type DavConfig } from './webdav.ts'

export interface AppOptions {
  /** Offers Claude Code as an AI, to one account. */
  claudeCode?: ClaudeCodeOptions
  /** Desktop app: asks the user in a window of the program whether Claude Code may do something. Without it, there is no full mode. */
  approve?: Approve
  dataDir: string
  /** Send the session cookie over HTTPS only. */
  secureCookie: boolean
  /** Development: the vault connection cannot be changed, so a real vault can't be connected by accident. */
  lockVault?: boolean
  /** Development: keeps the mock AI, so nobody stores a real key behind the well-known demo password. */
  lockAi?: boolean
  /** Development: the only server that calendar accounts may be on, so nobody stores a real password there. */
  lockCalendars?: string
  /** Development: the only servers for grammar, issues, mail and own tools, so nobody stores a real token or password there. */
  lockTools?: string[]
  /** Tests: a made-up push service on this computer. */
  pushTo?: string
  trustProxy?: boolean | string
  webDir?: string
  /** Nightly backups: where, and how many days to keep. 0 turns them off. */
  backup?: { dir?: string; keep?: number }
  logger?: boolean
  /** Desktop app: the folder that the user chose for the notes. Asked when they confirm it. */
  localFolder?: () => string
  /** Desktop app: shows a reminder on this computer. Then no push service is needed. */
  notify?: (r: Notice) => void
}

class HttpError extends Error {
  statusCode: number
  constructor(statusCode: number, message: string) { super(message); this.statusCode = statusCode }
}

type Body = Record<string, unknown> | undefined

const CARD_SETTINGS = '.obsidian/plugins/obsidian-spaced-repetition/data.json'
const MEDIA_FOLDER = 'Flashcards/media'
/** The name the app had before. Another one would log everybody out. */
export const COOKIE = 'topaz_session'
/** What works without a login. Anything else under /api is refused before its body is read, or strangers could fill the memory. */
const OPEN = new Set(['/api/session', '/api/setup', '/api/login', '/api/login/passkey', '/api/login/passkey/options', '/api/logout', '/api/shared', '/api/shared/file', '/api/shared/deck', '/api/invite'])
/** Those with access tokens check them by themselves. */
const WITH_TOKEN = /^\/api\/(?:v1|mcp)(?:\/|$)/
const text = (v: unknown, name: string, max = 500): string => {
  if (typeof v !== 'string' || v === '' || v.length > max) throw new HttpError(400, `${name} is missing or invalid`)
  return v
}

/** Builds the URL of the vault folder from what the user typed. */
export function vaultUrl(kind: unknown, url: string, username: string, folder: string, hidden = false): string {
  let u: URL
  try { u = new URL(url) } catch { throw new HttpError(400, 'The address is not a valid URL') }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw new HttpError(400, 'The address must be a plain http(s) URL')
  let base = u.origin + u.pathname.replace(/\/+$/, '')
  if (kind === 'nextcloud' && !base.includes('/remote.php/')) base += `/remote.php/dav/files/${encodeURIComponent(username)}`
  const sub = folder.replace(/^\/+|\/+$/g, '')
  if (sub) base += '/' + checkPath(sub, hidden).split('/').map(encodeURIComponent).join('/')
  return base + '/'
}

export async function buildApp(opts: AppOptions) {
  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: 20 * 1024 * 1024, trustProxy: opts.trustProxy ?? false })
  const store = new Store(opts.dataDir)
  store.tidyVaults()
  const reminders = new Reminders(store, opts.pushTo, opts.notify)
  const passkeys = new Passkeys(store)
  const keep = opts.backup?.keep ?? 7
  if (!Number.isInteger(keep) || keep < 0) throw new Error('TOPAZ_BACKUP_KEEP must be a number of days')
  const backups = new Backups(store, opts.backup?.dir ?? join(opts.dataDir, 'backups'), keep, (user, at) => store.moveReminders(user, 'backup', at + 48 * 3600_000))
  let reminderTimer: NodeJS.Timeout | undefined
  let backupTimer: NodeJS.Timeout | undefined
  let tidyTimer: NodeJS.Timeout | undefined
  app.addHook('onListen', async () => {
    reminderTimer = setInterval(() => void reminders.sendDue().catch(e => app.log.error(e)), 5000).unref()
    backupTimer = setInterval(() => {
      if (backups.due()) return void backups.run().catch(e => app.log.error(e))
      const users = backups.sendDue()
      if (users.length) void backups.send(users).catch(e => app.log.error(e))
    }, 60_000).unref()
    tidyTimer = setInterval(() => void (async () => {
      for (const id of store.vaultUsers()) {
        const vault = store.getVault(id)
        const dav = store.openVault(id)
        if (vault && dav) await clearFiles(dav, store, [id, vault.baseUrl], tooOld()).catch(e => app.log.error(e))
      }
    })(), 6 * 3600_000).unref()
  })
  app.addHook('onClose', async () => { clearInterval(reminderTimer); clearInterval(backupTimer); clearInterval(tidyTimer); store.close() })
  await app.register(cookie)
  await app.register(rateLimit, { global: false })

  // Whoever can read the server log owns the server, so only they can create the first account.
  const setupCode = store.hasUsers() ? null : randomBytes(6).toString('hex')

  app.setErrorHandler((err: Error & { statusCode?: number }, req, reply) => {
    if (err instanceof ApkgError) return reply.code(400).send({ error: err.message })
    if (err instanceof CalendarError) return reply.code(400).send({ error: err.message })
    if (err instanceof OutsideError) return reply.code(400).send({ error: err.message })
    if (err instanceof OffsiteError) return reply.code(400).send({ error: err.message })
    if (err instanceof AiError) return reply.code(502).send({ error: err.message })
    if (err instanceof PasskeyError) return reply.code(400).send({ error: err.message })
    if (err instanceof PathError) return reply.code(400).send({ error: err.message })
    if (err instanceof PreconditionFailed) return reply.code(409).send({ error: err.message })
    // 401 is reserved for "log in to Topaz", so WebDAV auth problems become 502.
    if (err instanceof DavError) {
      return reply.code([403, 404, 409, 415, 423].includes(err.status) ? err.status : 502).send({ error: err.message })
    }
    if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: err.message })
    req.log.error(err)
    return reply.code(500).send({ error: 'Something went wrong on the server. Try again in a moment' })
  })

  const currentUser = (req: FastifyRequest): User | null => {
    const token = req.cookies[COOKIE]
    return token ? store.sessionUser(token) : null
  }
  const requireUser = (req: FastifyRequest): User => {
    const user = currentUser(req)
    if (!user) throw new HttpError(401, 'Please log in')
    return user
  }
  const requireDav = (req: FastifyRequest): WebDav => {
    const vault = store.openVault(requireUser(req).id)
    if (!vault) throw new HttpError(409, 'No vault connected yet')
    return vault
  }
  /** Whose notes, and which vault. Versions of another vault must not mix in. */
  const vaultOf = (req: FastifyRequest): [user: number, vault: string] => {
    const { id } = requireUser(req)
    const vault = store.getVault(id)
    if (!vault) throw new HttpError(409, 'No vault connected yet')
    return [id, vault.baseUrl]
  }
  /** The versions are an extra. A problem with them must never make saving a note fail. */
  const quietly = (req: FastifyRequest, fn: () => void) => { try { fn() } catch (e) { req.log.error(e) } }
  const setSession = (reply: FastifyReply, token: string) => {
    reply.setCookie(COOKIE, token, {
      path: '/', httpOnly: true, sameSite: 'strict', secure: opts.secureCookie, maxAge: 30 * 24 * 3600,
    })
  }
  const startSession = (req: FastifyRequest, reply: FastifyReply, user: User, how: LoginFrom['how'] = 'password') => {
    const from = loginFrom(req, how)
    const token = store.createSession(user.id, from)
    setSession(reply, token)
    // Nobody waits for the push services.
    tellOthers(store, reminders, user.id, token, from).catch(e => app.log.error(e))
    return { ok: true }
  }
  /** When each device was last written down. Not at each request, because the app sends many. */
  const noted = new Map<string, { at: number; address: string }>()
  const noteKey = (token: string) => createHash('sha256').update(token).digest('hex')
  const note = (req: FastifyRequest) => {
    const token = req.cookies[COOKIE]!
    const key = noteKey(token)
    const last = noted.get(key)
    const now = Date.now()
    if (last && last.address === req.ip && now - last.at < 5 * 60_000) return
    if (noted.size > 1000) noted.clear()
    noted.set(key, { at: now, address: req.ip })
    store.noteLogin(token, deviceOf(req.headers['user-agent']), req.ip, now)
  }
  const small = { bodyLimit: 64 * 1024 }
  const strict = { ...small, config: { rateLimit: { max: 10, timeWindow: '5 minutes' } } }

  app.addHook('onRequest', async req => {
    const url = req.routeOptions.url ?? ''
    if (!url.startsWith('/api/') || WITH_TOKEN.test(url)) return
    // The cookie goes along with requests from other websites under the same domain. Browsers say where a request comes from.
    const from = req.headers['sec-fetch-site']
    if (!['GET', 'HEAD'].includes(req.method) && (from === 'same-site' || from === 'cross-site' || (from === undefined && req.headers.origin === 'null'))) throw new HttpError(403, 'This request came from another website')
    if (OPEN.has(url)) return
    const user = requireUser(req)
    // A window that is still open on another vault, or on another account, must not mix its notes with these.
    const meant = req.headers['x-topaz-vault']
    if (meant !== undefined && meant !== encodeURIComponent(`topaz:${user.username}:${store.getVault(user.id)?.baseUrl ?? ''}`)) throw new HttpError(412, 'Another vault is connected now')
    note(req)
  })

  app.get('/api/session', async (req, reply) => {
    const user = currentUser(req)
    if (!user) return { state: store.hasUsers() ? 'login' : 'setup', passkeys: store.hasPasskeys() }
    // The app asks this at each start.
    if (store.renewSession(req.cookies[COOKIE]!)) setSession(reply, req.cookies[COOKIE]!)
    const vault = store.getVault(user.id)
    return {
      state: 'ready', username: user.username, manages: !opts.lockVault && store.isFirst(user.id), vaultLocked: !!opts.lockVault, passkeys: store.hasPasskeys(),
      vault: vault && { url: vault.baseUrl, username: vault.username },
    }
  })
  app.post<{ Body: Body }>('/api/setup', strict, async (req, reply) => {
    const code = Buffer.from(text(req.body?.code, 'Setup code').trim())
    const expected = Buffer.from(setupCode ?? '')
    const username = text(req.body?.username, 'Username', 60).trim()
    const password = text(req.body?.password, 'Password')
    if (store.hasUsers()) throw new HttpError(403, 'Topaz is already set up')
    if (code.length !== expected.length || !timingSafeEqual(code, expected)) throw new HttpError(403, 'Wrong setup code')
    if (!username) throw new HttpError(400, 'Username is missing or invalid')
    if (password.length < 10) throw new HttpError(400, 'Use at least 10 characters for the password')
    const user = await store.setupFirstUser(username, password)
    if (!user) throw new HttpError(403, 'Topaz is already set up')
    return startSession(req, reply, user)
  })
  app.post<{ Body: Body }>('/api/login', strict, async (req, reply) => {
    const user = await store.verifyUser(text(req.body?.username, 'Username'), text(req.body?.password, 'Password'))
    if (!user) throw new HttpError(403, 'Wrong username or password')
    return startSession(req, reply, user)
  })
  app.post('/api/logout', small, async (req, reply) => {
    const token = req.cookies[COOKIE]
    if (token) { store.deleteSession(token); noted.delete(noteKey(token)) }
    reply.clearCookie(COOKIE, { path: '/' })
    // Images of the vault stay in the browser's cache otherwise.
    reply.header('Clear-Site-Data', '"cache"')
    return { ok: true }
  })

  app.post<{ Body: Body }>('/api/password', strict, async req => {
    const user = requireUser(req)
    if (opts.lockVault) throw new HttpError(403, 'The password of the demo account cannot be changed')
    const next = text(req.body?.next, 'New password')
    if (next.length < 10) throw new HttpError(400, 'Use at least 10 characters for the password')
    if (!await store.verifyUser(user.username, text(req.body?.current, 'Current password'))) throw new HttpError(403, 'The current password is wrong')
    await store.setPassword(user.id, next)
    store.keepOnlySession(user.id, req.cookies[COOKIE]!)
    noted.clear()
    store.trustLogin(req.cookies[COOKIE]!)
    if (req.body?.removeKeys === true) store.removeAllKeys(user.id)
    // It goes on with a new password, so the user should look whether the place is really theirs.
    return { ok: true, copies: store.getOffsite(user.id)?.baseUrl ?? null }
  })
  app.post('/api/logout-others', async req => {
    store.keepOnlySession(requireUser(req).id, req.cookies[COOKIE]!)
    noted.clear()
    return { ok: true }
  })

  app.get('/api/logins', async req => store.logins(requireUser(req).id, req.cookies[COOKIE]!))
  app.delete<{ Querystring: { id?: string } }>('/api/logins', async req => {
    const { id } = requireUser(req)
    const login = store.logins(id, req.cookies[COOKIE]!).find(l => l.id === req.query.id)
    if (login?.here) throw new HttpError(400, 'This is the device you are using')
    // It may have ended by itself in the meantime.
    if (login) store.endLogin(id, login.id)
    return { ok: true }
  })
  app.post<{ Body: Body }>('/api/logins/known', small, async req => {
    const { id } = requireUser(req)
    if (!store.isKnown(req.cookies[COOKIE]!)) throw new HttpError(403, 'This device is new itself. Confirm it on another one first')
    if (!store.knowLogin(id, text(req.body?.id, 'Login', 40), req.cookies[COOKIE]!)) throw new HttpError(404, 'This device is no longer logged in')
    return { ok: true }
  })

  // ---- Passkeys and access tokens ----
  /** A stolen login alone must not be enough to make a key that outlives it. */
  const confirmPassword = async (req: FastifyRequest<{ Body: Body }>, field = 'password'): Promise<User> => {
    const user = requireUser(req)
    if (!await store.verifyUser(user.username, text(req.body?.[field], 'Current password'))) throw new HttpError(403, 'The current password is wrong')
    return user
  }
  app.post('/api/login/passkey/options', { ...small, config: { rateLimit: { max: 60, timeWindow: '5 minutes' } } }, async req => passkeys.loginOptions(req.headers.origin))
  app.post<{ Body: Body }>('/api/login/passkey', strict, async (req, reply) => {
    const user = await passkeys.login(req.body?.response)
    if (!user) throw new HttpError(403, 'This passkey was not accepted. Log in with your password')
    return startSession(req, reply, user, 'passkey')
  })
  app.get('/api/passkeys', async req => store.passkeys(requireUser(req).id).map(({ id, name, origin, created, used }) => ({ id, name, host: new URL(origin).host, created, used })))
  app.post<{ Body: Body }>('/api/passkeys/options', strict, async req => passkeys.addOptions(await confirmPassword(req), req.headers.origin))
  app.post<{ Body: Body }>('/api/passkeys', strict, async req => {
    const name = text(req.body?.name, 'Name', 60).trim()
    if (!name) throw new HttpError(400, 'Name is missing or invalid')
    await passkeys.add(requireUser(req), req.headers.origin, name, req.body?.response)
    return { ok: true }
  })
  app.delete<{ Querystring: { id?: string } }>('/api/passkeys', async req => {
    store.removePasskey(requireUser(req).id, String(req.query.id))
    return { ok: true }
  })
  app.get('/api/tokens', async req => store.tokens(requireUser(req).id).map(({ userId: _user, zone: _zone, ...k }) => k))
  app.post<{ Body: Body }>('/api/tokens', strict, async req => {
    const user = await confirmPassword(req)
    const b = req.body!
    const name = text(b.name, 'Name', 60).trim()
    if (!isTokenName(name)) throw new HttpError(400, 'Use only letters, digits, spaces and . _ @ - for the name, 40 at most')
    const [add, read] = [b.add === true, b.read === true]
    if (!add && !read) throw new HttpError(400, 'Choose what the access token may do')
    const trimmed = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/^\/+|\/+$/g, '') : '')
    const [note, folder] = [add ? trimmed(b.note).replace(/\.md$/i, '') : '', read ? trimmed(b.folder) : '']
    const days = Number(b.days)
    if (!Number.isInteger(days) || days < 0 || days > 3650 || !isZone(b.zone)) throw new HttpError(400, 'The settings are invalid')
    if (store.tokens(user.id).length >= 100) throw new HttpError(400, 'There are too many access tokens. Remove some first')
    const token = store.addToken(user.id, { name, add, read, note: note && checkNotePath(note + '.md'), folder: folder && checkPath(folder), zone: b.zone, expires: days ? Date.now() + days * 86_400_000 : null })
    return { token }
  })
  app.delete<{ Querystring: { id?: string } }>('/api/tokens', async req => {
    store.removeToken(requireUser(req).id, Number(req.query.id) || 0)
    return { ok: true }
  })

  // ---- Backup ----
  app.get('/api/backup', async req => backups.status(requireUser(req).id))
  /** Starts one now. How it went is in the status. */
  app.post('/api/backup', { config: { rateLimit: { max: 10, timeWindow: '5 minutes' } } }, async req => {
    const user = requireUser(req)
    if (!store.getVault(user.id)) throw new HttpError(409, 'No vault connected yet')
    void backups.run().then(() => (store.getOffsite(user.id) ? backups.send([user.id]) : undefined)).catch(e => req.log.error(e))
    return backups.status(user.id)
  })
  /** Where an encrypted copy goes. The place is tried out first. The copy holds all there is, also the stored passwords, so a stolen login must not be enough. */
  app.put<{ Body: Body }>('/api/backup/offsite', { ...small, config: { rateLimit: { max: 20, timeWindow: '5 minutes' } } }, async req => {
    const { id } = await confirmPassword(req, 'accountPassword')
    const vault = store.getVault(id)
    if (!vault) throw new HttpError(409, 'No vault connected yet')
    const b = req.body ?? {}
    const old = store.getOffsite(id)
    const [keep, every] = [Number(b.keep), Number(b.every)]
    if (![3, 7, 14, 30].includes(keep) || ![1, 7].includes(every)) throw new HttpError(400, 'The settings are invalid')
    const folder = String(b.folder ?? '').trim().replace(/^\/+|\/+$/g, '')
    if (!folder) throw new HttpError(400, 'The folder is missing')
    let place: DavConfig
    const form: PlaceForm = { kind: b.kind === 'same' || b.kind === 'webdav' ? b.kind : 'nextcloud', url: b.kind === 'same' ? '' : String(b.url ?? '').trim(), folder }
    if (form.kind === 'same') {
      if (isLocal(vault.baseUrl)) throw new HttpError(400, 'Your notes are on this server. The copy needs another one')
      // In Nextcloud from the top of the account, elsewhere next to the folder with the notes.
      const root = /^.*\/remote\.php\/(?:dav\/files\/[^/]+|webdav)\//.exec(vault.baseUrl)?.[0] ?? vault.baseUrl.replace(/([^/:])\/[^/]+\/$/, '$1/')
      place = { ...vault, baseUrl: vaultUrl('webdav', root, '', folder, true) }
    } else {
      const username = text(b.username, 'Username', 200)
      place = { baseUrl: vaultUrl(form.kind, text(b.url, 'Address', 2000), username, folder, true), username, password: String(b.password ?? '') }
      // As with the AI: a saved password only goes to the place it was saved for.
      if (!place.password && old && old.baseUrl === place.baseUrl && old.username === username) place.password = old.password
      if (!place.password) throw new HttpError(400, 'The password is missing')
    }
    if (opts.lockVault && new URL(place.baseUrl).origin !== new URL(vault.baseUrl).origin) throw new HttpError(403, 'Development mode only uses the test notes')
    const inside = place.baseUrl.startsWith(vault.baseUrl) && place.baseUrl.slice(vault.baseUrl.length)
    if (inside !== false && !inside.split('/').some((p: string) => p.startsWith('.'))) throw new HttpError(400, 'This folder is inside your notes, so each copy would contain the one before. Choose another one, or one whose name starts with a dot')
    const passphrase = String(b.passphrase ?? '') || old?.passphrase || ''
    if (passphrase.length < 12 || passphrase.length > 200) throw new HttpError(400, 'The passphrase needs at least 12 characters')
    await tryPlace(place)
    // Only a choice that this user was given counts. Otherwise the app has to ask once there are several accounts.
    const whole = backups.status(id).whole === 'choice' && typeof b.whole === 'boolean' ? b.whole : old?.whole
    store.setOffsite(id, { ...place, form, passphrase, keep, every, ...(whole !== undefined && { whole }) })
    // Another place or passphrase has no copy yet, whatever happened with the old one.
    if (old && (old.baseUrl !== place.baseUrl || old.passphrase !== passphrase)) store.setOffsiteState(id, { last: null, failed: null })
    return backups.status(id)
  })
  app.delete('/api/backup/offsite', async req => {
    const { id } = requireUser(req)
    store.removeOffsite(id)
    return backups.status(id)
  })

  app.get('/api/preferences', async req => store.getPreferences(requireUser(req).id))
  app.patch<{ Body: Body }>('/api/preferences', async req => {
    const user = requireUser(req)
    const changes = req.body
    if (!changes || typeof changes !== 'object' || Array.isArray(changes) || !Object.keys(changes).every(k => /^[a-zA-Z]{1,40}$/.test(k))) throw new HttpError(400, 'The settings are invalid')
    if (store.changePreferences(user.id, changes).length > 200_000) throw new HttpError(413, 'The settings are too large')
    if ('versionDays' in changes) store.pruneVersions(user.id)
    return { ok: true }
  })

  app.get('/api/reminders', async req => {
    const user = requireUser(req)
    if (opts.notify) return { publicKey: '', devices: 1, on: true }
    return { publicKey: reminders.publicKey(), devices: store.pushDevices(user.id).length, on: !!store.sessionPush(user.id, req.cookies[COOKIE]!) }
  })
  app.put<{ Body: Body }>('/api/reminders', async req => {
    const user = requireUser(req)
    const list = checkReminders(req.body?.list, String(req.body?.group))
    if (!list || !GROUPS.includes(req.body?.group as string)) throw new HttpError(400, 'The reminders are invalid')
    store.setReminders(user.id, req.body!.group as string, list)
    return { ok: true }
  })
  app.put<{ Body: Body }>('/api/reminders/device', async req => {
    const user = requireUser(req)
    const endpoint = text(req.body?.endpoint, 'Address', 2000)
    const [p256dh, auth] = [text(req.body?.p256dh, 'Key', 200), text(req.body?.auth, 'Key', 100)]
    if (!reminders.allowed(endpoint)) throw new HttpError(400, 'Topaz does not know the push service of this browser')
    const size = (s: string) => (/^[\w-]+$/.test(s) ? Buffer.from(s, 'base64url').length : 0)
    if (size(p256dh) !== 65 || size(auth) !== 16) throw new HttpError(400, 'Key is missing or invalid')
    store.addPushDevice(user.id, req.cookies[COOKIE]!, { endpoint, p256dh, auth, language: req.body?.language === 'de' ? 'de' : 'en' })
    return { ok: true }
  })
  app.delete('/api/reminders/device', async req => {
    requireUser(req)
    store.removeSessionPush(req.cookies[COOKIE]!)
    return { ok: true }
  })
  app.post<{ Body: Body }>('/api/reminders/test', { config: { rateLimit: { max: 20, timeWindow: '5 minutes' } } }, async req => {
    const user = requireUser(req)
    const device = store.sessionPush(user.id, req.cookies[COOKIE]!)
    const [message] = checkReminders([{ ...req.body, at: Date.now() }]) ?? []
    if (!message) throw new HttpError(400, 'The reminders are invalid')
    if (opts.notify) { opts.notify(message); return { ok: true } }
    const sent = device ? await reminders.send(device, message, 60_000) : 'gone'
    if (sent === 'gone') throw new HttpError(409, 'This device is not registered for reminders any more. Turn them on again')
    if (sent === 'unreachable') throw new HttpError(502, `The server cannot reach the push service. Allow it outgoing HTTPS to ${new URL(device!.endpoint).hostname}`)
    if (sent === 'refused') throw new HttpError(502, 'The push service refused the message')
    return { ok: true }
  })

  app.put<{ Body: Body }>('/api/vault', async req => {
    const user = requireUser(req)
    if (opts.lockVault) throw new HttpError(403, 'Development mode only uses the test notes')
    if (req.body?.kind === 'local') {
      try { store.useLocalVault(user.id, opts.localFolder?.()) } catch (e) {
        req.log.error(e)
        throw new DavError(502, 'The folder for the notes could not be made on the server')
      }
      return { ok: true }
    }
    const username = text(req.body?.username, 'Username')
    const cfg = {
      baseUrl: vaultUrl(req.body?.kind, text(req.body?.url, 'Address', 2000).trim(), username, String(req.body?.folder ?? '').trim()),
      username,
      password: text(req.body?.password, 'App password'),
    }
    try {
      await new WebDav(cfg).list()
    } catch (e) {
      if (e instanceof DavError && e.status === 404) throw new HttpError(400, 'That folder does not exist on the server')
      throw e
    }
    store.setVault(user.id, cfg)
    return { ok: true }
  })

  const trees = new Trees(message => app.log.warn(message))
  app.get<{ Querystring: { full?: string } }>('/api/tree', async req => {
    const dav = requireDav(req)
    const list = await trees.list(dav, '', req.query.full === '1')
    return [...list, ...trees.skipped(dav).map(path => ({ path, type: 'skipped', etag: null, size: 0 }))]
  })
  app.post<{ Body: Body }>('/api/read', async req => {
    const dav = requireDav(req)
    const paths = req.body?.paths
    if (!Array.isArray(paths) || paths.length > 100) throw new HttpError(400, 'Paths are missing or too many')
    return readMany(dav, paths.map(checkNotePath))
  })
  app.put<{ Body: Body }>('/api/file', async req => {
    const dav = requireDav(req)
    const { path, content, baseEtag, baseContent } = req.body ?? {}
    if (typeof content !== 'string' || typeof baseContent !== 'string') throw new HttpError(400, 'Content is missing')
    const note = checkNotePath(path)
    return saveNote(dav, { path: note, content, baseContent, baseEtag: baseEtag === null ? null : text(baseEtag, 'ETag') }, new Date(),
      (old, next) => quietly(req, () => store.addVersion(...vaultOf(req), note, old, next)))
  })
  app.delete<{ Querystring: { path?: string; etag?: string } }>('/api/file', async req => {
    const dav = requireDav(req)
    const path = checkNotePath(req.query.path)
    const etag = text(req.query.etag, 'ETag')
    // Files that are not text cannot be kept, but still be deleted.
    const old = await dav.read(path).catch(e => { if (e instanceof DavError && e.status === 415) return null; throw e })
    await dav.remove(path, etag)
    quietly(req, () => store.endSharesOf(...vaultOf(req), path))
    if (old) quietly(req, () => store.addVersion(...vaultOf(req), path, old.content, null))
    return { ok: true }
  })
  app.post<{ Body: Body }>('/api/folder', async req => {
    await requireDav(req).mkdirs(checkPath(req.body?.path))
    return { ok: true }
  })
  app.post<{ Body: Body }>('/api/move', async req => {
    const dav = requireDav(req)
    const [from, to] = [checkPath(req.body?.from), checkPath(req.body?.to)]
    const isNote = /\.md$/i.test(from)
    const check = isNote ? checkNotePath : checkAttachmentPath
    await dav.move(check(from), check(to))
    if (isNote) quietly(req, () => store.moveVersions(...vaultOf(req), from, to))
    return { ok: true }
  })
  app.post<{ Body: Body }>('/api/move-folder', async req => {
    const dav = requireDav(req)
    const [from, to] = [checkPath(req.body?.from), checkPath(req.body?.to)]
    if ((to + '/').startsWith(from + '/')) throw new HttpError(400, 'A folder cannot be moved into itself')
    // Only answers for folders, so this cannot give a note a name that is not allowed.
    await dav.list(from)
    await dav.move(from, to)
    quietly(req, () => store.moveFolderVersions(...vaultOf(req), from, to))
    return { ok: true }
  })
  /** Only if nothing is in it, hidden files included. */
  app.delete<{ Querystring: { path?: string } }>('/api/folder', async req => {
    const dav = requireDav(req)
    const path = checkPath(req.query.path)
    await dav.removeEmptyFolder(path)
    quietly(req, () => store.endSharesOf(...vaultOf(req), path))
    return { ok: true }
  })

  app.get<{ Querystring: { path?: string } }>('/api/versions', async req => store.listVersions(...vaultOf(req), checkNotePath(req.query.path)))
  /** What the notes said when their flashcards were written, as far as there are versions. For each card the number of the text in the list, or null. */
  app.post<{ Body: Body }>('/api/versions/first', async req => {
    const wanted = req.body?.notes
    if (!Array.isArray(wanted) || wanted.length > 5000) throw new HttpError(400, 'Notes is missing or invalid')
    const [user, vault] = vaultOf(req)
    const out: { path: string; texts: string[]; of: (number | null)[] }[] = []
    for (const n of wanted) {
      const cards = Array.isArray(n?.cards) ? n.cards.slice(0, 5000).map((c: unknown) => String(c)) : []
      const found = store.firstVersionsWith(user, vault, checkNotePath(n?.path), cards)
      if (found.texts.length) out.push({ path: n.path, ...found })
      // Other requests should not have to wait until all notes are done.
      await new Promise(done => setImmediate(done))
    }
    return out
  })
  /** A note that was deleted before its last text could be saved. */
  app.post<{ Body: Body }>('/api/deleted', async req => {
    const { path, content } = req.body ?? {}
    if (typeof content !== 'string') throw new HttpError(400, 'Content is missing')
    store.addVersion(...vaultOf(req), checkNotePath(path), content, null)
    return { ok: true }
  })
  app.get('/api/deleted', async req => store.listDeleted(...vaultOf(req)))
  app.get<{ Querystring: { id?: string } }>('/api/version', async req => {
    const id = Number(req.query.id)
    const content = Number.isSafeInteger(id) ? store.getVersion(...vaultOf(req), id) : null
    if (content === null) throw new HttpError(404, 'This version no longer exists')
    return { content }
  })
  app.get('/api/export', async (req, reply) => {
    const dav = requireDav(req)
    const files = (await dav.tree()).filter(f => f.type === 'file')
    const problem = zipProblem(files)
    if (problem) throw new HttpError(413, problem)
    return reply.type('application/zip').headers({
      'Content-Disposition': `attachment; filename="topaz-${new Date().toISOString().slice(0, 10)}.zip"`, 'Cache-Control': 'no-store',
    }).send(Readable.from(zipVault(dav, files), { objectMode: false }))
  })

  /** Takes the counts of one device and answers with those of all others. */
  app.post<{ Body: Body }>('/api/reviews', async req => {
    const user = requireUser(req)
    const { device, days } = req.body ?? {}
    if (typeof device !== 'string' || !/^[0-9a-f]{16}$/.test(device) || !days || typeof days !== 'object') throw new HttpError(400, 'The counts are invalid')
    const list = Object.entries(days).map(([day, v]): [string, number, number, number] => {
      // The time came later, so an older app does not send it.
      const [n, a, seconds = 0] = Array.isArray(v) ? v : []
      if (!/^\d{4}-\d\d-\d\d$/.test(day) || ![n, a, seconds].every(x => Number.isInteger(x) && x >= 0 && x < 100_000) || a > n) throw new HttpError(400, 'The counts are invalid')
      return [day, n, a, seconds]
    })
    if (list.length > 1000) throw new HttpError(400, 'The counts are invalid')
    store.setReviews(user.id, device, list)
    return store.otherReviews(user.id, device)
  })

  app.get('/api/vault-settings', async req => readVaultSettings(requireDav(req)))

  // ---- Calendar ----
  /** The calendars next to the notes, or null if the vault is not in Nextcloud. */
  const vaultCalendars = (user: Pick<User, 'id'>): CalDav | null => {
    const vault = store.getVault(user.id)
    if (!vault) throw new HttpError(409, 'No vault connected yet')
    const baseUrl = calendarHome(vault.baseUrl, vault.username)
    return baseUrl ? new CalDav({ ...vault, baseUrl }) : null
  }
  /** The events that need no account. They are next to the notes, wherever those are. */
  const ownCalendar = (user: Pick<User, 'id'>): OwnCalendar => {
    const vault = store.openVault(user.id)
    if (!vault) throw new HttpError(409, 'No vault connected yet')
    return new OwnCalendar(vault)
  }
  const links = new CalendarLinks(opts.lockCalendars)
  const linksOf = (userId: number) => store.connections<Omit<CalendarLink, 'id'>>(userId, 'ics')
  /** The link behind a calendar, or null if it is one of a CalDAV server. */
  const linkFor = (userId: number, calendar: unknown): CalendarLink | null => {
    const id = linkOf(calendar)
    if (id === null) return null
    const link = linksOf(userId).find(l => l.id === id)
    if (!link) throw new HttpError(404, 'This calendar link no longer exists')
    return link
  }
  /** The server of a calendar, and its name there. */
  const calendarOf = (user: Pick<User, 'id'>, id: unknown, write: boolean): [CalDav | OwnCalendar, string] => {
    if (id === OWN) return [ownCalendar(user), id]
    if (linkFor(user.id, id)) throw new HttpError(403, 'The events of a calendar link can only be read')
    const { account, calendar } = splitId(id)
    const name = checkName(calendar)
    if (account === null) {
      const dav = vaultCalendars(user)
      if (!dav) throw new HttpError(409, 'Calendars need a vault in Nextcloud')
      return [dav, name]
    }
    const a = store.calendarAccounts(user.id).find(x => x.id === account)
    if (!a || (a.only && a.only !== name)) throw new HttpError(404, 'This calendar account no longer exists')
    if (a.readOnly && write) throw new HttpError(403, 'This calendar account is set to read only')
    return [new CalDav(a, write ? undefined : 8000), name]
  }
  const findCalendar = (req: FastifyRequest, id: unknown) => calendarOf(requireUser(req), id, true)
  reminders.look = async (userId, calendar, id) => {
    const link = linkFor(userId, calendar)
    if (link) return (await links.read(link, id))?.etag ?? null
    const [dav, name] = calendarOf({ id: userId }, calendar, false);
    return dav.version(name, checkName(id))
  }
  app.get<{ Querystring: { from?: string; to?: string } }>('/api/calendar', async req => {
    const [from, to] = [new Date(req.query.from ?? ''), new Date(req.query.to ?? '')]
    if (!(to > from) || to.getTime() - from.getTime() > 400 * 86_400_000) throw new HttpError(400, 'The time range is invalid')
    const user = requireUser(req)
    const own = vaultCalendars(user)
    const accounts = store.calendarAccounts(user.id)
    const linked = linksOf(user.id)
    const others = accounts.length > 0 || linked.length > 0
    const all = await Promise.all([
      own ? loadCalendars(own, from, to).catch((e: unknown): Loaded => {
        if (!others) throw e
        return { calendars: [], events: [], failed: ['Nextcloud'] }
      }) : [],
      ownCalendar(user).load(from, to).catch((e: unknown): Loaded => {
        if (!own && !others) throw e
        return failedOwn()
      }),
      ...accounts.map(a => loadAccount(a, from, to)),
      ...linked.map(l => links.load(l, from, to)),
    ].flat())
    return { calendars: all.flatMap(r => r.calendars), events: all.flatMap(r => r.events), failed: all.flatMap(r => r.failed) }
  })
  /** One event as it is now, for a change that waited on a device. */
  app.get<{ Querystring: { calendar?: string; id?: string } }>('/api/calendar/event', async req => {
    const link = linkFor(requireUser(req).id, req.query.calendar)
    if (link) return { event: await links.read(link, req.query.id) }
    const [dav, name] = calendarOf(requireUser(req), req.query.calendar, false)
    return { event: await dav.read(name, checkName(req.query.id)) }
  })
  app.put<{ Body: Body }>('/api/calendar/event', async req => {
    const { calendar, id, ics, etag } = req.body ?? {}
    const [dav, name] = findCalendar(req, calendar)
    return { etag: await dav.write(name, checkName(id), checkIcs(ics), etag === null ? null : text(etag, 'ETag')) }
  })
  app.put<{ Body: Body }>('/api/calendar/event/split', async req => {
    const { calendar, id, ics, etag, next } = req.body ?? {}
    const [dav, name] = findCalendar(req, calendar)
    const n = next as Record<string, unknown> | null | undefined
    await dav.split(name, { id: checkName(id), ics: checkIcs(ics), etag: text(etag, 'ETag') }, { id: checkName(n?.id), ics: checkIcs(n?.ics) })
    return { ok: true }
  })
  app.delete<{ Querystring: { calendar?: string; id?: string; etag?: string } }>('/api/calendar/event', async req => {
    const [dav, name] = findCalendar(req, req.query.calendar)
    await dav.remove(name, checkName(req.query.id), text(req.query.etag, 'ETag'))
    return { ok: true }
  })
  app.get('/api/calendar-accounts', async req =>
    store.calendarAccounts(requireUser(req).id).map(a => ({ id: a.id, name: a.name, url: a.baseUrl, username: a.username, readOnly: a.readOnly })))
  app.post<{ Body: Body }>('/api/calendar-accounts', strict, async req => {
    const user = requireUser(req)
    const b = req.body ?? {}
    const name = text(b.name, 'Name', 60).trim()
    const url = text(b.url, 'Address', 2000).trim()
    const [username, password] = [text(b.username, 'Username').trim(), text(b.password, 'Password')]
    if (!name) throw new HttpError(400, 'Name is missing or invalid')
    if (opts.lockCalendars && serverUrl(url).origin !== opts.lockCalendars) throw new HttpError(403, 'Development mode only uses the made-up school calendar')
    const { baseUrl, only, calendars } = await findCalendars(url, username, password)
    store.addCalendarAccount(user.id, { name, baseUrl, only, username, password, readOnly: b.readOnly === true })
    return { calendars: calendars.map(c => c.name) }
  })
  app.delete<{ Querystring: { id?: string } }>('/api/calendar-accounts', async req => {
    store.removeCalendarAccount(requireUser(req).id, Number(req.query.id) || 0)
    return { ok: true }
  })
  // The link is a secret, so the browser only gets the name of its server.
  app.get('/api/calendar-links', async req => linksOf(requireUser(req).id).map(l => ({ id: l.id, name: l.name, host: new URL(l.url).host })))
  app.post<{ Body: Body }>('/api/calendar-links', strict, async req => {
    const user = requireUser(req)
    const b = req.body ?? {}
    const wanted = b.name === '' || b.name === undefined ? '' : text(b.name, 'Name', 60).trim()
    const { url, name: own } = await links.look(text(b.url, 'Address', 4000))
    const known = linksOf(user.id)
    const same = known.find(l => l.url === url)
    if (!same && known.length >= 20) throw new HttpError(400, 'There are too many calendar links')
    const name = wanted || own || new URL(url).hostname
    store.saveConnection(user.id, 'ics', { name, url }, same?.id)
    return { name }
  })
  app.delete<{ Querystring: { id?: string } }>('/api/calendar-links', async req => {
    const user = requireUser(req)
    const id = Number(req.query.id) || 0
    const link = linksOf(user.id).find(l => l.id === id)
    if (link) links.forget(link.url)
    store.removeConnection(user.id, 'ics', id)
    return { ok: true }
  })

  // ---- Attachments ----
  const large = { bodyLimit: 200 * 1024 * 1024 }
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_req, body, done) => done(null, body))
  app.get<{ Querystring: { path?: string; v?: string } }>('/api/attachment', async (req, reply) => {
    const path = checkAttachmentPath(req.query.path)
    const file = await requireDav(req).stream(path)
    const type = mediaType(path)
    const etag = cleanEtag(file.headers.get('etag') ?? '')
    const length = file.headers.get('content-length')
    if (length && !file.headers.get('content-encoding')) reply.header('Content-Length', length)
    return reply.type(type ?? 'application/octet-stream').headers({
      'Content-Disposition': `${type ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(path.split('/').at(-1)!).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16))}`,
      // The address contains the version, so the browser may keep the file, also for offline use. Logging out clears it.
      'Cache-Control': etag && req.query.v === etag ? 'private, max-age=31536000, immutable' : 'private, no-cache',
      // An SVG opened on its own could otherwise run scripts with access to the notes.
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; media-src 'self'; frame-ancestors 'none'; sandbox",
    }).send(file.body ? Readable.fromWeb(file.body as import('node:stream/web').ReadableStream) : '')
  })
  // A link in a new tab, so problems are shown as text.
  app.get<{ Querystring: { path?: string } }>('/api/nextcloud', async (req, reply) => {
    const user = requireUser(req)
    const home = nextcloudHome(store.getVault(user.id)?.baseUrl ?? '', (store.getPreferences(user.id) as { nextcloudUrl?: unknown }).nextcloudUrl)
    try {
      if (!home) throw new HttpError(409, 'The notes are not in Nextcloud')
      return await reply.redirect(await nextcloudLink(requireDav(req), home, checkAttachmentPath(req.query.path)))
    } catch (e) {
      if (!(e instanceof Error)) throw e
      return reply.code(e instanceof DavError && e.status === 404 ? 404 : 502).type('text/plain; charset=utf-8').send(e.message)
    }
  })
  app.delete<{ Querystring: { path?: string; etag?: string } }>('/api/attachment', async req => {
    const path = checkAttachmentPath(req.query.path)
    const kept = await discardFile(requireDav(req), store, vaultOf(req), path, text(req.query.etag, 'ETag'))
    quietly(req, () => store.forgetFileTexts(...vaultOf(req), [path]))
    return { ok: true, kept }
  })
  app.post<{ Body: unknown; Querystring: { path?: string } }>('/api/attachment', large, async req => {
    const dav = requireDav(req)
    const path = checkAttachmentPath(req.query.path)
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, 'The file is empty')
    if (path.includes('/')) await dav.mkdirs(path.split('/').slice(0, -1).join('/'))
    return { path: await addAttachment(dav, path, req.body) }
  })

  // Marks in a PDF, or a drawing. Never over a version that the user has not seen.
  app.put<{ Body: unknown; Querystring: { path?: string; etag?: string } }>('/api/attachment', large, async req => {
    const dav = requireDav(req)
    const path = checkAttachmentPath(req.query.path)
    const etag = text(req.query.etag, 'ETag')
    const isDrawing = /\.svg$/i.test(path)
    if (!isPdf(path) && !isDrawing) throw new HttpError(400, 'Only PDF files and drawings can be changed here')
    if (isDrawing && (!Buffer.isBuffer(req.body) || !/^<svg [^>]*data-topaz-drawing="1"/.test(req.body.subarray(0, 1024).toString()))) throw new HttpError(400, 'This is not a drawing')
    if (!isDrawing && (!Buffer.isBuffer(req.body) || !req.body.subarray(0, 1024).includes('%PDF-'))) throw new HttpError(400, 'This is not a PDF file')
    let now: string | null
    const body = req.body as Buffer
    try { now = await dav.write(path, body, etag) } catch (e) {
      if (e instanceof PreconditionFailed || (e instanceof DavError && e.status === 404)) throw new HttpError(409, 'This file was changed in the meantime')
      throw e
    }
    const size = body.length
    // Some servers do not say which version they have made of it.
    now ??= (await dav.list(path.split('/').slice(0, -1).join('/'))).find(e => e.path === path && e.size === size)?.etag ?? null
    if (!now) throw new HttpError(502, 'The WebDAV server sends no ETags, so conflicts could not be detected')
    const [user, vault] = vaultOf(req)
    return { etag: now, size, text: store.keepFileText(user, vault, path, etag, now, size) }
  })

  // ---- Flashcards ----
  app.get('/api/card-settings', async req => {
    try {
      const { content } = await requireDav(req).read(CARD_SETTINGS)
      return { settings: JSON.parse(content).settings ?? null }
    } catch (e) {
      if (e instanceof DavError && e.status === 404) return { settings: null }
      if (e instanceof SyntaxError) throw new HttpError(422, 'The settings of the Spaced Repetition plugin could not be read')
      throw e
    }
  })
  /** Reads the cards and stores their images and audio in the vault. The browser then writes the notes. */
  app.post<{ Body: unknown }>('/api/apkg/import', large, async (req, reply) => {
    const dav = requireDav(req)
    if (!Buffer.isBuffer(req.body)) throw new HttpError(400, 'The file is missing')
    const deck = readApkg(req.body)
    async function* work() {
      const names = [...new Set(deck.media.values())]
      const stored = new Map<string, string>()
      if (names.length) await dav.mkdirs(MEDIA_FOLDER)
      let done = 0
      const store = async (f: { name: string; data: Uint8Array }) => {
        const name = f.name.replace(/[\\/:*?"<>|#^[\]\x00-\x1f]/g, '-').replace(/^\.+/, '') || 'file'
        if (/\.md$/i.test(name) || !f.data.length) return
        try { stored.set(f.name, await addAttachment(dav, `${MEDIA_FOLDER}/${name}`, Buffer.from(f.data))) } catch (e) {
          // One bad file name must not stop the rest, but a missing server should.
          if (e instanceof DavError && (e.status === 0 || e.status >= 500)) throw e
        }
      }
      let batch: Promise<void>[] = []
      let bytes = 0
      for (const f of deck.files(names)) {
        const one = store(f)
        // If the next file is damaged, nobody waits for this one any more, and its failure would end the whole server.
        one.catch(() => {})
        batch.push(one)
        bytes += f.data.length
        if (batch.length < 4 && bytes < 50 * 1024 * 1024) continue
        await Promise.all(batch)
        done += batch.length
        batch = []
        bytes = 0
        yield { done, total: names.length }
      }
      await Promise.all(batch)
      const media = Object.fromEntries([...deck.media].flatMap(([ref, name]) => (stored.has(name) ? [[ref, stored.get(name)!]] : [])))
      yield { result: { notes: deck.notes, media, missingMedia: names.length - stored.size } }
    }
    return ndjson(req, reply, work())
  })
  app.post<{ Body: Body }>('/api/apkg/export', large, async (req, reply) => {
    requireUser(req)
    const { notes, media = [] } = req.body ?? {}
    if (!isExport(notes) || !Array.isArray(media) || !media.every(m => typeof m?.name === 'string')) throw new HttpError(400, 'There are no valid cards to export')
    const files: { name: string; data: Buffer }[] = []
    if (media.length) {
      const dav = requireDav(req)
      const wanted = media.map(m => ({ name: String(m.name), path: checkAttachmentPath(m.path) }))
      let total = 0
      for (let i = 0; i < wanted.length; i += 4) {
        const batch = (await Promise.all(wanted.slice(i, i + 4).map(async m => {
          try { return [{ name: m.name, data: await dav.readBinary(m.path) }] } catch (e) {
            if (e instanceof DavError && e.status === 404) return []
            throw e
          }
        }))).flat()
        for (const f of batch) {
          total += f.data.length
          if (total > 150 * 1024 * 1024) throw new HttpError(413, 'This deck is too large')
          files.push(f)
        }
      }
    }
    return reply.type('application/octet-stream').header('Content-Disposition', `attachment; filename="${exportName()}"`)
      .send(Buffer.from(writeApkg(notes, files)))
  })

  /** Sends one JSON object per line as they come, and at the end either "done" or an error. */
  function ndjson(req: FastifyRequest, reply: FastifyReply, items: AsyncIterable<object>) {
    async function* lines() {
      try {
        for await (const x of items) yield JSON.stringify(x) + '\n'
        yield '{"done":true}\n'
      } catch (e) {
        const known = e instanceof AiError || e instanceof ApkgError || e instanceof DavError
        if (!known) req.log.error(e)
        yield JSON.stringify({ error: known ? e.message : 'Something went wrong' }) + '\n'
      }
    }
    // The headers keep reverse proxies from holding back the answer.
    return reply.type('application/x-ndjson').headers({ 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' }).send(Readable.from(lines()))
  }

  // ---- AI ----
  const mayUseClaudeCode = (user: User) => !!opts.claudeCode && !opts.lockAi && user.username.toLowerCase() === opts.claudeCode.user.toLowerCase()
  /** Claude Code runs with the sign-in of one person, so each use is checked. */
  const ready = <T extends AiConfig>(user: User, c: T): T => {
    if (c.provider !== 'claude-code') return c
    if (!mayUseClaudeCode(user)) throw new HttpError(403, 'Claude Code is not turned on for this account')
    return { ...c, program: findClaudeCode(opts.claudeCode!.path) ?? undefined }
  }
  /** Where Claude Code works in the full mode: only in a folder that the user chose on this computer. */
  const fullFolder = (user: User): string | null => (opts.approve && mayUseClaudeCode(user) && isLocal(store.getVault(user.id)?.baseUrl ?? '') ? store.localFolder(user.id) : null)
  async function* fullMode(req: FastifyRequest, ai: AiConfig, turns: Turn[], signal: AbortSignal) {
    const folder = fullFolder(requireUser(req))
    if (ai.provider !== 'claude-code' || turns.some(t => t.role === 'assistant' && t.service !== 'claude-full')) throw new AiError('The AI was changed in the settings. Start a new chat to use it')
    if (!folder) throw new AiError('The full mode is only in the desktop app, with notes in a folder on this computer')
    const { session, question } = forFull(turns)
    const full = { auto: (req.body as Body | undefined)?.auto === true, program: ai.program, model: ai.model, effort: readStyle((req.body as Body | undefined)?.style).effort, folder, copies: join(opts.dataDir, 'before-claude'), session, approve: opts.approve! }
    for await (const p of askFull({ ...full, onNote: (path, before) => quietly(req, () => store.addVersion(...vaultOf(req), path, before, '')) }, question, signal)) {
      yield 'session' in p ? { answer: { role: 'assistant', service: 'claude-full', raw: p }, calls: [] } : p
    }
  }
  const requireAi = (req: FastifyRequest): AiConfig => {
    const user = requireUser(req)
    const ai = store.getAi(user.id)
    if (!ai) throw new HttpError(409, 'No AI is set up yet')
    return ready(user, ai)
  }
  const chosenAi = (req: FastifyRequest, id: unknown): AiConfig => {
    const user = requireUser(req)
    const ai = store.getAi(user.id, text(id, 'Connection', 40))
    if (!ai) throw new HttpError(404, 'This AI is not set up')
    return ready(user, ai)
  }
  const aiConfig = (req: FastifyRequest<{ Body: Body }>): SavedAi => {
    const user = requireUser(req).id
    if (opts.lockAi) throw new HttpError(403, 'Development mode only uses the mock AI')
    const b = req.body ?? {}
    const provider = b.provider
    if (provider === 'claude-code') return ready(requireUser(req), { id: provider, name: '', provider, baseUrl: NO_ADDRESS, apiKey: '', model: String(b.model ?? '').trim() })
    if (provider !== 'anthropic' && provider !== 'gemini' && provider !== 'openai' && provider !== 'ollama') throw new HttpError(400, 'Unknown AI provider')
    // Several servers of one's own can be saved. Each has a name, and all of them speak like OpenAI.
    const own = provider === 'openai' && b.name !== undefined
    const name = own ? text(b.name, 'Name', 60).trim() : ''
    const id = !own ? provider : b.id ? text(b.id, 'Connection', 40) : `own-${randomUUID()}`
    const old = store.getAi(user, id)
    if (own && (!name || (b.id && !old?.name))) throw new HttpError(name ? 404 : 400, name ? 'This AI is not set up' : 'The name is missing')
    if (own && !old && store.savedAis(user).length >= 30) throw new HttpError(400, 'There are too many AI connections')
    const baseUrl = provider === 'gemini' ? '' : String(b.baseUrl ?? '').trim().replace(/\/+$/, '')
    if (baseUrl && !/^https?:\/\/[^\s@]+$/.test(baseUrl)) throw new HttpError(400, 'The address must be a plain http(s) URL')
    if (own && !baseUrl) throw new HttpError(400, 'The address is missing')
    let apiKey = String(b.apiKey ?? '').trim()
    // A saved key is only reused for the address it was saved for, never sent somewhere else.
    if (!apiKey && old?.baseUrl === baseUrl) apiKey = old.apiKey
    if (!apiKey && provider !== 'ollama' && !(provider === 'openai' && baseUrl)) throw new HttpError(400, 'The API key is missing')
    return { id, name, provider, baseUrl, apiKey, model: String(b.model ?? '').trim() }
  }
  app.get('/api/ai', async req => {
    const user = requireUser(req)
    const { id } = user
    const ai = store.getAi(id)
    const shown = ({ apiKey, ...c }: SavedAi) => ({ ...c, hasKey: apiKey !== '' })
    return {
      locked: !!opts.lockAi, defaultModel: DEFAULT_MODEL,
      claudeCode: !mayUseClaudeCode(user) ? null : findClaudeCode(opts.claudeCode!.path) ? 'found' : 'missing',
      full: fullFolder(user) !== null,
      saved: store.savedAis(id).map(shown), ai: ai && shown(ai),
    }
  })
  app.post<{ Body: Body }>('/api/ai/models', async req => ({ models: await listModels(aiConfig(req)) }))
  app.put<{ Body: Body }>('/api/ai', async req => {
    const config = aiConfig(req)
    text(config.model, 'Model', 200)
    store.setAi(requireUser(req).id, config)
    return { id: config.id }
  })
  /** Changes to another service that was set up before. */
  app.post<{ Body: Body }>('/api/ai/use', async req => {
    const { id } = requireUser(req)
    const saved = store.getAi(id, text(req.body?.id, 'Connection', 40))
    if (!saved) throw new HttpError(404, 'This AI is not set up')
    store.setAi(id, saved)
    return { ok: true }
  })
  app.delete<{ Querystring: { id?: string } }>('/api/ai', async req => {
    const { id } = requireUser(req)
    if (opts.lockAi) throw new HttpError(403, 'Development mode only uses the mock AI')
    store.removeAi(id, text(req.query.id, 'Connection', 40))
    return { ok: true }
  })
  /** Stops the AI when the browser goes away, so nobody pays for an answer no one reads. */
  const abortOnClose = (reply: FastifyReply) => {
    const c = new AbortController()
    reply.raw.on('close', () => c.abort())
    return c.signal
  }
  app.post<{ Body: Body }>('/api/ai/chat', async (req, reply) => {
    const ai = requireAi(req)
    const c = (req.body?.context ?? {}) as Record<string, unknown>
    const messages = req.body?.messages
    const ok = Array.isArray(messages) && messages.length % 2 === 1 && messages.length < 200
      && messages.every((m, i) => m?.role === (i % 2 ? 'assistant' : 'user') && typeof m.content === 'string' && m.content !== '')
    if (!ok) throw new HttpError(400, 'The conversation is invalid')
    const system = tutorSystem({
      front: text(c.front, 'Question', 100_000), back: text(c.back, 'Answer', 100_000),
      note: String(c.note ?? ''), title: String(c.title ?? ''), excerpt: c.excerpt === true,
    })
    const history: ChatMessage[] = messages.map((m: ChatMessage) => ({ role: m.role, content: m.content }))
    const signal = abortOnClose(reply)
    async function* parts() { for await (const t of chat(ai, system, history, signal, readStyle(req.body?.style))) yield { text: t } }
    return ndjson(req, reply, parts())
  })
  app.post<{ Body: Body }>('/api/ai/assistant', async (req, reply) => {
    const ai = requireAi(req)
    const turns = checkTurns(req.body?.turns)
    const own = checkOwnTools(req.body?.tools)
    if (!turns || !own) throw new HttpError(400, 'The conversation is invalid')
    if (req.body?.full === true || turns.some(t => t.role === 'assistant' && t.service === 'claude-full')) return ndjson(req, reply, fullMode(req, ai, turns, abortOnClose(reply)))
    return ndjson(req, reply, respond(ai, turns, abortOnClose(reply), readStyle(req.body?.style), own))
  })
  /** A piece of a recording as WAV. It goes to the service chosen for it, which may be another one than for questions. */
  app.post<{ Querystring: { ai?: string; model?: string; language?: string } }>('/api/ai/transcribe', async (req, reply) => {
    const c = chosenAi(req, req.query.ai)
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, 'The recording is missing')
    const language = /^[a-z]{2}$/.test(req.query.language ?? '') ? req.query.language! : ''
    return { text: await transcribe(c, (req.query.model ?? '').trim().slice(0, 200) || 'whisper-1', req.body, language, abortOnClose(reply)) }
  })
  /** A picture or a scanned page as JPEG. The app has made it small enough before. */
  app.post<{ Querystring: { ai?: string; model?: string } }>('/api/ai/read-picture', { bodyLimit: 7_000_000 }, async (req, reply) => {
    const c = chosenAi(req, req.query.ai)
    if (!Buffer.isBuffer(req.body) || req.body.length > 7_000_000 || req.body.subarray(0, 3).toString('hex') !== 'ffd8ff') throw new HttpError(400, 'The picture is missing or too large')
    return { text: await readPicture(c, (req.query.model ?? '').trim().slice(0, 200), req.body, abortOnClose(reply)) }
  })
  /** Texts that were read from pictures and PDF files, so that every device can search them and each is only read once. */
  app.get<{ Querystring: { since?: string } }>('/api/file-texts', async req => store.fileTexts(...vaultOf(req), Math.max(0, Math.floor(Number(req.query.since)) || 0)))
  app.put<{ Body: Body }>('/api/file-texts', async req => {
    const { path, etag, size, pages } = req.body ?? {}
    const ok = Array.isArray(pages) && pages.length <= 5000 && pages.every(p => p === null || typeof p === 'string') && pages.reduce((n: number, p) => n + (p?.length ?? 0), 0) <= 5_000_000
    if (!ok || typeof etag !== 'string' || etag.length > 500 || !Number.isSafeInteger(size)) throw new HttpError(400, 'The text is invalid')
    return store.putFileText(...vaultOf(req), { path: checkPath(text(path, 'Path', 2000)), etag, size: size as number, pages: pages as (string | null)[] })
  })
  app.post<{ Body: Body }>('/api/file-texts/forget', async req => {
    const paths = req.body?.paths
    if (paths !== undefined && !(Array.isArray(paths) && paths.length <= 10_000 && paths.every(p => typeof p === 'string'))) throw new HttpError(400, 'Invalid path')
    store.forgetFileTexts(...vaultOf(req), paths as string[] | undefined)
    return { ok: true }
  })
  /** For the search by meaning: up to 64 pieces of notes, or what is searched for. */
  app.post<{ Body: Body }>('/api/ai/embed', async (req, reply) => {
    const c = chosenAi(req, req.body?.ai)
    const texts = req.body?.texts
    if (!Array.isArray(texts) || !texts.length || texts.length > 64 || !texts.every(x => typeof x === 'string' && x.trim() && x.length <= 8000)) throw new HttpError(400, 'The text is invalid')
    const { dims, vectors } = await embed(c, text(req.body?.model, 'Model', 200), req.body?.kind === 'query' ? 'query' : 'note', texts, abortOnClose(reply))
    return { dims, vectors: vectors.toString('base64') }
  })
  app.post<{ Body: Body }>('/api/ai/cards', async (req, reply) => {
    const ai = requireAi(req)
    const existing = Array.isArray(req.body?.existing) ? req.body.existing.filter(x => typeof x === 'string') : []
    const passages = req.body?.passages
    if (Array.isArray(passages) && (!passages.length || passages.length > 200 || JSON.stringify(passages).length > 400_000)) throw new HttpError(400, 'That is too much text at once. Choose fewer pages')
    const from = Array.isArray(passages) ? passages.map(p => text(p, 'Text', 400_000)) : text(req.body?.note, 'Note', 400_000)
    return { cards: await draftCards(ai, from, existing, abortOnClose(reply), readStyle(req.body?.style)) }
  })
  /** A page for an exam. Each point says which passages it comes from. */
  app.post<{ Body: Body }>('/api/ai/summary', async (req, reply) => {
    const ai = requireAi(req)
    const passages = req.body?.passages
    if (!Array.isArray(passages) || !passages.length) throw new HttpError(400, 'Text is missing or invalid')
    if (passages.length > 1000 || JSON.stringify(passages).length > 500_000) throw new HttpError(400, 'That is too much text at once. Choose fewer notes')
    return { parts: await writeSummary(ai, String(req.body?.topic ?? '').replace(/\s+/g, ' ').trim().slice(0, 200), passages.map(p => text(p, 'Text', 500_000)), abortOnClose(reply), readStyle(req.body?.style)) }
  })
  /** Which goals for an exam the notes cover, and what is missing. */
  app.post<{ Body: Body }>('/api/ai/objectives', async (req, reply) => {
    const ai = requireAi(req)
    const { goals, passages } = req.body ?? {}
    if (!Array.isArray(goals) || !goals.length || !Array.isArray(passages) || !passages.length) throw new HttpError(400, 'Text is missing or invalid')
    if (goals.length > 100) throw new HttpError(400, 'Those are too many learning goals at once. Check them in parts')
    if (passages.length > 1000 || JSON.stringify([goals, passages]).length > 550_000) throw new HttpError(400, 'That is too much text at once. Choose fewer notes')
    return { goals: await checkObjectives(ai, goals.map(g => text(g, 'Text', 2000)), passages.map(p => text(p, 'Text', 500_000)), abortOnClose(reply), readStyle(req.body?.style)) }
  })
  /** The tasks of an old exam, to solve it again. */
  app.post<{ Body: Body }>('/api/ai/paper', async (req, reply) => {
    const ai = requireAi(req)
    const files = req.body?.files
    if (!Array.isArray(files) || !files.length) throw new HttpError(400, 'Text is missing or invalid')
    if (files.length > 30 || JSON.stringify(files).length > 150_000) throw new HttpError(400, 'That is too much text for one exam. Choose fewer files')
    return readPaper(ai, files.map(f => ({ name: String(f?.name ?? '').slice(0, 200), text: text(f?.text, 'Text', 150_000) })), abortOnClose(reply), readStyle(req.body?.style))
  })
  /** How good the answers to an old exam are. */
  app.post<{ Body: Body }>('/api/ai/paper/check', async (req, reply) => {
    const ai = requireAi(req)
    const tasks = req.body?.tasks
    if (!Array.isArray(tasks) || !tasks.length || tasks.length > MOST_TASKS) throw new HttpError(400, 'Text is missing or invalid')
    if (JSON.stringify(tasks).length > 400_000) throw new HttpError(400, 'That is too much text at once. Shorten your answers')
    const list = tasks.map(x => {
      const points = Number(x?.points)
      if (!(points > 0 && points <= 1000)) throw new HttpError(400, 'Points is missing or invalid')
      return { text: text(x?.text, 'Text', 100_000), points, solution: String(x?.solution ?? ''), answer: String(x?.answer ?? '') }
    })
    return { checks: await checkPaper(ai, list, abortOnClose(reply), readStyle(req.body?.style)) }
  })
  /** Suggestions for the minutes of a meeting, from its note with the transcript. */
  app.post<{ Body: Body }>('/api/ai/minutes', async (req, reply) => {
    const ai = requireAi(req)
    const day = new Date(text(req.body?.day, 'Day', 10) + 'T12:00:00Z')
    if (Number.isNaN(day.getTime())) throw new HttpError(400, 'Day is missing or invalid')
    const note = text(req.body?.note, 'Text', 5_000_000)
    if (note.length > 500_000) throw new HttpError(400, 'That is too much text at once. Choose fewer notes')
    const weekday = new Intl.DateTimeFormat('en', { weekday: 'long', timeZone: 'UTC' }).format(day)
    return writeMinutes(ai, String(req.body?.title ?? '').slice(0, 200), `${weekday}, ${day.toISOString().slice(0, 10)}`, note, abortOnClose(reply), readStyle(req.body?.style))
  })
  /** Suggestions for a card that is often answered wrong. */
  app.post<{ Body: Body }>('/api/ai/improve', async (req, reply) => {
    const ai = requireAi(req)
    const b = req.body ?? {}
    const side = (v: unknown, name: string) => text(v, name, 100_000)
    const others = Array.isArray(b.others) ? b.others.slice(0, 50).map(o => ({ front: side(o?.front, 'Question'), back: side(o?.back, 'Answer') })) : []
    const card = { front: side(b.front, 'Question'), back: side(b.back, 'Answer'), others, note: String(b.note ?? '').slice(0, 400_000), title: String(b.title ?? '') }
    return improveCard(ai, card, abortOnClose(reply), readStyle(b.style))
  })

  deletedFileRoutes(app, { store, vaultOf, davOf: requireDav })
  accountRoutes(app, { store, locked: !!opts.lockVault, strict, confirmPassword, startSession, userOf: requireUser })
  shareRoutes(app, { store, trees, vaultOf, davOf: requireDav })
  todoRoutes(app, { store, userOf: req => requireUser(req).id, calendars: id => vaultCalendars({ id }) })
  connectedRoutes(app, { store, userOf: req => requireUser(req).id, only: opts.lockTools })

  app.addHook('onSend', async (_req, reply) => {
    reply.headers({
      // CodeMirror adds its styles at run time, hence 'unsafe-inline' for styles only.
      'Content-Security-Policy': reply.getHeader('Content-Security-Policy') ?? "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      'Cross-Origin-Resource-Policy': 'same-origin',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    })
  })
  const access = new Access(store, trees, e => app.log.error(e))
  app.addHook('onClose', async () => access.close())
  await app.register(async v1 => accessRoutes(v1, access), { prefix: '/api/v1' })
  await app.register(async mcp => mcpRoutes(mcp, access), { prefix: '/api/mcp' })
  if (opts.webDir) await app.register(fastifyStatic, { root: opts.webDir, preCompressed: true })
  return { app, store, reminders, backups, setupCode }
}
