import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto'
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'
import type { AiConfig, Provider } from './ai.ts'
import type { ExportNote } from './apkg.ts'
import type { CalendarAccount } from './calendarAccounts.ts'
import type { Login, LoginFrom } from './logins.ts'
import type { Reminder } from './reminders.ts'
import type { Offsite, OffsiteState } from './offsite.ts'
import { isLocal, localUrl, LocalVault } from './localVault.ts'
import { WebDav, type DavConfig } from './webdav.ts'

/** `id` is the provider, or "own-…" for one of several servers of the user, which all speak like OpenAI. */
export interface SavedAi extends AiConfig { id: string; name: string }

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number, o: ScryptOptions) => Promise<Buffer>
/** How much work a password takes: 32 MB, three times. That is what OWASP recommends, and about a tenth of a second. */
const WORK = [15, 8, 3] as const
const work = ([n, r, p]: readonly [number, number, number]): ScryptOptions => ({ N: 2 ** n, r, p, maxmem: 256 * 2 ** n * r })
async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  return ['scrypt', ...WORK, salt.toString('hex'), (await scryptAsync(password, salt, 64, work(WORK))).toString('hex')].join(':')
}
/** Passwords from before December 2026 are "salt:hash", with the least work. They get the new form when they are changed. */
async function isPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split(':')
  const [salt, hash] = parts.slice(-2).map(h => Buffer.from(h, 'hex'))
  const cost = parts.length === 6 ? [Number(parts[1]), Number(parts[2]), Number(parts[3])] as const : [14, 8, 1] as const
  return timingSafeEqual(await scryptAsync(password, salt!, 64, work(cost)), hash!)
}
/** Used when verifying unknown usernames so timing matches current scrypt cost even if legacy hashes exist. */
const DUMMY_PASSWORD = ['scrypt', ...WORK, '00'.repeat(16), '00'.repeat(64)].join(':')
/** One that is easy to type: no letters and digits that look alike. */
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'
export const makePassword = () => Array.from({ length: 4 }, () => Array.from({ length: 5 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')).join('-')
const SESSION_MS = 30 * 24 * 3600_000
const hashToken = (t: string) => createHash('sha256').update(t).digest('hex')

function decrypt(key: Buffer, data: Uint8Array): string {
  const b = Buffer.from(data)
  const d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12))
  d.setAuthTag(b.subarray(12, 28))
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8')
}

/** Tries out a copy of the database and its key. Throws if a server could not be started from it. */
export function checkCopy(dir: string) {
  const key = readFileSync(join(dir, 'secret.key'))
  const db = new DatabaseSync(join(dir, 'topaz.db'), { readOnly: true })
  try {
    if (db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok') throw new Error('The copy is damaged')
    if (!db.prepare('SELECT 1 FROM users LIMIT 1').get()) throw new Error('The copy has no accounts')
    for (const v of db.prepare('SELECT password_enc FROM vaults').all() as { password_enc: Uint8Array }[]) decrypt(key, v.password_enc)
  } finally { db.close() }
}

export interface User { id: number; username: string }
/** What is written in a picture or PDF file, page by page. Null is a scanned page that nobody has read yet. No pages: the file cannot be read. */
export interface FileText { rev: number; path: string; etag: string; size: number; at: number; pages: (string | null)[] }
/** A browser that wants reminders. The token is the hash of its session. */
export interface PushDevice { token: string; endpoint: string; p256dh: string; auth: string; /** Of the texts the server writes itself. */ language?: string }

export interface Passkey { id: string; userId: number; name: string; origin: string; publicKey: Uint8Array<ArrayBuffer>; counter: number; transports: string[]; created: number; used: number | null }
export interface AccessToken {
  id: number; userId: number; name: string
  add: boolean; read: boolean
  /** The only note it may add to, or "" for the daily note. */
  note: string
  /** The only folder it may read, or "" for all. */
  folder: string
  /** Whose midnight counts for the daily note. */
  zone: string
  created: number
  /** Null if it never ends. */
  expires: number | null
  used: number | null
  usedFrom: string | null
}

/** One note that whoever has the link may read. */
export interface Share { id: number; userId: number; vault: string; path: string; created: number; expires: number; opened: number; last: number | null }

/** Flashcards that whoever has the link may study: a copy from the moment when the link was made or updated. Must match web/src/share/deck.ts. */
export interface DeckData { cards: { front: string; back: string; cloze: boolean; files: Record<string, string> }[]; anki: ExportNote[]; media: { name: string; path: string }[] }
export interface SharedDeck { id: number; userId: number; vault: string; name: string; expires: number; data: DeckData }

/** Everything is keyed by user. */
/** The areas of the app that few people need. Only new accounts start without them, so nobody loses what they use. */
const OFF_AT_FIRST = ['issues', 'mail', 'runbooks']

export class Store {
  #db: DatabaseSync
  #key: Buffer
  #dir: string

  constructor(dataDir: string) {
    this.#dir = dataDir
    mkdirSync(dataDir, { recursive: true, mode: 0o700 })
    const keyFile = join(dataDir, 'secret.key')
    if (!existsSync(keyFile)) writeFileSync(keyFile, randomBytes(32), { mode: 0o600 })
    chmodSync(keyFile, 0o600)
    this.#key = readFileSync(keyFile)
    const dbFile = join(dataDir, 'topaz.db')
    this.#db = new DatabaseSync(dbFile)
    chmodSync(dbFile, 0o600)
    this.#db.exec(`
      PRAGMA busy_timeout = 3000;
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, password TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
      -- Apart from the sessions, because an older version could not add any to a table with more columns.
      CREATE TABLE IF NOT EXISTS logins (
        token TEXT PRIMARY KEY REFERENCES sessions(token) ON DELETE CASCADE, created INTEGER NOT NULL, seen INTEGER NOT NULL,
        device TEXT NOT NULL, address TEXT NOT NULL, how TEXT NOT NULL, known INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS vaults (
        user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        base_url TEXT NOT NULL, username TEXT NOT NULL, password_enc BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS ai (
        user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        provider TEXT NOT NULL, model TEXT NOT NULL, base_url TEXT NOT NULL, key_enc BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS ai_saved (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        provider TEXT NOT NULL, model TEXT NOT NULL, base_url TEXT NOT NULL, key_enc BLOB NOT NULL, PRIMARY KEY (user_id, provider));
      INSERT OR IGNORE INTO ai_saved SELECT user_id, provider, model, base_url, key_enc FROM ai;
      -- In the two tables above, provider is the id of a connection. Own servers have a name here, so that an older version still reads the rest.
      CREATE TABLE IF NOT EXISTS ai_names (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, id TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY (user_id, id));
      CREATE TABLE IF NOT EXISTS preferences (
        user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS versions (
        id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        vault TEXT NOT NULL, path TEXT NOT NULL, at INTEGER NOT NULL, deleted INTEGER NOT NULL, content_enc BLOB NOT NULL);
      CREATE INDEX IF NOT EXISTS versions_path ON versions (user_id, vault, path, at);
      CREATE INDEX IF NOT EXISTS versions_at ON versions (user_id, at);
      -- What is written in pictures and PDF files. A new text gets a new rev, so that devices only fetch what is new.
      CREATE TABLE IF NOT EXISTS file_texts (
        rev INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        vault TEXT NOT NULL, path TEXT NOT NULL, etag TEXT NOT NULL, size INTEGER NOT NULL, at INTEGER NOT NULL, pages_enc BLOB NOT NULL, UNIQUE (user_id, vault, path));
      CREATE TABLE IF NOT EXISTS calendar_accounts (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL, base_url TEXT NOT NULL, only_calendar TEXT NOT NULL, username TEXT NOT NULL, password_enc BLOB NOT NULL, read_only INTEGER NOT NULL,
        UNIQUE (user_id, base_url, only_calendar, username));
      -- Accounts for issues and mail. What is in them depends on the kind.
      CREATE TABLE IF NOT EXISTS connections (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, data_enc BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS offsite (
        user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, place_enc BLOB NOT NULL, state TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS push_keys (id INTEGER PRIMARY KEY CHECK (id = 1), keys_enc BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS push_devices (
        token TEXT PRIMARY KEY REFERENCES sessions(token) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        endpoint TEXT NOT NULL UNIQUE, keys_enc BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS reminders (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        kind TEXT NOT NULL, at INTEGER NOT NULL, data_enc BLOB NOT NULL);
      CREATE INDEX IF NOT EXISTS reminders_at ON reminders (at);
      CREATE TABLE IF NOT EXISTS reviews (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        device TEXT NOT NULL, day TEXT NOT NULL, count INTEGER NOT NULL, again INTEGER NOT NULL, PRIMARY KEY (user_id, device, day));
      -- Only for a user who chose the folder for the notes, in the desktop app.
      CREATE TABLE IF NOT EXISTS local_folders (
        user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, path TEXT NOT NULL);
      -- "enabled" is not only in the browser, so that a plugin that was switched off stays off on all devices.
      CREATE TABLE IF NOT EXISTS plugins (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, id TEXT NOT NULL,
        code TEXT NOT NULL, enabled INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (user_id, id));
      CREATE TABLE IF NOT EXISTS passkeys (
        id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, origin TEXT NOT NULL,
        public_key BLOB NOT NULL, counter INTEGER NOT NULL, transports TEXT NOT NULL, created INTEGER NOT NULL, used INTEGER);
      CREATE TABLE IF NOT EXISTS access_tokens (
        id INTEGER PRIMARY KEY AUTOINCREMENT, hash TEXT NOT NULL UNIQUE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL,
        can_add INTEGER NOT NULL, can_read INTEGER NOT NULL, note TEXT NOT NULL, folder TEXT NOT NULL, zone TEXT NOT NULL,
        created INTEGER NOT NULL, expires INTEGER, used INTEGER, used_from TEXT);
      CREATE TABLE IF NOT EXISTS shares (
        id INTEGER PRIMARY KEY AUTOINCREMENT, hash TEXT NOT NULL UNIQUE, secret_enc BLOB NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        vault TEXT NOT NULL, path TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL, opened INTEGER NOT NULL DEFAULT 0, last INTEGER);
      CREATE TABLE IF NOT EXISTS shared_decks (
        id INTEGER PRIMARY KEY AUTOINCREMENT, hash TEXT NOT NULL UNIQUE, secret_enc BLOB NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        vault TEXT NOT NULL, deck TEXT NOT NULL, name TEXT NOT NULL, cards INTEGER NOT NULL, data_enc BLOB NOT NULL,
        created INTEGER NOT NULL, updated INTEGER NOT NULL, expires INTEGER NOT NULL, opened INTEGER NOT NULL DEFAULT 0, last INTEGER);
      CREATE TABLE IF NOT EXISTS deleted_files (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        vault TEXT NOT NULL, path TEXT NOT NULL, place TEXT NOT NULL, at INTEGER NOT NULL);
      -- With a user it is for a new password, without one for a new account.
      CREATE TABLE IF NOT EXISTS invites (
        id INTEGER PRIMARY KEY AUTOINCREMENT, hash TEXT NOT NULL UNIQUE, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, created INTEGER NOT NULL, expires INTEGER NOT NULL);
      -- The highest number any account ever had. Files and backups are kept by this number, so nobody may get that of someone else.
      CREATE TABLE IF NOT EXISTS last_account (one INTEGER PRIMARY KEY CHECK (one = 1), id INTEGER NOT NULL);
    `)
    // Added later, so older databases do not have it yet.
    if (!this.#db.prepare("SELECT 1 FROM pragma_table_info('reviews') WHERE name = 'seconds'").get()) this.#db.exec('ALTER TABLE reviews ADD COLUMN seconds INTEGER NOT NULL DEFAULT 0')
  }
  close() { this.#db.close() }

  /** Copies the database and its key into a folder, while everything goes on. Logins are left out, so none that ended comes back to life. */
  async copyTo(dir: string) {
    const file = join(dir, 'topaz.db')
    await backup(this.#db, file)
    chmodSync(file, 0o600)
    const copy = new DatabaseSync(file)
    try { copy.exec('PRAGMA journal_mode = DELETE; PRAGMA foreign_keys = ON; DELETE FROM sessions') } finally { copy.close() }
    copyFileSync(join(this.#dir, 'secret.key'), join(dir, 'secret.key'))
    chmodSync(join(dir, 'secret.key'), 0o600)
  }
  vaultUsers(): number[] { return (this.#db.prepare('SELECT user_id FROM vaults ORDER BY user_id').all() as { user_id: number }[]).map(r => r.user_id) }
  user(id: number): User | null {
    const row = this.#db.prepare('SELECT id, username FROM users WHERE id = ?').get(id) as User | undefined
    return row ? { id: row.id, username: row.username } : null
  }

  plugins(userId: number): { id: string; code: string; on: boolean }[] {
    return (this.#db.prepare('SELECT id, code, enabled FROM plugins WHERE user_id = ? ORDER BY id').all(userId) as { id: string; code: string; enabled: number }[])
      .map(({ id, code, enabled }) => ({ id, code, on: enabled === 1 }))
  }
  /** A new version keeps what the plugin has stored. */
  savePlugin(userId: number, id: string, code: string) {
    this.#db.prepare(`INSERT INTO plugins VALUES (?, ?, ?, 1, '{}') ON CONFLICT (user_id, id) DO UPDATE SET code = excluded.code, enabled = 1`).run(userId, id, code)
  }
  switchPlugin(userId: number, id: string, on: boolean) { return this.#db.prepare('UPDATE plugins SET enabled = ? WHERE user_id = ? AND id = ?').run(on ? 1 : 0, userId, id).changes > 0 }
  removePlugin(userId: number, id: string) { this.#db.prepare('DELETE FROM plugins WHERE user_id = ? AND id = ?').run(userId, id) }
  pluginData(userId: number, id: string): string { return (this.#db.prepare('SELECT data FROM plugins WHERE user_id = ? AND id = ?').get(userId, id) as { data: string } | undefined)?.data ?? '{}' }
  setPluginData(userId: number, id: string, data: string) { return this.#db.prepare('UPDATE plugins SET data = ? WHERE user_id = ? AND id = ?').run(data, userId, id).changes > 0 }
  /** The desktop app has only one. */
  firstUser(): User | null { return (this.#db.prepare('SELECT id, username FROM users ORDER BY id LIMIT 1').get() as unknown as User | undefined) ?? null }
  hasUsers() { return this.#db.prepare('SELECT 1 FROM users LIMIT 1').get() !== undefined }

  #tx<T>(fn: () => T): T {
    this.#db.exec('BEGIN IMMEDIATE')
    try { const out = fn(); this.#db.exec('COMMIT'); return out } catch (e) { this.#db.exec('ROLLBACK'); throw e }
  }
  async createUser(username: string, password: string): Promise<User> { const hash = await hashPassword(password); return this.#tx(() => this.#addUser(username, hash)) }
  /** Atomically creates the very first account, returning null if one was created concurrently. */
  async setupFirstUser(username: string, password: string): Promise<User | null> {
    const hash = await hashPassword(password)
    return this.#tx(() => (this.hasUsers() ? null : this.#addUser(username, hash)))
  }
  #addUser(username: string, hash: string): User {
    const { id } = this.#db.prepare('SELECT 1 + max(coalesce((SELECT max(id) FROM users), 0), coalesce((SELECT id FROM last_account), 0)) AS id').get() as { id: number }
    this.#db.prepare('INSERT INTO users (id, username, password) VALUES (?, ?, ?)').run(id, username, hash)
    this.#db.prepare('INSERT OR REPLACE INTO last_account VALUES (1, ?)').run(id)
    this.changePreferences(id, { areasOff: OFF_AT_FIRST, simple: true, welcome: true, newCards: '20' })
    return { id, username }
  }
  /** All accounts, and when each was last used. */
  users(): (User & { seen: number | null })[] {
    return (this.#db.prepare('SELECT u.id, u.username, (SELECT max(l.seen) FROM sessions s JOIN logins l ON l.token = s.token WHERE s.user_id = u.id) AS seen FROM users u ORDER BY u.id').all() as { id: number; username: string; seen: number | null }[])
      .map(r => ({ id: r.id, username: r.username, seen: r.seen }))
  }
  /** Whoever set up the server looks after the other accounts. */
  isFirst(userId: number) { return this.firstUser()?.id === userId }
  /** Deletes an account with all that is stored for it. Its notes on this server are only put aside. Answers in which folder, if there are any. */
  removeUser(userId: number): string | null {
    const removed = this.#db.prepare('DELETE FROM users WHERE id = ?').run(userId).changes > 0
    if (!removed) return null
    const files = join(this.#dir, 'files', String(userId))
    if (!existsSync(files)) return null
    const kept = `files/removed-${userId}-${Date.now()}`
    renameSync(files, join(this.#dir, kept))
    return kept
  }
  endSessions(userId: number) { this.#db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId) }

  // ---- Invitations. Only a fingerprint is stored, so the link can be shown once. ----
  addInvite(userId: number | null, expires: number, now = Date.now()): string {
    const secret = randomBytes(32).toString('base64url')
    // A new link for the same person replaces the one before.
    if (userId !== null) this.#db.prepare('DELETE FROM invites WHERE user_id = ?').run(userId)
    this.#db.prepare('INSERT INTO invites (hash, user_id, created, expires) VALUES (?, ?, ?, ?)').run(hashToken(secret), userId, now, expires)
    return secret
  }
  invites(now = Date.now()): { id: number; username: string | null; created: number; expires: number }[] {
    this.#db.prepare('DELETE FROM invites WHERE expires <= ?').run(now)
    return (this.#db.prepare('SELECT i.id, u.username, i.created, i.expires FROM invites i LEFT JOIN users u ON u.id = i.user_id ORDER BY i.id').all() as { id: number; username: string | null; created: number; expires: number }[]).map(r => ({ ...r }))
  }
  invite(secret: string, now = Date.now()): { id: number; userId: number | null; username: string | null } | null {
    const row = this.#db.prepare('SELECT i.id, i.user_id AS userId, u.username FROM invites i LEFT JOIN users u ON u.id = i.user_id WHERE i.hash = ? AND i.expires > ?').get(hashToken(secret), now) as { id: number; userId: number | null; username: string | null } | undefined
    return row ?? null
  }
  removeInvite(id: number) { this.#db.prepare('DELETE FROM invites WHERE id = ?').run(id) }
  /** Works once. */
  async useInvite(secret: string, username: string, password: string): Promise<User | 'gone' | 'taken'> {
    const hash = await hashPassword(password)
    // From here on nothing waits, so two at the same time cannot both use it.
    return this.#tx(() => {
      const invite = this.invite(secret)
      if (!invite) return 'gone'
      if (invite.userId !== null) {
        this.#db.prepare('UPDATE users SET password = ? WHERE id = ?').run(hash, invite.userId)
        this.endSessions(invite.userId)
        this.removeInvite(invite.id)
        return this.user(invite.userId)!
      }
      if (this.#db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) return 'taken'
      this.removeInvite(invite.id)
      return this.#addUser(username, hash)
    })
  }

  // ---- Deleted files, which wait in a hidden folder of the vault (deletedFiles.ts) ----
  keepsVersions(userId: number) { return this.#versionDays(userId) > 0 }
  addDeletedFile(userId: number, vault: string, path: string, place: string, now = Date.now()) {
    this.#db.prepare('INSERT INTO deleted_files (user_id, vault, path, place, at) VALUES (?, ?, ?, ?, ?)').run(userId, vault, path, place, now)
  }
  deletedFiles(userId: number, vault: string): { id: number; path: string; place: string; at: number }[] {
    return this.#db.prepare('SELECT id, path, place, at FROM deleted_files WHERE user_id = ? AND vault = ? ORDER BY at DESC, id DESC').all(userId, vault) as { id: number; path: string; place: string; at: number }[]
  }
  forgetDeletedFile(userId: number, id: number) { this.#db.prepare('DELETE FROM deleted_files WHERE user_id = ? AND id = ?').run(userId, id) }

  async setPassword(userId: number, password: string) {
    this.#db.prepare('UPDATE users SET password = ? WHERE id = ?').run(await hashPassword(password), userId)
  }

  async verifyUser(username: string, password: string): Promise<User | null> {
    const row = this.#db.prepare('SELECT id, username, password FROM users WHERE username = ?').get(username) as
      { id: number; username: string; password: string } | undefined
    // Constant work for unknown names, independent of legacy password hashes.
    const ok = await isPassword(password, row?.password ?? DUMMY_PASSWORD)
    return ok && row ? { id: row.id, username: row.username } : null
  }

  createSession(userId: number, from: LoginFrom = { device: '', address: '', how: 'password' }, now = Date.now()): string {
    const token = randomBytes(32).toString('base64url')
    const hashed = hashToken(token)
    this.#tx(() => {
      this.#db.prepare('DELETE FROM sessions WHERE expires < ?').run(now)
      // Without another device, nobody could be asked whether this one is known.
      const known = !this.#db.prepare('SELECT 1 FROM sessions WHERE user_id = ?').get(userId)
      this.#db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(hashed, userId, now + SESSION_MS)
      this.#db.prepare('INSERT INTO logins VALUES (?, ?, ?, ?, ?, ?, ?)').run(hashed, now, now, from.device, from.address, from.how, known ? 1 : 0)
    })
    return token
  }
  sessionUser(token: string): User | null {
    const row = this.#db.prepare(
      'SELECT u.id, u.username FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires > ?',
    ).get(hashToken(token), Date.now()) as User | undefined
    return row ? { id: row.id, username: row.username } : null
  }
  /** Whoever uses Topaz stays logged in. A login ends 30 days after it was last used. True if it was extended. */
  renewSession(token: string, now = Date.now()): boolean {
    return this.#db.prepare('UPDATE sessions SET expires = ? WHERE token = ? AND expires > ? AND expires < ?').run(now + SESSION_MS, hashToken(token), now, now + SESSION_MS - 86_400_000).changes > 0
  }
  /** Logs out every other device. */
  keepOnlySession(userId: number, token: string) { this.#db.prepare('DELETE FROM sessions WHERE user_id = ? AND token <> ?').run(userId, hashToken(token)) }
  /** Remembers when and from where a device was last used. Those from before there was a list are added to it. */
  noteLogin(token: string, device: string, address: string, now = Date.now()) {
    this.#db.prepare(`INSERT INTO logins VALUES (?, 0, ?, ?, ?, 'password', 1)
      ON CONFLICT (token) DO UPDATE SET seen = excluded.seen, device = excluded.device, address = excluded.address`).run(hashToken(token), now, device, address)
  }
  /** The id is a part of a fingerprint of the cookie. Nobody can log in with it. */
  logins(userId: number, token: string, now = Date.now()): (Login & { here: boolean })[] {
    const rows = this.#db.prepare('SELECT s.token, l.created, l.seen, l.device, l.address, l.how, l.known FROM sessions s LEFT JOIN logins l ON l.token = s.token WHERE s.user_id = ? AND s.expires > ? ORDER BY l.seen DESC').all(userId, now) as
      ({ token: string } & { [K in 'created' | 'seen' | 'known']: number | null } & { device: string | null; address: string | null; how: Login['how'] | null })[]
    return rows.map(r => ({ id: r.token.slice(0, 16), here: r.token === hashToken(token), created: r.created ?? 0, seen: r.seen ?? 0, device: r.device ?? '', address: r.address ?? '', how: r.how ?? 'password', known: r.known !== 0 }))
  }
  /** Whether the user has confirmed this device. Those from before there was a list count as confirmed. */
  isKnown(token: string): boolean { return (this.#db.prepare('SELECT known FROM logins WHERE token = ?').get(hashToken(token)) as { known: number } | undefined)?.known !== 0 }
  /** After something only the user can do, such as choosing a new password. */
  trustLogin(token: string) { this.#db.prepare('UPDATE logins SET known = 1 WHERE token = ?').run(hashToken(token)) }
  /** Only for the other ones. Who asks must be known already (isKnown), or a stranger could log in twice and vouch for themselves. */
  knowLogin(userId: number, id: string, token: string): boolean {
    return this.#db.prepare('UPDATE logins SET known = 1 WHERE substr(token, 1, 16) = ? AND token <> ? AND token IN (SELECT token FROM sessions WHERE user_id = ?)').run(id, hashToken(token), userId).changes > 0
  }
  endLogin(userId: number, id: string): boolean { return this.#db.prepare('DELETE FROM sessions WHERE user_id = ? AND substr(token, 1, 16) = ?').run(userId, id).changes > 0 }
  deleteSession(token: string) { this.#db.prepare('DELETE FROM sessions WHERE token = ?').run(hashToken(token)) }

  #encrypt(text: string): Buffer {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', this.#key, iv)
    const enc = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
    return Buffer.concat([iv, cipher.getAuthTag(), enc])
  }
  #decrypt(data: Uint8Array): string { return decrypt(this.#key, data) }

  getPreferences(userId: number): Record<string, unknown> {
    const row = this.#db.prepare('SELECT data FROM preferences WHERE user_id = ?').get(userId) as { data: string } | undefined
    return row ? JSON.parse(row.data) as Record<string, unknown> : {}
  }
  /** Changes only the given settings, so two devices do not undo each other's changes. Null removes one. */
  changePreferences(userId: number, changes: Record<string, unknown>): string {
    const next = { ...this.getPreferences(userId), ...changes }
    for (const [k, v] of Object.entries(next)) if (v === null) delete next[k]
    const data = JSON.stringify(next)
    if (data.length <= 200_000) this.#db.prepare('INSERT OR REPLACE INTO preferences VALUES (?, ?)').run(userId, data)
    return data
  }

  // ---- Texts of pictures and PDF files, encrypted like the passwords ----
  /** Those that came after `since`, up to about 4 MB at once, and the numbers of all that there are. */
  fileTexts(userId: number, vault: string, since: number): { texts: FileText[]; revs: number[]; more: boolean } {
    const revs = (this.#db.prepare('SELECT rev FROM file_texts WHERE user_id = ? AND vault = ? ORDER BY rev').all(userId, vault) as { rev: number }[]).map(r => r.rev)
    const texts: FileText[] = []
    let size = 0
    let more = false
    for (const row of this.#db.prepare('SELECT rev, path, etag, size, at, pages_enc FROM file_texts WHERE user_id = ? AND vault = ? AND rev > ? ORDER BY rev').iterate(userId, vault, since)) {
      const { pages_enc, ...r } = row as unknown as Omit<FileText, 'pages'> & { pages_enc: Uint8Array }
      if (size > 4_000_000) { more = true; break }
      const pages = this.#decrypt(pages_enc)
      size += pages.length
      texts.push({ ...r, pages: JSON.parse(pages) as FileText['pages'] })
    }
    return { texts, revs, more }
  }
  putFileText(userId: number, vault: string, t: Omit<FileText, 'rev' | 'at'>, now = Date.now()): { rev: number; at: number } {
    const r = this.#db.prepare('INSERT OR REPLACE INTO file_texts (user_id, vault, path, etag, size, at, pages_enc) VALUES (?, ?, ?, ?, ?, ?, ?)').run(userId, vault, t.path, t.etag, t.size, now, this.#encrypt(JSON.stringify(t.pages)))
    return { rev: Number(r.lastInsertRowid), at: now }
  }
  /** The file has another version now, but says the same. The new number tells the other devices. */
  keepFileText(userId: number, vault: string, path: string, from: string, to: string, size: number): { rev: number; at: number } | null {
    const row = this.#db.prepare('SELECT at, pages_enc FROM file_texts WHERE user_id = ? AND vault = ? AND path = ? AND etag = ?').get(userId, vault, path, from) as { at: number; pages_enc: Uint8Array } | undefined
    if (!row) return null
    const r = this.#db.prepare('INSERT OR REPLACE INTO file_texts (user_id, vault, path, etag, size, at, pages_enc) VALUES (?, ?, ?, ?, ?, ?, ?)').run(userId, vault, path, to, size, row.at, row.pages_enc)
    return { rev: Number(r.lastInsertRowid), at: row.at }
  }
  /** Without `paths` all of them. */
  forgetFileTexts(userId: number, vault: string, paths?: string[]) {
    if (!paths) this.#db.prepare('DELETE FROM file_texts WHERE user_id = ? AND vault = ?').run(userId, vault)
    else for (const p of paths) this.#db.prepare('DELETE FROM file_texts WHERE user_id = ? AND vault = ? AND path = ?').run(userId, vault, p)
  }

  // ---- Earlier versions of notes, encrypted like the passwords ----
  /** Days to keep them, 0 for never. */
  #versionDays(userId: number): number {
    const v = this.getPreferences(userId).versionDays
    return v === 'off' ? 0 : [30, 365].includes(Number(v)) ? Number(v) : 90
  }
  /** Removes what is older than the user wants. */
  pruneVersions(userId: number, now = Date.now()) {
    const days = this.#versionDays(userId)
    this.#db.prepare('DELETE FROM versions WHERE user_id = ? AND at < ?').run(userId, days ? now - days * 86_400_000 : Number.MAX_SAFE_INTEGER)
  }
  /** Keeps what a note said before a change. While someone writes, one every ten minutes is enough, unless a lot of text goes away. */
  addVersion(userId: number, vault: string, path: string, old: string, next: string | null, now = Date.now()) {
    if (!old.trim() || old === next || !this.#versionDays(userId)) return
    const last = this.#db.prepare('SELECT at, deleted, content_enc FROM versions WHERE user_id = ? AND vault = ? AND path = ? ORDER BY at DESC, id DESC LIMIT 1').get(userId, vault, path) as
      { at: number; deleted: number; content_enc: Uint8Array } | undefined
    if (next !== null && last && !last.deleted) {
      const muchGone = old.length - next.length > Math.max(200, old.length / 5)
      if ((now - last.at < 10 * 60_000 && !muchGone) || this.#decrypt(last.content_enc) === old) return
    }
    this.#db.prepare('INSERT INTO versions (user_id, vault, path, at, deleted, content_enc) VALUES (?, ?, ?, ?, ?, ?)').run(userId, vault, path, now, next === null ? 1 : 0, this.#encrypt(old))
    this.#db.prepare('DELETE FROM versions WHERE user_id = ? AND vault = ? AND path = ? AND id NOT IN (SELECT id FROM versions WHERE user_id = ? AND vault = ? AND path = ? ORDER BY at DESC, id DESC LIMIT 50)')
      .run(userId, vault, path, userId, vault, path)
    this.pruneVersions(userId, now)
  }
  /** A link belongs to the note it was made for, not to a later one with the same name. Also for a folder with all that is in it. */
  endSharesOf(userId: number, vault: string, path: string) {
    this.#db.prepare("DELETE FROM shares WHERE user_id = ? AND vault = ? AND (path = ? OR substr(path, 1, length(?) + 1) = ? || '/')").run(userId, vault, path, path, path)
  }
  moveVersions(userId: number, vault: string, from: string, to: string) {
    // Left over from a note that was deleted outside of Topaz.
    if (to !== from) this.endSharesOf(userId, vault, to)
    for (const table of ['versions', 'shares']) this.#db.prepare(`UPDATE ${table} SET path = ? WHERE user_id = ? AND vault = ? AND path = ?`).run(to, userId, vault, from)
  }
  moveFolderVersions(userId: number, vault: string, from: string, to: string) {
    if (to !== from) this.endSharesOf(userId, vault, to)
    // A folder itself can be shared as well.
    this.#db.prepare('UPDATE shares SET path = ? WHERE user_id = ? AND vault = ? AND path = ?').run(to, userId, vault, from)
    for (const table of ['versions', 'shares']) this.#db.prepare(`UPDATE ${table} SET path = ? || substr(path, length(?) + 1) WHERE user_id = ? AND vault = ? AND substr(path, 1, length(?) + 1) = ? || '/'`).run(to, from, userId, vault, from, from)
  }
  listVersions(userId: number, vault: string, path: string) {
    return this.#db.prepare('SELECT id, at FROM versions WHERE user_id = ? AND vault = ? AND path = ? ORDER BY at DESC, id DESC').all(userId, vault, path)
  }
  /** For each of the texts the oldest version that has it, without looking at schedules and spaces. */
  firstVersionsWith(userId: number, vault: string, path: string, wanted: string[]): { texts: string[]; of: (number | null)[] } {
    const plain = (s: string) => s.replace(/<!--SR:.*?-->/g, '').replace(/\s+/g, ' ').trim()
    const left = new Map(wanted.map((w, i) => [i, plain(w)] as const).filter(([, w]) => w))
    const texts: string[] = []
    const of: (number | null)[] = wanted.map(() => null)
    const read = this.#db.prepare('SELECT content_enc FROM versions WHERE id = ?')
    for (const { id } of left.size ? this.#db.prepare('SELECT id FROM versions WHERE user_id = ? AND vault = ? AND path = ? ORDER BY at, id').all(userId, vault, path) as { id: number }[] : []) {
      const content = this.#decrypt((read.get(id) as { content_enc: Uint8Array }).content_enc)
      const body = plain(content)
      const here = [...left].filter(([, w]) => body.includes(w))
      for (const [i] of here) { of[i] = texts.length; left.delete(i) }
      if (here.length) texts.push(content)
      if (!left.size) break
    }
    return { texts, of }
  }
  listDeleted(userId: number, vault: string) {
    return this.#db.prepare('SELECT path, MAX(at) AS at, id FROM versions WHERE user_id = ? AND vault = ? AND deleted = 1 GROUP BY path ORDER BY at DESC LIMIT 200').all(userId, vault)
  }
  getVersion(userId: number, vault: string, id: number): string | null {
    const row = this.#db.prepare('SELECT content_enc FROM versions WHERE user_id = ? AND vault = ? AND id = ?').get(userId, vault, id) as { content_enc: Uint8Array } | undefined
    return row ? this.#decrypt(row.content_enc) : null
  }

  /** Counts of one device replace its earlier ones, so sending them twice does no harm. */
  setReviews(userId: number, device: string, days: [day: string, count: number, again: number, seconds: number][]) {
    this.#tx(() => {
      const put = this.#db.prepare('INSERT OR REPLACE INTO reviews (user_id, device, day, count, again, seconds) VALUES (?, ?, ?, ?, ?, ?)')
      for (const [day, count, again, seconds] of days) put.run(userId, device, day, count, again, seconds)
    })
  }
  otherReviews(userId: number, device: string): Record<string, [count: number, again: number, seconds: number]> {
    const rows = this.#db.prepare('SELECT day, SUM(count) AS n, SUM(again) AS a, SUM(seconds) AS s FROM reviews WHERE user_id = ? AND device <> ? GROUP BY day').all(userId, device) as { day: string; n: number; a: number; s: number }[]
    return Object.fromEntries(rows.map(r => [r.day, [r.n, r.a, r.s]]))
  }

  // ---- Passkeys ----
  /** Tells the devices of a user that all passkeys are for the same account, without saying anything about it. */
  userHandle(userId: number): Uint8Array<ArrayBuffer> { return new Uint8Array(createHmac('sha256', this.#key).update('passkey user ' + userId).digest()) }
  hasPasskeys() { return this.#db.prepare('SELECT 1 FROM passkeys LIMIT 1').get() !== undefined }
  addPasskey(userId: number, k: Pick<Passkey, 'id' | 'name' | 'origin' | 'publicKey' | 'counter' | 'transports'>, now = Date.now()) {
    this.#db.prepare('INSERT INTO passkeys VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)').run(k.id, userId, k.name, k.origin, k.publicKey, k.counter, JSON.stringify(k.transports), now)
  }
  #passkeys(where: string, value: string | number): Passkey[] {
    const rows = this.#db.prepare(`SELECT * FROM passkeys WHERE ${where} = ? ORDER BY created`).all(value) as
      { id: string; user_id: number; name: string; origin: string; public_key: Uint8Array; counter: number; transports: string; created: number; used: number | null }[]
    return rows.map(r => ({ id: r.id, userId: r.user_id, name: r.name, origin: r.origin, publicKey: new Uint8Array(r.public_key), counter: r.counter, transports: JSON.parse(r.transports) as string[], created: r.created, used: r.used }))
  }
  passkeys(userId: number): Passkey[] { return this.#passkeys('user_id', userId) }
  passkey(id: string): Passkey | null { return this.#passkeys('id', id)[0] ?? null }
  usedPasskey(id: string, counter: number, now = Date.now()) { this.#db.prepare('UPDATE passkeys SET counter = ?, used = ? WHERE id = ?').run(counter, now, id) }
  removePasskey(userId: number, id: string) { this.#db.prepare('DELETE FROM passkeys WHERE user_id = ? AND id = ?').run(userId, id) }

  // ---- Links to single notes, and to folders, whose path does not end in ".md". The secret is kept, encrypted, so that the owner can copy the link again. ----
  addShare(userId: number, vault: string, path: string, expires: number, now = Date.now()) {
    const secret = randomBytes(32).toString('base64url')
    const { lastInsertRowid } = this.#db.prepare('INSERT INTO shares (hash, secret_enc, user_id, vault, path, created, expires) VALUES (?, ?, ?, ?, ?, ?, ?)').run(hashToken(secret), this.#encrypt(secret), userId, vault, path, now, expires)
    return { id: Number(lastInsertRowid), secret }
  }
  /** Those that are still valid. The others are gone for good. */
  shares(userId: number, vault: string, now = Date.now()): (Omit<Share, 'userId' | 'vault'> & { secret: string })[] {
    this.#db.prepare('DELETE FROM shares WHERE expires <= ?').run(now)
    const rows = this.#db.prepare('SELECT id, secret_enc, path, created, expires, opened, last FROM shares WHERE user_id = ? AND vault = ? ORDER BY path, id').all(userId, vault) as unknown as (Omit<Share, 'userId' | 'vault'> & { secret_enc: Uint8Array })[]
    return rows.map(({ secret_enc, ...s }) => ({ ...s, secret: decrypt(this.#key, secret_enc) }))
  }
  useShare(secret: string, count: boolean, now = Date.now()): Share | null {
    const s = this.#db.prepare('SELECT id, user_id AS userId, vault, path, created, expires, opened, last FROM shares WHERE hash = ? AND expires > ?').get(hashToken(secret), now) as unknown as Share | undefined
    if (s && count) this.#db.prepare('UPDATE shares SET opened = opened + 1, last = ? WHERE id = ?').run(now, s.id)
    return s ?? null
  }
  // ---- Links to flashcards ----
  /** Without an `id` it is a new one. An updated link stays the same. */
  saveSharedDeck(userId: number, vault: string, d: { deck: string; name: string; expires: number; data: DeckData }, id?: number, now = Date.now()): { id: number; secret: string } | null {
    const data = this.#encrypt(JSON.stringify(d.data))
    if (id !== undefined) {
      this.#db.prepare('UPDATE shared_decks SET name = ?, cards = ?, data_enc = ?, updated = ? WHERE user_id = ? AND vault = ? AND id = ? AND expires > ?').run(d.name, d.data.cards.length, data, now, userId, vault, id, now)
      const s = this.sharedDecks(userId, vault, now).find(s => s.id === id)
      return s ? { id, secret: s.secret } : null
    }
    const secret = randomBytes(32).toString('base64url')
    const { lastInsertRowid } = this.#db.prepare('INSERT INTO shared_decks (hash, secret_enc, user_id, vault, deck, name, cards, data_enc, created, updated, expires) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(hashToken(secret), this.#encrypt(secret), userId, vault, d.deck, d.name, d.data.cards.length, data, now, now, d.expires)
    return { id: Number(lastInsertRowid), secret }
  }
  sharedDecks(userId: number, vault: string, now = Date.now()) {
    this.#db.prepare('DELETE FROM shared_decks WHERE expires <= ?').run(now)
    const rows = this.#db.prepare('SELECT id, secret_enc, deck, name, cards, created, updated, expires, opened, last FROM shared_decks WHERE user_id = ? AND vault = ? ORDER BY name, id').all(userId, vault) as
      { id: number; secret_enc: Uint8Array; deck: string; name: string; cards: number; created: number; updated: number; expires: number; opened: number; last: number | null }[]
    return rows.map(({ secret_enc, ...s }) => ({ ...s, secret: this.#decrypt(secret_enc) }))
  }
  useSharedDeck(secret: string, count: boolean, now = Date.now()): SharedDeck | null {
    const s = this.#db.prepare('SELECT id, user_id, vault, name, expires, data_enc FROM shared_decks WHERE hash = ? AND expires > ?').get(hashToken(secret), now) as { id: number; user_id: number; vault: string; name: string; expires: number; data_enc: Uint8Array } | undefined
    if (!s) return null
    if (count) this.#db.prepare('UPDATE shared_decks SET opened = opened + 1, last = ? WHERE id = ?').run(now, s.id)
    return { id: s.id, userId: s.user_id, vault: s.vault, name: s.name, expires: s.expires, data: JSON.parse(this.#decrypt(s.data_enc)) as DeckData }
  }
  removeSharedDeck(userId: number, id: number) { this.#db.prepare('DELETE FROM shared_decks WHERE user_id = ? AND id = ?').run(userId, id) }
  removeShare(userId: number, id: number) { this.#db.prepare('DELETE FROM shares WHERE user_id = ? AND id = ?').run(userId, id) }

  // ---- Access tokens. Only their hash is stored, so nobody can read them here. ----
  addToken(userId: number, k: Pick<AccessToken, 'name' | 'add' | 'read' | 'note' | 'folder' | 'zone' | 'expires'>, now = Date.now()): string {
    const token = 'tpz_' + randomBytes(32).toString('base64url')
    this.#db.prepare('INSERT INTO access_tokens (hash, user_id, name, can_add, can_read, note, folder, zone, created, expires) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(hashToken(token), userId, k.name, k.add ? 1 : 0, k.read ? 1 : 0, k.note, k.folder, k.zone, now, k.expires)
    return token
  }
  #tokens(where: string, value: string | number): AccessToken[] {
    const rows = this.#db.prepare(`SELECT * FROM access_tokens WHERE ${where} = ? ORDER BY id`).all(value) as
      { id: number; user_id: number; name: string; can_add: number; can_read: number; note: string; folder: string; zone: string; created: number; expires: number | null; used: number | null; used_from: string | null }[]
    return rows.map(r => ({ id: r.id, userId: r.user_id, name: r.name, add: r.can_add === 1, read: r.can_read === 1, note: r.note, folder: r.folder, zone: r.zone, created: r.created, expires: r.expires, used: r.used, usedFrom: r.used_from }))
  }
  tokens(userId: number): AccessToken[] { return this.#tokens('user_id', userId) }
  /** Finds a valid token and notes when and from where it was used. */
  useToken(token: string, from: string, now = Date.now()): AccessToken | null {
    const k = this.#tokens('hash', hashToken(token))[0]
    if (!k || (k.expires !== null && k.expires <= now)) return null
    if (now - (k.used ?? 0) > 60_000 || k.usedFrom !== from) this.#db.prepare('UPDATE access_tokens SET used = ?, used_from = ? WHERE id = ?').run(now, from, k.id)
    return k
  }
  removeToken(userId: number, id: number) { this.#db.prepare('DELETE FROM access_tokens WHERE user_id = ? AND id = ?').run(userId, id) }
  /** For a password that someone else may have known: they could have made passkeys, tokens and links with it. */
  removeAllKeys(userId: number) {
    this.#tx(() => {
      for (const table of ['passkeys', 'access_tokens', 'shares', 'shared_decks']) this.#db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(userId)
      // A link for a new password of this account is a key to it. Whoever invites others may have links out that someone else made.
      this.#db.prepare('DELETE FROM invites WHERE user_id = ? OR ? = (SELECT min(id) FROM users)').run(userId, userId)
    })
  }

  // ---- Reminders ----
  /** The key pair that proves to push services that messages come from this server. */
  pushKeys(create: () => { publicKey: string; privateKey: string }): { publicKey: string; privateKey: string } {
    const row = this.#db.prepare('SELECT keys_enc FROM push_keys').get() as { keys_enc: Uint8Array } | undefined
    if (row) return JSON.parse(this.#decrypt(row.keys_enc))
    const keys = create()
    this.#db.prepare('INSERT INTO push_keys VALUES (1, ?)').run(this.#encrypt(JSON.stringify(keys)))
    return keys
  }
  /** Belongs to the session, so logging a device out also ends its reminders. */
  addPushDevice(userId: number, session: string, d: Omit<PushDevice, 'token'>) {
    this.#db.prepare('INSERT OR REPLACE INTO push_devices VALUES (?, ?, ?, ?)').run(hashToken(session), userId, d.endpoint, this.#encrypt(JSON.stringify([d.p256dh, d.auth, d.language])))
  }
  removePushDevice(token: string) { this.#db.prepare('DELETE FROM push_devices WHERE token = ?').run(token) }
  removeSessionPush(session: string) { this.removePushDevice(hashToken(session)) }
  sessionPush(userId: number, session: string): PushDevice | null { return this.pushDevices(userId).find(d => d.token === hashToken(session)) ?? null }
  pushDevices(userId: number, now = Date.now()): PushDevice[] {
    const rows = this.#db.prepare('SELECT d.token, d.endpoint, d.keys_enc FROM push_devices d JOIN sessions s ON s.token = d.token WHERE d.user_id = ? AND s.expires > ?').all(userId, now) as
      { token: string; endpoint: string; keys_enc: Uint8Array }[]
    return rows.map(r => { const [p256dh, auth, language] = JSON.parse(this.#decrypt(r.keys_enc)) as [string, string, string?]; return { token: r.token, endpoint: r.endpoint, p256dh, auth, language } })
  }
  otherPushDevices(userId: number, session: string): PushDevice[] { return this.pushDevices(userId).filter(d => d.token !== hashToken(session)) }
  /** Replaces all reminders of one kind. Their texts may tell something about notes, so they are encrypted too. */
  setReminders(userId: number, group: string, list: Reminder[]) {
    this.#db.exec('BEGIN')
    try {
      this.#db.prepare('DELETE FROM reminders WHERE user_id = ? AND kind = ?').run(userId, group)
      const put = this.#db.prepare('INSERT INTO reminders (user_id, kind, at, data_enc) VALUES (?, ?, ?, ?)')
      for (const r of list) put.run(userId, group, r.at, this.#encrypt(JSON.stringify(r)))
      this.#db.exec('COMMIT')
    } catch (e) { this.#db.exec('ROLLBACK'); throw e }
  }
  /** Puts them off to this time or later. Only by whole days, because the app chose an hour that is not at night. */
  moveReminders(userId: number, group: string, at: number) {
    this.#db.prepare('UPDATE reminders SET at = at + (CAST(? - at + 86399999 AS INTEGER) / 86400000) * 86400000 WHERE user_id = ? AND kind = ? AND at < ?').run(at, userId, group, at)
  }
  dueReminders(now: number): (Reminder & { id: number; userId: number; group: string })[] {
    const rows = this.#db.prepare('SELECT * FROM reminders WHERE at <= ? ORDER BY at LIMIT 100').all(now) as { id: number; user_id: number; kind: string; data_enc: Uint8Array }[]
    return rows.map(r => ({ ...JSON.parse(this.#decrypt(r.data_enc)) as Reminder, id: r.id, userId: r.user_id, group: r.kind }))
  }
  removeReminder(id: number) { this.#db.prepare('DELETE FROM reminders WHERE id = ?').run(id) }

  /** Saves an AI service and uses it from now on. The others stay saved. */
  setAi(userId: number, c: SavedAi) {
    this.#tx(() => {
      for (const table of ['ai', 'ai_saved']) this.#db.prepare(`INSERT OR REPLACE INTO ${table} VALUES (?, ?, ?, ?, ?)`).run(userId, c.id, c.model, c.baseUrl, this.#encrypt(c.apiKey))
      if (c.name) this.#db.prepare('INSERT OR REPLACE INTO ai_names VALUES (?, ?, ?)').run(userId, c.id, c.name)
    })
  }
  savedAis(userId: number): SavedAi[] {
    const ids = this.#db.prepare('SELECT provider AS id FROM ai_saved LEFT JOIN ai_names ON ai_names.user_id = ai_saved.user_id AND id = provider WHERE ai_saved.user_id = ? ORDER BY name COLLATE NOCASE, provider').all(userId) as { id: string }[]
    return ids.map(r => this.getAi(userId, r.id)!)
  }
  removeAi(userId: number, id: string) {
    this.#tx(() => {
      for (const table of ['ai', 'ai_saved']) this.#db.prepare(`DELETE FROM ${table} WHERE user_id = ? AND provider = ?`).run(userId, id)
      this.#db.prepare('DELETE FROM ai_names WHERE user_id = ? AND id = ?').run(userId, id)
    })
  }
  /** The service in use, or a certain saved one. */
  getAi(userId: number, id?: string): SavedAi | null {
    const row = (id === undefined ? this.#db.prepare('SELECT provider, model, base_url, key_enc FROM ai WHERE user_id = ?').get(userId)
      : this.#db.prepare('SELECT provider, model, base_url, key_enc FROM ai_saved WHERE user_id = ? AND provider = ?').get(userId, id)) as
      { provider: string; model: string; base_url: string; key_enc: Uint8Array } | undefined
    if (!row) return null
    const own = this.#db.prepare('SELECT name FROM ai_names WHERE user_id = ? AND id = ?').get(userId, row.provider) as { name: string } | undefined
    return { id: row.provider, name: own?.name ?? '', provider: own ? 'openai' : row.provider as Provider, model: row.model, baseUrl: row.base_url, apiKey: this.#decrypt(row.key_enc) }
  }

  /** Adding the same account again changes its name and password. */
  addCalendarAccount(userId: number, a: Omit<CalendarAccount, 'id'>) {
    this.#db.prepare(`INSERT INTO calendar_accounts (user_id, name, base_url, only_calendar, username, password_enc, read_only) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT DO UPDATE SET name = excluded.name, password_enc = excluded.password_enc, read_only = excluded.read_only`)
      .run(userId, a.name, a.baseUrl, a.only, a.username, this.#encrypt(a.password), a.readOnly ? 1 : 0)
  }
  calendarAccounts(userId: number): CalendarAccount[] {
    const rows = this.#db.prepare('SELECT * FROM calendar_accounts WHERE user_id = ? ORDER BY id').all(userId) as
      { id: number; name: string; base_url: string; only_calendar: string; username: string; password_enc: Uint8Array; read_only: number }[]
    return rows.map(r => ({ id: r.id, name: r.name, baseUrl: r.base_url, only: r.only_calendar, username: r.username, password: this.#decrypt(r.password_enc), readOnly: r.read_only === 1 }))
  }
  /** Other accounts, with their passwords or tokens. */
  connections<T extends object>(userId: number, kind: string): (T & { id: number })[] {
    const rows = this.#db.prepare('SELECT id, data_enc FROM connections WHERE user_id = ? AND kind = ? ORDER BY id').all(userId, kind) as { id: number; data_enc: Uint8Array }[]
    return rows.map(r => ({ ...JSON.parse(this.#decrypt(r.data_enc)) as T, id: r.id }))
  }
  /** Without an `id` it is a new one. */
  saveConnection(userId: number, kind: string, data: object, id?: number): number {
    const enc = this.#encrypt(JSON.stringify(data))
    if (id === undefined) return Number(this.#db.prepare('INSERT INTO connections (user_id, kind, data_enc) VALUES (?, ?, ?)').run(userId, kind, enc).lastInsertRowid)
    this.#db.prepare('UPDATE connections SET data_enc = ? WHERE user_id = ? AND kind = ? AND id = ?').run(enc, userId, kind, id)
    return id
  }
  removeConnection(userId: number, kind: string, id: number) { this.#db.prepare('DELETE FROM connections WHERE user_id = ? AND kind = ? AND id = ?').run(userId, kind, id) }
  removeCalendarAccount(userId: number, id: number) { this.#db.prepare('DELETE FROM calendar_accounts WHERE user_id = ? AND id = ?').run(userId, id) }

  // ---- Where the encrypted copy of the backup goes. The passphrase is in here, or the server could not make one at night. ----
  setOffsite(userId: number, o: Offsite) {
    this.#db.prepare("INSERT INTO offsite VALUES (?, ?, '{}') ON CONFLICT DO UPDATE SET place_enc = excluded.place_enc").run(userId, this.#encrypt(JSON.stringify(o)))
  }
  getOffsite(userId: number): (Offsite & OffsiteState) | null {
    const row = this.#db.prepare('SELECT place_enc, state FROM offsite WHERE user_id = ?').get(userId) as { place_enc: Uint8Array; state: string } | undefined
    return row ? { last: null, failed: null, ...JSON.parse(row.state) as Partial<OffsiteState>, ...JSON.parse(this.#decrypt(row.place_enc)) as Offsite } : null
  }
  setOffsiteState(userId: number, s: OffsiteState) { this.#db.prepare('UPDATE offsite SET state = ? WHERE user_id = ?').run(JSON.stringify(s), userId) }
  removeOffsite(userId: number) { this.#db.prepare('DELETE FROM offsite WHERE user_id = ?').run(userId) }

  setVault(userId: number, v: DavConfig) {
    this.#db.prepare('INSERT OR REPLACE INTO vaults VALUES (?, ?, ?, ?)').run(userId, v.baseUrl, v.username, this.#encrypt(v.password))
  }
  #localRoot(userId: number) { return this.localFolder(userId) ?? join(this.#dir, 'files', String(userId)) }
  /** The folder that the user chose, or null for the one in the data folder. */
  localFolder(userId: number): string | null {
    return (this.#db.prepare('SELECT path FROM local_folders WHERE user_id = ?').get(userId) as { path: string } | undefined)?.path ?? null
  }
  /**
   * Keeps the notes of this user on this server from now on. Those from an earlier time here are still there.
   * The name depends on the key of this server: a browser that knew another, lost server must not take the empty folder for a cleared one.
   * For the same reason, each chosen folder has a name of its own.
   */
  useLocalVault(userId: number, folder?: string) {
    LocalVault.create(folder ?? this.#localRoot(userId))
    if (folder) this.#db.prepare('INSERT OR REPLACE INTO local_folders VALUES (?, ?)').run(userId, folder)
    const place = this.localFolder(userId)
    this.setVault(userId, { baseUrl: localUrl(`${userId}-${createHmac('sha256', this.#key).update(place === null ? `files ${userId}` : `folder ${userId} ${place}`).digest('hex').slice(0, 16)}`), username: '', password: '' })
  }
  /** The notes of this user, wherever they are. */
  openVault(userId: number): WebDav | null {
    const vault = this.getVault(userId)
    if (!vault) return null
    return isLocal(vault.baseUrl) ? new LocalVault(vault.baseUrl, this.#localRoot(userId)) : new WebDav(vault)
  }
  tidyVaults() { for (const id of this.vaultUsers()) LocalVault.tidy(this.#localRoot(id)) }
  getVault(userId: number): DavConfig | null {
    const row = this.#db.prepare('SELECT base_url, username, password_enc FROM vaults WHERE user_id = ?').get(userId) as
      { base_url: string; username: string; password_enc: Uint8Array } | undefined
    return row ? { baseUrl: row.base_url, username: row.username, password: this.#decrypt(row.password_enc) } : null
  }
}
