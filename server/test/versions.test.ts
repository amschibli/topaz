import { unzipSync } from 'fflate'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { MockDav } from '../src/mock-dav.ts'
import { Store } from '../src/store.ts'
import { zipProblem } from '../src/zip.ts'

let mock: MockDav
let dataDir: string
let ctx: Awaited<ReturnType<typeof buildApp>>
let cookies: Record<string, string>
beforeEach(async () => {
  mock = new MockDav()
  await mock.listen()
  mock.put('Note.md', 'one\ntwo\nthree\nfour\nfive\n')
  dataDir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  ctx = await buildApp({ dataDir, secureCookie: true })
  cookies = {}
  await call('POST', '/api/setup', { code: ctx.setupCode, username: 'sam', password: 'long enough pw' })
  await call('PUT', '/api/vault', { kind: 'nextcloud', url: mock.origin, username: mock.username, password: mock.password, folder: '' })
})
afterEach(async () => { await ctx.app.close(); await mock.close(); rmSync(dataDir, { recursive: true }) })
async function call(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: object) {
  const res = await ctx.app.inject({ method, url, payload, cookies })
  for (const c of res.cookies) cookies[c.name] = c.value
  return { status: res.statusCode, body: res.json() }
}
const read = async (path: string) => (await call('POST', '/api/read', { paths: [path] })).body[0]
const versions = async (path: string): Promise<string[]> => {
  const list = (await call('GET', '/api/versions?path=' + encodeURIComponent(path))).body
  return Promise.all(list.map(async (v: { id: number }) => (await call('GET', '/api/version?id=' + v.id)).body.content))
}
const save = (path: string, base: { content: string; etag: string }, content: string) => call('PUT', '/api/file', { path, content, baseContent: base.content, baseEtag: base.etag })

describe('versions', () => {
  it('takes the last text of a note that was deleted before it was saved', async () => {
    expect((await call('POST', '/api/deleted', { path: 'Offline.md', content: 'written on the train' })).status).toBe(200)
    expect((await call('GET', '/api/deleted')).body).toMatchObject([{ path: 'Offline.md' }])
    expect(await versions('Offline.md')).toEqual(['written on the train'])
    for (const wrong of [{ path: 'Offline.md' }, { path: '../x.md', content: 'x' }, { path: 'x.png', content: 'x' }]) expect((await call('POST', '/api/deleted', wrong)).status).toBe(400)
  })
  it('keeps the text from before a change, and follows a rename', async () => {
    const base = await read('Note.md')
    await save('Note.md', base, 'new')
    expect(await versions('Note.md')).toEqual([base.content])
    await call('POST', '/api/move', { from: 'Note.md', to: 'Sub/Other.md' })
    expect(await versions('Note.md')).toEqual([])
    expect(await versions('Sub/Other.md')).toEqual([base.content])
  })
  it('keeps what another device had written when texts are merged', async () => {
    const base = await read('Note.md')
    mock.put('Note.md', base.content.replace('one', 'ONE'))
    expect((await save('Note.md', base, base.content.replace('five', 'FIVE'))).body.status).toBe('merged')
    expect(await versions('Note.md')).toEqual([base.content.replace('one', 'ONE')])
  })
  it('keeps nothing for new notes and conflicts', async () => {
    await call('PUT', '/api/file', { path: 'New.md', content: 'x', baseContent: '', baseEtag: null })
    const base = await read('Note.md')
    mock.put('Note.md', 'theirs')
    expect((await save('Note.md', base, 'mine')).body.status).toBe('conflict')
    expect([await versions('New.md'), await versions('Note.md')]).toEqual([[], []])
  })
  it('lists deleted notes', async () => {
    const base = await read('Note.md')
    expect((await call('DELETE', '/api/file?path=Note.md&etag=wrong')).status).toBe(409)
    expect((await call('GET', '/api/deleted')).body).toEqual([])
    await call('DELETE', `/api/file?path=Note.md&etag=${encodeURIComponent(base.etag)}`)
    const [d] = (await call('GET', '/api/deleted')).body
    expect(d.path).toBe('Note.md')
    expect((await call('GET', '/api/version?id=' + d.id)).body.content).toBe(base.content)
    expect((await call('GET', '/api/version?id=999')).status).toBe(404)
  })
  it('removes everything when turned off, and stores texts encrypted', async () => {
    const base = await read('Note.md')
    const saved = await save('Note.md', base, 'new')
    expect(readFileSync(join(dataDir, 'topaz.db')).includes('three\nfour')).toBe(false)
    await call('PATCH', '/api/preferences', { versionDays: 'off' })
    expect(await versions('Note.md')).toEqual([])
    await save('Note.md', saved.body, 'newer')
    expect(await versions('Note.md')).toEqual([])
  })
  it('thins out, but not when much text goes away', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
    const s = new Store(dir)
    const { id } = await s.createUser('a', 'b')
    const other = await s.createUser('c', 'd')
    const min = 60_000
    const t0 = 1e12
    const long = 'x'.repeat(1000)
    s.addVersion(id, 'v', 'N.md', 'a', 'b', t0)
    s.addVersion(id, 'v', 'N.md', 'b', 'c', t0 + min)
    s.addVersion(id, 'v', 'N.md', 'c', 'd', t0 + 11 * min)
    s.addVersion(id, 'v', 'N.md', long, 'd', t0 + 12 * min)
    const list = () => s.listVersions(id, 'v', 'N.md') as { id: number }[]
    expect(list().map(v => s.getVersion(id, 'v', v.id))).toEqual([long, 'c', 'a'])
    expect(s.getVersion(other.id, 'v', list()[0]!.id)).toBeNull()
    expect(s.listVersions(id, 'other vault', 'N.md')).toEqual([])
    for (let i = 0; i < 60; i++) s.addVersion(id, 'v', 'N.md', 't' + i, 'x', t0 + (30 + i * 11) * min)
    expect(list()).toHaveLength(50)
    s.addVersion(id, 'v', 'Z.md', 'z', 'x', t0 + 91 * 24 * 60 * min)
    expect(list()).toHaveLength(0)
    s.close()
    rmSync(dir, { recursive: true })
  })
})

