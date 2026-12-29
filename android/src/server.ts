/** The server of Topaz, the same as everywhere else, in a thread of the app. Only the page of the app can talk to it. */
import './globals.ts'
import sqlite3 from '@sqlite.org/sqlite-wasm'
import { buildApp, COOKIE } from '../../server/src/app.ts'
import { NOTES, type ToPage, type ToServer } from './messages.ts'
import type { FastifyInstance } from './node/fastify.ts'
import { DiskError, theDisk, useDisk, type Disk } from './node/disk.ts'
import { keepIn } from './node/small.ts'
import { useSqlite } from './node/sqlite.ts'

const DATA = '/data'
const page = globalThis as unknown as { postMessage(m: ToPage, transfer?: Transferable[]): void; onmessage: ((e: MessageEvent<ToServer>) => void) | null }

// ---- The files of the device, which only the page can reach ----
let asks = 0
const waiting = new Map<number, { resolve(v: unknown): void; reject(e: Error): void }>()
const op = <K extends keyof Disk>(name: K) => ((...args: unknown[]) => new Promise((resolve, reject) => {
  waiting.set(++asks, { resolve, reject })
  page.postMessage({ type: 'disk', id: asks, op: name, args })
})) as unknown as Disk[K]
useDisk({ stat: op('stat'), list: op('list'), read: op('read'), append: op('append'), sync: op('sync'), rename: op('rename'), unlink: op('unlink'), mkdir: op('mkdir'), rmdir: op('rmdir') })

/** The database stays on the device, in the storage of the app. */
async function openStorage() {
  const sqlite = await (sqlite3 as (o: { locateFile(): string }) => ReturnType<typeof sqlite3>)({ locateFile: () => '/sqlite3.wasm' })
  const open = () => sqlite.installOpfsSAHPoolVfs({
    name: 'topaz', directory: '/topaz', initialCapacity: 12,
    // Otherwise it would delete everything if it cannot start.
    preserveOnInitFailure: true,
    // The types of the package do not know this one.
    ...{ forceReinitIfPreviouslyFailed: true },
  })
  let pool: Awaited<ReturnType<typeof open>>
  // After the page was loaded again, the thread from before may still hold the files for a moment.
  for (let wait = 50; ; wait *= 2) {
    try { pool = await open(); break } catch (e) {
      if (wait > 3000) throw e
      await new Promise(done => setTimeout(done, wait))
    }
  }
  const lasting = (path: string) => new pool.OpfsSAHPoolDb(path)
  useSqlite(sqlite, lasting)
  const small = lasting('/small.db')
  small.exec('CREATE TABLE IF NOT EXISTS files (path TEXT PRIMARY KEY, data BLOB NOT NULL)')
  keepIn(DATA, small.selectArrays('SELECT path, data FROM files') as [string, Uint8Array][], (path, data) => {
    if (data) small.exec({ sql: 'INSERT OR REPLACE INTO files VALUES (?, ?)', bind: [path, data] })
    else small.exec({ sql: 'DELETE FROM files WHERE path = ?', bind: [path] })
  })
}

/** What was left over if the app was stopped while it was writing. */
async function tidy() {
  for (const f of await theDisk().list(NOTES)) if (/^\.~?topaz-[0-9a-f]{16}\.tmp$/.test(f.name) && Date.now() - f.mtimeMs > 3600_000) await theDisk().unlink(`${NOTES}/${f.name}`)
}

async function start() {
  await openStorage()
  await tidy().catch(() => { /* it is only left over */ })
  const { app, store } = await buildApp({ dataDir: DATA, secureCookie: false, backup: { keep: 0 }, localFolder: () => NOTES, notify: () => {} })
  // The device is the login, as in the app for computers. Nobody can use this password.
  const user = store.firstUser() ?? await store.createUser('Topaz', Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url'))
  if (!store.getVault(user.id)) store.useLocalVault(user.id, NOTES)
  let token = store.createSession(user.id)
  await app.listen()
  // What it really is here (replace.mjs).
  const { handle } = app as unknown as FastifyInstance
  const running = new Map<number, AbortController>()
  return {
    stop: (id: number) => running.get(id)?.abort(),
    async ask({ id, method, url, headers, body }: Extract<ToServer, { type: 'ask' }>) {
      const stop = new AbortController()
      running.set(id, stop)
      try {
        // It lasts for a month, and an app can stay open for longer.
        if (!store.sessionUser(token)) token = store.createSession(user.id)
        const a = await handle({ method, url, headers: { ...headers, cookie: `${COOKIE}=${token}` }, body, signal: stop.signal })
        page.postMessage({ type: 'head', id, status: a.status, headers: Object.fromEntries(Object.entries(a.headers).filter(([k]) => k !== 'set-cookie')) as Record<string, string> })
        for await (const piece of a.body) { const data = Uint8Array.from(piece); page.postMessage({ type: 'piece', id, data }, [data.buffer]) }
        page.postMessage({ type: 'end', id })
      } catch (e) { page.postMessage({ type: 'end', id, error: String(e) }) } finally { running.delete(id) }
    },
  }
}

const server = start()
page.onmessage = ({ data: m }) => {
  if (m.type === 'disk') {
    const w = waiting.get(m.id)
    waiting.delete(m.id)
    if (m.error) w?.reject(new DiskError(m.error.code, m.error.message)); else w?.resolve(m.value)
  } else if (m.type === 'ask') void server.then(s => s.ask(m))
  else void server.then(s => s.stop(m.id))
}
server.then(() => page.postMessage({ type: 'ready' }), e => page.postMessage({ type: 'failed', message: e instanceof Error ? e.message : String(e) }))
