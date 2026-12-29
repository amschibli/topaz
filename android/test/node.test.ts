import * as node from 'node:crypto'
import { DatabaseSync as NodeDatabase } from 'node:sqlite'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as zlib from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { Buffer as OwnBuffer } from '../src/node/buffer.ts'
import * as own from '../src/node/crypto.ts'
import { stat } from '../src/node/fs-promises.ts'
import * as fs from '../src/node/fs.ts'
import * as path from '../src/node/path.ts'
import * as realPath from 'node:path/posix'
import { files } from '../src/node/small.ts'
import { backup, DatabaseSync } from '../src/node/sqlite.ts'
import * as ownZlib from '../src/node/zlib.ts'
import { Store } from '../../server/src/store.ts'

/** Everything has to come out as with Node, or a backup of one could not be read by the other. */
describe('encryption', () => {
  const texts = ['', 'Zürich', 'x'.repeat(100_000)]
  it('makes the same sums and keys', () => {
    for (const t of texts) {
      for (const h of ['sha256', 'sha1']) expect(own.createHash(h).update(t).update('and more').digest('hex')).toBe(node.createHash(h).update(t).update('and more').digest('hex'))
      expect(own.createHmac('sha256', 'key').update(t).digest('base64url')).toBe(node.createHmac('sha256', 'key').update(t).digest('base64url'))
    }
    expect(Buffer.from(own.hkdfSync('sha256', 'key', 'salt', 'info', 32))).toEqual(Buffer.from(node.hkdfSync('sha256', 'key', 'salt', 'info', 32)))
  })
  it('makes the same key from a password', async () => {
    const o = { N: 2 ** 14, r: 8, p: 1 }
    const key = await new Promise<Buffer>((yes, no) => own.scrypt('pässword', 'salt', 64, o, (e, k) => (e ? no(e) : yes(k))))
    expect(key).toEqual(node.scryptSync('pässword', 'salt', 64, o))
  })
  it.each(['aes-256-gcm', 'chacha20-poly1305'] as const)('reads %s of Node, and Node reads it', name => {
    const [key, iv] = [node.randomBytes(32), node.randomBytes(12)]
    for (const t of texts) {
      const c = own.createCipheriv(name, key, iv, { authTagLength: 16 })
      const secret = Buffer.concat([c.update(t, 'utf8'), c.final()])
      const back = node.createDecipheriv(name as 'aes-256-gcm', key, iv, { authTagLength: 16 })
      back.setAuthTag(c.getAuthTag())
      expect(Buffer.concat([back.update(secret), back.final()]).toString()).toBe(t)

      const d = node.createCipheriv(name as 'aes-256-gcm', key, iv, { authTagLength: 16 })
      const other = Buffer.concat([d.update(t, 'utf8'), d.final()])
      const mine = own.createDecipheriv(name, key, iv)
      mine.setAuthTag(d.getAuthTag())
      expect(Buffer.concat([mine.update(other), mine.final()]).toString()).toBe(t)
      const changed = own.createDecipheriv(name, key, iv)
      const wrong = Buffer.from(d.getAuthTag())
      wrong[0]! ^= 1
      changed.setAuthTag(wrong)
      changed.update(other)
      expect(() => changed.final()).toThrow()
    }
  })
  it('compares, and makes random bytes', () => {
    expect([own.timingSafeEqual(Buffer.from('ab'), Buffer.from('ab')), own.timingSafeEqual(Buffer.from('ab'), Buffer.from('ac'))]).toEqual([true, false])
    expect(() => own.timingSafeEqual(Buffer.from('a'), Buffer.from('ab'))).toThrow()
    expect(new Set(Array.from({ length: 50 }, () => own.randomBytes(16).toString('hex'))).size).toBe(50)
    expect(own.randomBytes(200_000).subarray(150_000).some(b => b)).toBe(true)
  })
  it('stores passwords so that nobody can read them in the file', async () => {
    const store = new Store('/tmp/secret-test')
    const { id } = await store.createUser('anna', 'correct horse')
    store.setVault(id, { baseUrl: 'https://cloud.example.org/', username: 'anna', password: 'battery staple' })
    expect([store.getVault(id)?.password, (await store.verifyUser('anna', 'correct horse'))?.id, await store.verifyUser('anna', 'wrong')]).toEqual(['battery staple', id, null])
    store.close()
    const file = Buffer.from(files.get('/tmp/secret-test/topaz.db')!)
    expect([file.includes('cloud.example.org'), file.includes('battery staple'), file.includes('correct horse')]).toEqual([true, false, false])
    expect(files.get('/tmp/secret-test/secret.key')).toHaveLength(32)
  })
})

it('writes "base64url" like Node', () => {
  for (let i = 0; i < 50; i++) {
    const b = node.randomBytes(i)
    expect(OwnBuffer.from(b).toString('base64url')).toBe(b.toString('base64url'))
    expect(OwnBuffer.from(b.toString('base64url'), 'base64url')).toHaveLength(i)
    expect(Buffer.from(OwnBuffer.from(b.toString('base64url'), 'base64url')).equals(b)).toBe(true)
  }
})

