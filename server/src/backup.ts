/**
 * A copy of accounts and notes each night, read back right away: a backup that cannot be read is worse than none, because
 * nobody knows. The app warns when the last good one is too old.
 */
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { crc32, createInflateRaw } from 'node:zlib'
import { OffsiteError, sendCopy, type PlaceForm } from './offsite.ts'
import { checkCopy, type Store } from './store.ts'
import { DavError, type Entry, type WebDav } from './webdav.ts'
import { zipProblem, zipVault } from './zip.ts'

export class BackupError extends Error {}

export interface BackupInfo {
  at: number
  /** Size of each file, to notice later if one is missing or cut off. */
  files: Record<string, number>
  /** By user. */
  vaults: Record<string, { notes: number; others: number }>
}
export interface BackupStatus {
  on: boolean
  running: boolean
  /** The newest one that could be read. */
  last: { at: number; notes: number; others: number; bytes: number } | null
  kept: number
  /** Why the last try failed. */
  problem: string | null
  /** The encrypted copy in another place, if there is one. */
  offsite: { place: string; form: PlaceForm; username: string; keep: number; every: number; running: boolean; last: { at: number; bytes: number; name: string } | null; problem: string | null } | null
}

const HOUR = 3600_000
const DAY = /^\d{4}-\d\d-\d\d$/
/** Left free on the disk, so that a backup never stops the server itself. */
const RESERVE = 500 * 2 ** 20
/** Lists all files. If a folder is moved or deleted meanwhile, the list starts again, so that nothing of it is missed. */
async function listAll(dav: WebDav): Promise<Entry[]> {
  for (let i = 0; ; i++) {
    try { return await dav.tree() } catch (e) { if (!(e instanceof DavError && e.status === 404) || i >= 4) throw e }
  }
}
const isNote = (e: Entry) => /\.md$/i.test(e.path)

const HOWTO = `A backup of Topaz, made and checked by itself.

topaz.db and secret.key   accounts, settings and old versions of notes. They belong together.
vault-N.zip               the notes and files of user N, as they were in the folder.

This folder contains everything in readable form or together with its key. Keep it as private as the notes.
How to restore it is in the README of Topaz, section Backup.

If this folder came out of a file that ends in .tar.age, you have opened it with your passphrase already.
`

/** Reads a zip file from start to end, as an unpacking program would. Throws if anything is missing or damaged. */
export async function checkZip(path: string, expected: string[]) {
  const damaged = () => new BackupError('The backup could not be read back')
  const file = await open(path)
  try {
    const read = async (at: number, length: number) => {
      const b = Buffer.alloc(length)
      if (at < 0 || (await file.read(b, 0, length, at)).bytesRead !== length) throw damaged()
      return b
    }
    const { size } = await file.stat()
    const end = await read(size - 22, 22)
    if (end.readUInt32LE(0) !== 0x06054b50) throw damaged()
    const list = await read(end.readUInt32LE(16), end.readUInt32LE(12))
    const PIECE = 65_536
    const missing = new Set(expected)
    for (let at = 0; at < list.length;) {
      if (list.readUInt32LE(at) !== 0x02014b50) throw damaged()
      const [method, crc, packed, length, offset] = [list.readUInt16LE(at + 10), list.readUInt32LE(at + 16), list.readUInt32LE(at + 20), list.readUInt32LE(at + 24), list.readUInt32LE(at + 42)]
      const nameEnd = at + 46 + list.readUInt16LE(at + 28)
      const name = list.toString('utf8', at + 46, nameEnd)
      at = nameEnd + list.readUInt16LE(at + 30) + list.readUInt16LE(at + 32)
      const head = await read(offset, 30)
      const start = offset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28)
      let [sum, seen] = [0, 0]
      const count = async (chunks: AsyncIterable<Buffer>) => { for await (const c of chunks) { sum = crc32(c, sum); seen += c.length } }
      if (packed) {
        const data = async function* () { for (let i = 0; i < packed; i += PIECE) yield await read(start + i, Math.min(PIECE, packed - i)) }
        try { await (method === 8 ? pipeline(data, createInflateRaw(), count) : pipeline(data, count)) } catch { throw damaged() }
      }
      if (sum !== crc || seen !== length || !missing.delete(name)) throw damaged()
    }
    if (missing.size) throw damaged()
  } finally { await file.close() }
}

