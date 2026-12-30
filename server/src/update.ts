/**
 * Used by deploy/update.sh inside the container.
 *   save      copies the database before the new version touches it
 *   restore   puts that copy back
 *   check     asks the version that runs whether it really serves the app
 */
import { chmodSync, copyFileSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'

/** Logins are part of this copy, unlike in the nightly ones: nobody should have to log in again because an update failed. */
export async function save(dataDir: string): Promise<boolean> {
  const dir = join(dataDir, 'before-update'), from = join(dataDir, 'topaz.db')
  // Without a database there is nothing to go back to, and an old copy must not come back either.
  if (!existsSync(from)) { rmSync(dir, { recursive: true, force: true }); return false }
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const unfinished = join(dir, 'unfinished.db')
  rmSync(unfinished, { force: true })
  const db = new DatabaseSync(from)
  try { await backup(db, unfinished) } finally { db.close() }
  chmodSync(unfinished, 0o600)
  const copy = new DatabaseSync(unfinished)
  try {
    copy.exec('PRAGMA journal_mode = DELETE')
    if (copy.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok') throw new Error('The copy of the database is damaged')
  } finally { copy.close() }
  renameSync(unfinished, join(dir, 'topaz.db'))
  return true
}

/** The server must not run meanwhile. */
export function restore(dataDir: string): boolean {
  const copy = join(dataDir, 'before-update', 'topaz.db'), to = join(dataDir, 'topaz.db')
  if (!existsSync(copy)) return false
  copyFileSync(copy, to + '.new')
  chmodSync(to + '.new', 0o600)
  renameSync(to + '.new', to)
  // What is still in the log of the other database does not belong to this one.
  for (const end of ['-wal', '-shm']) rmSync(to + end, { force: true })
  return true
}

export async function check(origin: string) {
  const get = async (path: string) => {
    const res = await fetch(origin + path, { signal: AbortSignal.timeout(10_000) })
    if (!res.ok) throw new Error(`${path} answers with ${res.status}`)
    return res.text()
  }
  const { state } = JSON.parse(await get('/api/session')) as { state?: string }
  if (state !== 'setup' && state !== 'login') throw new Error('The server does not answer as expected')
  const script = /<script[^>]+src="([^"]+)"/.exec(await get('/'))?.[1]
  if (!script) throw new Error('The page of the app is missing')
  await get(script)
}

if (import.meta.main) {
  const dataDir = process.env.TOPAZ_DATA ?? join(import.meta.dirname, '../../data')
  switch (process.argv[2]) {
    case 'save': console.log(await save(dataDir) ? 'The database is copied.' : 'No database yet.'); break
    case 'restore': console.log(restore(dataDir) ? 'The database is as it was before the update.' : 'There is no copy of the database.'); break
    case 'check': await check(`http://127.0.0.1:${process.env.PORT ?? 18000}`); console.log('The app answers.'); break
    default: throw new Error('save, restore or check')
  }
}