it('sums up and unpacks like Node', () => {
  const data = Buffer.from('Topaz '.repeat(20_000))
  expect(ownZlib.crc32(data)).toBe(zlib.crc32(data))
  expect(ownZlib.crc32(data.subarray(10), ownZlib.crc32(data.subarray(0, 10)))).toBe(zlib.crc32(data))
  const packed = zlib.zstdCompressSync(data)
  expect(Buffer.compare(ownZlib.zstdDecompressSync(packed), data)).toBe(0)
  expect(() => ownZlib.zstdDecompressSync(packed, { maxOutputLength: 1000 })).toThrow(RangeError)
})

it('puts paths together like Node', () => {
  for (const p of [['/a', 'b'], ['/a/', '/b/'], ['/a/b', '..'], ['/a', '../..', 'c'], ['a', './b'], ['/'], ['/a//b', '']]) expect(path.join(...p).replace(/(.)\/$/, '$1')).toBe(realPath.join(...p).replace(/(.)\/$/, '$1'))
  for (const p of ['/a/b', '/a', 'a', 'a/b/']) expect([path.dirname(p), path.basename(p)]).toEqual([realPath.dirname(p), realPath.basename(p)])
})

describe('the database', () => {
  it('answers like the one of Node', () => {
    const run = (Db: typeof DatabaseSync) => {
      const db = new Db(':memory:')
      db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, data BLOB, big INTEGER, half REAL); CREATE TABLE u (t INTEGER REFERENCES t(id) ON DELETE CASCADE); PRAGMA foreign_keys = ON')
      const add = db.prepare('INSERT INTO t (name, data, big, half) VALUES (?, ?, ?, ?)')
      const plain = (o: unknown) => JSON.parse(JSON.stringify(o, (_, v: unknown) => (v instanceof Uint8Array ? [...v] : v))) as unknown
      const out: unknown[] = [add.run('a', new Uint8Array([1, 2]), Date.now() > 0 ? 1_800_000_000_000 : 0, 0.5), add.run('ü', null, -1, 2), add.run('c', new Uint8Array(), 0, 0)]
      out.push(plain(db.prepare('SELECT * FROM t ORDER BY id').all()), db.prepare('SELECT name FROM t WHERE id = ?').get(9) ?? 'none', plain(db.prepare('SELECT name FROM t WHERE id = ?').get(2)))
      out.push(db.prepare('UPDATE t SET big = 1 WHERE id > ?').run(1).changes, db.prepare('UPDATE t SET big = 1 WHERE id > ?').run(100).changes, [...db.prepare('SELECT id FROM t').iterate()].length)
      for (const bad of [() => add.run('a', null, 0, 0), () => db.prepare('SELECT nothing'), () => db.exec('broken'), () => add.run(undefined, null, 0, 0)]) try { bad(); out.push('fine') } catch { out.push('refused') }
      db.close()
      return out
    }
    expect(run(DatabaseSync)).toEqual(run(NodeDatabase as unknown as typeof DatabaseSync))
  })
  it('reads a file of Node, and Node reads its files', async () => {
    const dir = mkdtempSync(tmpdir() + '/topaz-android-')
    const a = new NodeDatabase(dir + '/a.db')
    a.exec("PRAGMA journal_mode = WAL; CREATE TABLE t (x); INSERT INTO t VALUES ('from Node')")
    a.close()
    fs.writeFileSync('/tmp/a.db', readFileSync(dir + '/a.db'))
    const b = new DatabaseSync('/tmp/a.db')
    expect(b.prepare('SELECT x FROM t').get()).toEqual({ x: 'from Node' })
    b.exec("INSERT INTO t VALUES ('from here')")
    await backup(b, '/tmp/copy.db')
    b.close()
    for (const name of ['a', 'copy']) {
      writeFileSync(dir + '/back.db', fs.readFileSync(`/tmp/${name}.db`))
      const c = new NodeDatabase(dir + '/back.db')
      expect((c.prepare('SELECT x FROM t').all() as { x: string }[]).map(r => r.x)).toEqual(['from Node', 'from here'])
      expect(c.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' })
      c.close()
    }
  })
})

it('reads and removes its own small files', async () => {
  fs.mkdirSync('/tmp/x/y', { recursive: true })
  fs.writeFileSync('/tmp/x/y/a.txt', 'hello')
  fs.renameSync('/tmp/x', '/tmp/z')
  expect([fs.existsSync('/tmp/x/y/a.txt'), fs.readFileSync('/tmp/z/y/a.txt', 'utf8'), fs.readdirSync('/tmp/z')]).toEqual([false, 'hello', ['y']])
  fs.rmSync('/tmp/z', { recursive: true })
  expect(fs.existsSync('/tmp/z')).toBe(false)
  expect(() => fs.readFileSync('/tmp/z/y/a.txt')).toThrow('ENOENT')
  await expect(stat('/tmp/surely/not/there')).rejects.toMatchObject({ code: 'ENOENT' })
})
