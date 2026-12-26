import { createServer } from 'node:http'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { Store } from '../src/store.ts'
import { check, restore, save } from '../src/update.ts'

let dir: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'topaz-update-')) })
afterEach(() => rmSync(dir, { recursive: true, force: true }))

it('brings the database back as it was, with the logins', async () => {
  let store = new Store(dir)
  const user = await store.createUser('anna', 'correct horse battery')
  const session = store.createSession(user.id)
  // Not closed: what is only in the log of the database has to be in the copy too.
  expect(await save(dir)).toBe(true)
  store.close()
  // A new version that ruins the data.
  const db = new DatabaseSync(join(dir, 'samidian.db'))
  db.exec('PRAGMA journal_mode = WAL; DELETE FROM sessions; DELETE FROM users')
  writeFileSync(join(dir, 'samidian.db-wal.kept'), '')
  db.close()
  expect(restore(dir)).toBe(true)
  store = new Store(dir)
  expect(await store.verifyUser('anna', 'correct horse battery')).toMatchObject({ username: 'anna' })
  expect(store.sessionUser(session)).toMatchObject({ username: 'anna' })
  store.close()
})
it('does not bring an old copy back if there is no database', async () => {
  const store = new Store(dir)
  await store.createUser('anna', 'correct horse battery')
  store.close()
  await save(dir)
  rmSync(join(dir, 'samidian.db'))
  expect(await save(dir)).toBe(false)
  expect(restore(dir)).toBe(false)
  expect(existsSync(join(dir, 'samidian.db'))).toBe(false)
})
it('only takes a server that serves the app', async () => {
  const pages: Record<string, string> = { '/api/session': '{"state":"login"}', '/': '<script type="module" crossorigin src="/assets/index.js"></script>', '/assets/index.js': 'x' }
  const server = createServer((req, res) => { const page = pages[req.url!]; res.writeHead(page === undefined ? 404 : 200).end(page) })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  await check(origin)
  delete pages['/assets/index.js']
  await expect(check(origin)).rejects.toThrow('/assets/index.js answers with 404')
  pages['/'] = ''
  await expect(check(origin)).rejects.toThrow('The page of the app is missing')
  pages['/api/session'] = '{}'
  await expect(check(origin)).rejects.toThrow('does not answer as expected')
  server.close()
})