it('exports the vault as a zip', async () => {
  const picture = Buffer.from(Array.from({ length: 300_000 }, (_, i) => (i * 7919) % 251))
  mock.put('Ordner/Übung.md', 'grüße\n')
  mock.put('a.png', picture)
  mock.put('.obsidian/app.json', '{}')
  const res = await ctx.app.inject({ url: '/api/export', cookies })
  const files = unzipSync(res.rawPayload)
  expect(Object.keys(files).sort()).toEqual(['Note.md', 'Ordner/Übung.md', 'a.png'])
  expect(Buffer.from(files['Ordner/Übung.md']!).toString()).toBe('grüße\n')
  expect(Buffer.from(files['a.png']!).equals(picture)).toBe(true)
  expect(zipProblem([{ path: 'a', type: 'file', etag: null, size: 5e9 }])).toMatch(/too large/)
})

it('adds up answers of all devices', async () => {
  const [a, b] = ['a'.repeat(16), 'b'.repeat(16)]
  const send = (device: string, days: object) => call('POST', '/api/reviews', { device, days })
  expect((await send(a, { '2026-01-01': [5, 1] })).body).toEqual({})
  await send(a, { '2026-01-01': [6, 1, 90] })
  expect((await send(b, { '2026-01-01': [2, 0] })).body).toEqual({ '2026-01-01': [6, 1, 90] })
  expect((await send(a, {})).body).toEqual({ '2026-01-01': [2, 0, 0] })
  expect((await send(a, { '2026-01-01': [1, 0, -1] })).status).toBe(400)
  expect((await send('x', {})).status).toBe(400)
  expect((await send(a, { '2026-01-01': [1, 2] })).status).toBe(400)
  expect((await send(a, { nonsense: [1, 0] })).status).toBe(400)
})
