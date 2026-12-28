import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildApp } from '../src/app.ts'
import { MockDav } from '../src/mock-dav.ts'

let mock: MockDav
let dataDir: string
let ctx: Awaited<ReturnType<typeof buildApp>>
let cookies: Record<string, string>
async function call(method: 'GET' | 'POST' | 'DELETE' | 'PUT' | 'PATCH', url: string, payload?: object | Buffer) {
  const res = await ctx.app.inject({ method, url, payload, cookies, headers: Buffer.isBuffer(payload) ? { 'content-type': 'application/octet-stream' } : {} })
  for (const c of res.cookies) cookies[c.name] = c.value
  return { status: res.statusCode, body: res.headers['content-type']?.includes('json') ? res.json() : res.rawPayload }
}
const add = (path: string, data: string) => call('POST', '/api/attachment?path=' + encodeURIComponent(path), Buffer.from(data))
const tree = async () => ((await call('GET', '/api/tree')).body as { path: string; type: string; etag: string }[]).filter(e => e.type === 'file')
const remove = async (path: string) => call('DELETE', `/api/attachment?path=${encodeURIComponent(path)}&etag=${encodeURIComponent((await tree()).find(e => e.path === path)!.etag)}`)
const list = async () => (await call('GET', '/api/deleted-files')).body as { id: number; path: string; size: number }[]
const read = async (path: string) => String((await call('GET', '/api/attachment?path=' + encodeURIComponent(path))).body)

beforeEach(async () => {
  mock = new MockDav()
  await mock.listen()
  dataDir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  ctx = await buildApp({ dataDir, secureCookie: true })
  cookies = {}
  await call('POST', '/api/setup', { code: ctx.setupCode, username: 'sam', password: 'long enough pw' })
})
afterEach(async () => { vi.useRealTimers(); await ctx.app.close(); await mock.close(); rmSync(dataDir, { recursive: true }) })

describe.each(['local', 'nextcloud'])('deleted files (%s)', kind => {
  beforeEach(() => call('PUT', '/api/vault', { kind, url: mock.origin, username: mock.username, password: mock.password, folder: '' }))
  it('come back, also if the name is taken by now', async () => {
    await add('Files/plan ü.pdf', 'the plan')
    expect((await remove('Files/plan ü.pdf')).body).toEqual({ ok: true, kept: true })
    expect(await tree()).toEqual([])
    expect(await list()).toMatchObject([{ path: 'Files/plan ü.pdf', size: 8 }])
    await add('Files/plan ü.pdf', 'another')
    const [f] = await list()
    expect((await call('POST', '/api/deleted-files/restore', { id: f!.id })).body).toEqual({ path: 'Files/plan ü 2.pdf' })
    expect([await read('Files/plan ü.pdf'), await read('Files/plan ü 2.pdf')]).toEqual(['another', 'the plan'])
    expect(await list()).toEqual([])
    expect((await call('POST', '/api/deleted-files/restore', { id: f!.id })).status).toBe(404)
  })
  it('are only deleted in the version that was seen', async () => {
    await add('a.png', 'one')
    expect((await call('DELETE', '/api/attachment?path=a.png&etag=%22old%22')).status).toBe(409)
    expect((await call('DELETE', '/api/attachment?path=b.png&etag=%22old%22')).status).toBeGreaterThanOrEqual(404)
    expect(await list()).toEqual([])
    expect(await read('a.png')).toBe('one')
  })
  it('go for good after a month, or when asked', async () => {
    for (const n of ['a', 'b', 'c']) { await add(n + '.png', n); await remove(n + '.png') }
    const [c] = await list()
    await call('DELETE', `/api/deleted-files?id=${c!.id}`)
    expect((await list()).map(f => f.path)).toEqual(['b.png', 'a.png'])
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 31 * 86_400_000 })
    cookies = {}
    await call('POST', '/api/login', { username: 'sam', password: 'long enough pw' })
    expect(await list()).toEqual([])
    if (kind === 'local') expect(readdirSync(join(dataDir, 'files/1/.deleted-files'))).toEqual([])
    else expect([...mock.files.keys()].filter(p => p.startsWith('.deleted-files'))).toEqual([])
    await add('d.png', 'd')
    await remove('d.png')
    await call('DELETE', '/api/deleted-files')
    expect(await list()).toEqual([])
  })
  it('are not kept if no old versions are wanted', async () => {
    await call('PATCH', '/api/preferences', { versionDays: 'off' })
    await add('a.png', 'one')
    expect((await remove('a.png')).body.kept).toBe(false)
    expect(await list()).toEqual([])
    expect(await tree()).toEqual([])
  })
})