export class Backups {
  #store: Store
  #dir: string
  #keep: number
  #running: Promise<void> | null = null
  #sending: Promise<void> | null = null
  #pendingSend = new Set<number>()
  #failed: { at: number; message: string } | null = null
  #onGood: (userId: number, at: number) => void
  /** `keep` is the number of days to keep, 0 for no backups at all. */
  constructor(store: Store, dir: string, keep: number, onGood: (userId: number, at: number) => void = () => {}) {
    this.#store = store
    this.#dir = dir
    this.#keep = keep
    this.#onGood = onGood
  }

  /** Complete backups, the newest first. */
  list(): { name: string; info: BackupInfo }[] {
    let names: string[]
    try { names = readdirSync(this.#dir).filter(n => DAY.test(n)).sort().reverse() } catch { return [] }
    return names.flatMap(name => {
      try {
        const info = JSON.parse(readFileSync(join(this.#dir, name, 'info.json'), 'utf8')) as BackupInfo
        return Object.entries(info.files).every(([f, size]) => statSync(join(this.#dir, name, f)).size === size) ? [{ name, info }] : []
      } catch { return [] }
    })
  }
  status(userId: number): BackupStatus {
    const mine = this.list().filter(b => b.info.vaults[userId])
    const last = mine[0]?.info
    return {
      on: this.#keep > 0, running: this.#running !== null, kept: mine.length,
      last: last ? { at: last.at, ...last.vaults[userId]!, bytes: Object.values(last.files).reduce((a, b) => a + b, 0) } : null,
      problem: this.#failed?.message ?? null, offsite: this.#offsite(userId),
    }
  }
  #offsite(userId: number): BackupStatus['offsite'] {
    const o = this.#store.getOffsite(userId)
    return o && { place: o.baseUrl, form: o.form, username: o.username, keep: o.keep, every: o.every, running: this.#sending !== null, last: o.last, problem: o.failed?.message ?? null }
  }

  /** Whose encrypted copy has to be made. It is made from the newest backup, also hours later if its place could not be reached. */
  sendDue(now = new Date()): number[] {
    const [newest] = this.list()
    if (!this.#keep || this.#running || this.#sending || !newest) return []
    return this.#store.vaultUsers().filter(id => {
      const o = this.#store.getOffsite(id)
      if (!o || !newest.info.vaults[id] || (o.failed && now.getTime() - o.failed.at < HOUR)) return false
      // Half a day less, because no two nights are the same.
      return !o.last || (newest.info.at > o.last.at && newest.info.at - o.last.at > o.every * 24 * HOUR - 12 * HOUR)
    })
  }
  /** Sends the newest backup to the places of these users. */
  send(users: number[], now = new Date()): Promise<void> {
    for (const id of users) this.#pendingSend.add(id)
    return this.#sending ??= (async () => {
      if (this.#running) await this.#running.catch(() => {})
      let problem: unknown
      while (this.#pendingSend.size) {
        const batch = [...this.#pendingSend]
        this.#pendingSend.clear()
        const [newest] = this.list()
        if (!newest) break
        for (const id of batch) {
          const o = this.#store.getOffsite(id)
          if (!o) continue
          // If it is the account with the notes, a new password for them counts here, too.
          const vault = this.#store.getVault(id)
          if (vault && vault.username === o.username && new URL(vault.baseUrl).origin === new URL(o.baseUrl).origin) o.password = vault.password
          // With several accounts, nobody gets the passwords or vaults of the others.
          const alone = this.#store.users().length === 1 && Object.keys(newest.info.vaults).every(k => Number(k) === id)
          const allowed = new Set(['topaz.db', 'secret.key', 'README.txt', `vault-${id}.zip`])
          const files = Object.fromEntries(Object.entries(newest.info.files).filter(([f]) => (alone ? allowed.has(f) : f === `vault-${id}.zip`)))
          if (alone) files['README.txt'] = statSync(join(this.#dir, newest.name, 'README.txt')).size
          try {
            const { name, bytes } = await sendCopy(o, join(this.#dir, newest.name), files, now)
            this.#store.setOffsiteState(id, { last: { at: newest.info.at, bytes, name }, failed: null })
          } catch (e) {
            problem = e
            const message = e instanceof OffsiteError || e instanceof DavError ? e.message : 'The encrypted copy could not be made'
            this.#store.setOffsiteState(id, { last: o.last, failed: { at: now.getTime(), message } })
          }
        }
      }
      if (problem) throw problem
    })().finally(() => { this.#sending = null })
  }

  #users() { return this.#store.vaultUsers().filter(id => this.#store.getPreferences(id).backup !== 'off') }

  /** At night, or as soon as possible if the server was off then. After a failure it is tried again every hour. */
  due(now = new Date()): boolean {
    if (!this.#keep || this.#running || this.#sending || !this.#users().length) return false
    if (this.#failed && now.getTime() - this.#failed.at < HOUR) return false
    const age = now.getTime() - (this.list()[0]?.info.at ?? 0)
    const hour = now.getHours()
    return age > 26 * HOUR || (age > 12 * HOUR && hour >= 2 && hour < 5)
  }

  run(now = new Date()): Promise<void> {
    // A copy that is being sent needs its files until the end.
    return this.#running ??= (this.#sending ?? Promise.resolve()).catch(() => {}).then(() => this.#make(now)).then(() => { this.#failed = null }, (e: unknown) => {
      const code = (e as NodeJS.ErrnoException).code
      const message = e instanceof BackupError || e instanceof DavError ? e.message : code === 'ENOSPC' ? 'There is not enough space on the server for the backup' : `The backup could not be written (${code ?? 'unknown'})`
      this.#failed = { at: now.getTime(), message }
      throw e
    }).finally(() => { this.#running = null })
  }

  async #make(now: Date) {
    if (!this.#keep) throw new BackupError('Backups are turned off on the server')
    mkdirSync(this.#dir, { recursive: true, mode: 0o700 })
    // Left over if the server stopped in the middle.
    for (const n of readdirSync(this.#dir)) if (/^unfinished-\d+$/.test(n)) rmSync(join(this.#dir, n), { recursive: true })
    const work = join(this.#dir, `unfinished-${now.getTime()}`)
    mkdirSync(work, { mode: 0o700 })
    try {
      const vaults: BackupInfo['vaults'] = {}
      const names: string[] = ['topaz.db', 'secret.key']
      await this.#store.copyTo(work)
      try { checkCopy(work) } catch { throw new BackupError('The backup could not be read back') }
      const users = this.#users()
      for (const id of users) {
        const dav = this.#store.openVault(id)
        if (!dav) continue
        const all = this.#store.getPreferences(id).backup !== 'notes'
        const files = (await listAll(dav)).filter(f => f.type === 'file' && (all || isNote(f)))
        const problem = zipProblem(files)
        if (problem) throw new BackupError(problem)
        const { bavail, bsize } = statfsSync(this.#dir)
        if (files.reduce((n, f) => n + f.size, 0) + RESERVE > bavail * bsize) throw new BackupError('There is not enough space on the server for the backup')
        const zip = `vault-${id}.zip`
        // Files that were deleted since the list was made are not in it.
        const packed: string[] = []
        await pipeline(Readable.from(zipVault(dav, files, path => packed.push(path)), { objectMode: false }), createWriteStream(join(work, zip), { mode: 0o600 }))
        await checkZip(join(work, zip), packed)
        const notes = packed.filter(path => /\.md$/i.test(path)).length
        vaults[id] = { notes, others: packed.length - notes }
        names.push(zip)
      }
      const info: BackupInfo = { at: now.getTime(), files: Object.fromEntries(names.map(n => [n, statSync(join(work, n)).size])), vaults }
      writeFileSync(join(work, 'README.txt'), HOWTO, { mode: 0o600 })
      writeFileSync(join(work, 'info.json'), JSON.stringify(info), { mode: 0o600 })
      const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
      // A second one on the same day takes the place of the first, which stays until the new one is there.
      const target = join(this.#dir, day)
      const before = join(this.#dir, 'unfinished-0')
      const movedOld = existsSync(target)
      if (movedOld) renameSync(target, before)
      try {
        renameSync(work, target)
      } catch (e) {
        if (movedOld && existsSync(before) && !existsSync(target)) try { renameSync(before, target) } catch { /* keep before for recovery */ }
        throw e
      }
      rmSync(before, { recursive: true, force: true })
      const old = readdirSync(this.#dir).filter(n => DAY.test(n)).sort().reverse().slice(this.#keep)
      for (const n of old) rmSync(join(this.#dir, n), { recursive: true })
      for (const id of users) this.#onGood(id, now.getTime())
    } catch (e) {
      rmSync(work, { recursive: true, force: true })
      throw e
    }
  }
}
