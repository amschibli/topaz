import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildApp } from '../src/app.ts'
import { MockDav } from '../src/mock-dav.ts'
import { DOUBT, FULL_EVERY, Trees } from '../src/trees.ts'
import { WebDav } from '../src/webdav.ts'

let mock: MockDav
let dav: WebDav
let trees: Trees
let warnings: string[]
const login = () => ({ baseUrl: mock.baseUrl, username: mock.username, password: mock.password })
const paths = async () => (await trees.list(dav)).map(e => e.path).sort()
/** What is there, and how many requests it took to find out. */
async function look(full = false) {
  const before = mock.log.length
  const list = await trees.list(dav, '', full)
  return { list, requests: mock.log.length - before, asked: mock.log.slice(before).map(l => l.path) }
}
/** The same as asking for every folder. */
async function expectAll() {
  const byPath = (a: { path: string }, b: { path: string }) => (a.path < b.path ? -1 : 1)
  expect((await trees.list(dav)).sort(byPath)).toEqual((await dav.tree()).sort(byPath))
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 25, 12) })
  mock = new MockDav()
  await mock.listen()
  for (const p of ['Start.md', 'School/Maths/Algebra/Groups.md', 'School/Maths/Sets.md', 'School/Biology/Cells.md', 'Work/Servers/Proxy.md', 'Work/Plan.md', '.hidden/x.md']) mock.put(p, p)
  dav = new WebDav(login())
  warnings = []
  trees = new Trees(m => warnings.push(m))
})
afterEach(async () => { vi.useRealTimers(); await mock.close() })

it('says what it leaves out because of its name, and never deletes it with an empty folder', async () => {
  mock.put('Odd/a\\b.md', 'x')
  mock.put('Odd/.a\\b', 'x')
  for (let i = 0; i < 2; i++) { expect(await paths()).not.toContain('Odd/a\\b.md'); expect(trees.skipped(dav)).toEqual(['Odd/a\\b.md']) }
  await expect(dav.removeEmptyFolder('Odd')).rejects.toMatchObject({ status: 409 })
  expect(mock.text('Odd/a\\b.md')).toBe('x')
  // It comes in while the folder is being deleted.
  mock.folders.add('Late')
  mock.before = method => { if (method === 'MOVE' && !mock.files.has('Late/c\\d.md')) mock.put('Late/c\\d.md', 'y'); return undefined }
  await expect(dav.removeEmptyFolder('Late')).rejects.toMatchObject({ status: 409 })
  expect(mock.text('Late/c\\d.md')).toBe('y')
})
it('shows a name that is no valid UTF-8 as well as it can', async () => {
  const xml = (href: string) => `<d:response><d:href>${href}</d:href><d:propstat><d:prop><d:resourcetype/></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`
  const odd = new WebDav({ baseUrl: 'http://x/v/', username: '', password: '' })
  odd.request = async () => new Response(`<d:multistatus xmlns:d="DAV:">${xml('/v/ok.md') + xml('/v/caf%E9.md')}</d:multistatus>`)
  expect(await odd.look('', 1)).toMatchObject({ items: [{ entry: { path: 'ok.md' } }], skipped: ['caf\uFFFD.md'] })
})

describe('a server like Nextcloud', () => {
  it('needs one request when nothing has changed', async () => {
    const first = await look()
    // The vault itself, then the vault with its 7 folders.
    expect(first.requests).toBe(8)
    for (let i = 0; i < 5; i++) {
      const { list, requests } = await look()
      expect(requests).toBe(1)
      expect(list).toEqual(first.list)
    }
    expect(first.list.some(e => e.path.startsWith('.hidden'))).toBe(false)
  })
  it('finds a change deep in a subfolder, and asks only on the way there', async () => {
    const old = (await look()).list
    mock.put('School/Maths/Algebra/Groups.md', 'changed by the phone')
    const { list, asked } = await look()
    expect(asked).toEqual(['', '', 'School', 'School/Maths', 'School/Maths/Algebra'])
    const etag = (l: typeof list) => l.find(e => e.path === 'School/Maths/Algebra/Groups.md')!.etag
    expect(etag(list)).not.toBe(etag(old))
    await expectAll()
    expect((await look()).requests).toBe(1)
  })
  it('finds new notes and folders', async () => {
    await look()
    mock.put('School/Maths/Algebra/New/Deeper/Rings.md', 'x')
    expect(await paths()).toContain('School/Maths/Algebra/New/Deeper/Rings.md')
    await dav.mkdirs('Empty/Inside')
    expect(await paths()).toContain('Empty/Inside')
    await expectAll()
  })
  it('finds deletions of notes and of whole folders', async () => {
    await look()
    mock.files.delete('School/Maths/Algebra/Groups.md')
    expect(await paths()).not.toContain('School/Maths/Algebra/Groups.md')
    await dav.removeFolder('School/Maths')
    expect((await paths()).filter(p => p.startsWith('School'))).toEqual(['School', 'School/Biology', 'School/Biology/Cells.md'])
    // One with the same name is a new folder, not the one from before.
    mock.put('School/Maths/Other.md', 'x')
    expect((await paths()).filter(p => p.startsWith('School/Maths'))).toEqual(['School/Maths', 'School/Maths/Other.md'])
    await expectAll()
  })
  it('finds what was renamed or moved, folders too', async () => {
    await look()
    await dav.move('School/Maths/Algebra/Groups.md', 'School/Maths/Algebra/Rings.md')
    expect((await paths()).filter(p => p.includes('Algebra/'))).toEqual(['School/Maths/Algebra/Rings.md'])
    await dav.move('School/Maths', 'Work/Numbers')
    expect((await paths()).filter(p => p.includes('Maths'))).toEqual([])
    expect(await paths()).toContain('Work/Numbers/Algebra/Rings.md')
    // Swapping two folders leaves the same names behind.
    await dav.move('Work', 'tmp'); await dav.move('School', 'Work'); await dav.move('tmp', 'School')
    await expectAll()
  })
  it('keeps nothing from a walk that failed', async () => {
    const all = await paths()
    mock.put('Work/Servers/Backup.md', 'new')
    for (const answer of [503, 404, 401]) {
      mock.before = (_, path) => (path === 'Work/Servers' ? answer : undefined)
      await expect(trees.list(dav)).rejects.toThrow()
    }
    mock.before = undefined
    // The ETag of the failed walk was not kept, so the change is still found.
    expect(await paths()).toEqual([...all, 'Work/Servers/Backup.md'].sort())
  })
  it('refuses incomplete lists instead of believing that notes were deleted', async () => {
    const all = await paths()
    mock.put('Work/Plan.md', 'new')
    const between = (body: string) => body.slice(0, body.lastIndexOf('<d:response>'))
    for (const spoil of [between, (b: string) => b.slice(0, -30), () => '<d:multistatus xmlns:d="DAV:"></d:multistatus>', () => '<d:multistatus xmlns:d="DAV:"/>', (b: string) => between(b) + '<d:error/>', () => '<html>Maintenance</html>', () => '']) {
      mock.spoil = (path, body) => (path === 'Work' ? spoil(body) : body)
      await expect(trees.list(dav)).rejects.toMatchObject({ status: 502 })
      await expect(dav.tree()).rejects.toMatchObject({ status: 502 })
    }
    mock.spoil = undefined
    expect(await paths()).toEqual(all)
    await expectAll()
  })
  it('does not lose a change that comes during the walk', async () => {
    await look()
    mock.put('Work/Plan.md', 'first')
    let once = true
    // School was looked at already, or is not looked at in this round at all.
    mock.before = (_, path) => { if (path === 'Work' && once) { once = false; mock.put('School/Biology/Plants.md', 'late') } }
    expect(await paths()).not.toContain('School/Biology/Plants.md')
    expect(await paths()).toContain('School/Biology/Plants.md')
    await expectAll()
  })
  it('lets several devices share the work, but never answers with a list from before the question', async () => {
    const before = mock.log.length
    const lists = await Promise.all([trees.list(dav), trees.list(dav), trees.list(dav)])
    expect(mock.log.length - before).toBe(8 + 1 + 1)
    expect(lists[2]).toEqual(lists[0])
    // The second device saves a note while the list for the first one is being made.
    mock.put('Start.md', 'changed')
    const first = trees.list(dav)
    mock.put('Work/Servers/Mine.md', 'x')
    expect((await trees.list(dav)).map(e => e.path)).toContain('Work/Servers/Mine.md')
    await first
    // An error for one is not an error for the next.
    let once = true
    mock.before = () => { if (once) { once = false; return 500 } }
    const results = await Promise.allSettled([trees.list(dav), trees.list(dav)])
    expect(results.map(r => r.status)).toEqual(['rejected', 'fulfilled'])
  })
  it('always asks with the password of whoever wants to know', async () => {
    await look()
    await expect(trees.list(new WebDav({ ...login(), password: 'wrong' }))).rejects.toMatchObject({ status: 401 })
    expect((await look()).requests).toBe(1)
  })
  it('lists everything once an hour, and when asked to', async () => {
    await look()
    vi.setSystemTime(Date.now() + FULL_EVERY - 1)
    expect((await look()).requests).toBe(1)
    vi.setSystemTime(Date.now() + 1)
    expect((await look()).requests).toBe(8)
    expect((await look()).requests).toBe(1)
    expect((await look(true)).requests).toBe(8)
    expect(warnings).toEqual([])
  })
  it('works for one folder of the vault', async () => {
    const list = async () => { const n = mock.log.length; const l = await trees.list(dav, 'School'); return [l.map(e => e.path).sort(), mock.log.length - n] }
    expect((await list())[0]).toHaveLength(6)
    expect((await list())[1]).toBe(1)
    mock.put('Work/Plan.md', 'elsewhere')
    expect((await list())[1]).toBe(1)
    mock.put('School/Biology/Plants.md', 'x')
    expect((await list())[0]).toContain('School/Biology/Plants.md')
  })
})

describe('where ETags of folders do not tell', () => {
  it('lists every folder on a server that only covers the folder itself', async () => {
    mock.folderEtags = 'direct'
    await look()
    // As before: one for each folder, and none for a question whose answer means nothing.
    expect((await look()).requests).toBe(7)
    mock.put('School/Maths/Algebra/Groups.md', 'changed')
    await expectAll()
    mock.files.delete('School/Maths/Sets.md')
    expect(await paths()).not.toContain('School/Maths/Sets.md')
    await dav.move('Work/Servers/Proxy.md', 'Work/Servers/Nginx.md')
    expect(await paths()).toContain('Work/Servers/Nginx.md')
    await expectAll()
  })
  it('always looks into external storage, and trusts the rest', async () => {
    mock.external.add('School/Maths')
    await look()
    const { requests, asked } = await look()
    expect(asked).toEqual(['', 'School/Maths', 'School/Maths/Algebra'])
    expect(requests).toBe(3)
    mock.put('School/Maths/Algebra/Groups.md', 'changed on the file server')
    await expectAll()
    mock.files.delete('School/Maths/Algebra/Groups.md')
    expect(await paths()).not.toContain('School/Maths/Algebra/Groups.md')
    expect(warnings).toEqual([])
  })
  it('notices a server that promises it and does not keep it', async () => {
    mock.folderEtags = 'broken'
    await look()
    mock.put('Work/Servers/Mail.md', 'x')
    expect(await paths()).not.toContain('Work/Servers/Mail.md')
    vi.setSystemTime(Date.now() + FULL_EVERY)
    expect(await paths()).toContain('Work/Servers/Mail.md')
    expect(warnings).toHaveLength(1)
    // From now on it is not believed any more.
    mock.put('Work/Servers/Web.md', 'x')
    expect(await paths()).toContain('Work/Servers/Web.md')
    mock.files.delete('Work/Servers/Web.md')
    expect(await paths()).not.toContain('Work/Servers/Web.md')
    vi.setSystemTime(Date.now() + DOUBT)
    await look()
    expect((await look()).requests).toBe(1)
  })
})

it('finds the same as asking for every folder, whatever happens', async () => {
  let seed = 11
  const random = (n: number) => (seed = (seed * 16807) % 2147483647) % n
  const pick = <T>(list: T[]) => list[random(list.length)]!
  for (const kind of ['deep', 'direct', 'deep'] as const) {
    mock.folderEtags = kind
    if (kind === 'deep') mock.external = new Set(random(2) ? ['Work/Servers'] : [])
    trees = new Trees(m => warnings.push(m))
    for (let round = 0; round < 60; round++) {
      for (let i = random(4); i > 0; i--) {
        const folder = pick([...mock.folders].filter(f => !f.startsWith('.')))
        const note = (folder && folder + '/') + `n${random(9)}.md`
        const file = pick([...mock.files.keys()])
        const act = random(6)
        if (act < 2) mock.put(note, String(seed))
        else if (act === 2 && mock.files.size > 3) mock.files.delete(file)
        else if (act === 3) await dav.move(file, note).catch(() => {})
        else if (act === 4 && folder) await dav.move(folder, `f${random(9)}`).catch(() => {})
        else await dav.mkdirs((folder && folder + '/') + `f${random(9)}`).catch(() => {})
      }
      await expectAll()
    }
  }
  expect(warnings).toEqual([])
})

it('the app asks once per sync, and sees its own changes and those of others', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  const ctx = await buildApp({ dataDir, secureCookie: true })
  try {
    const cookies: Record<string, string> = {}
    const call = async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) => {
      const res = await ctx.app.inject({ method, url, payload, cookies })
      for (const c of res.cookies) cookies[c.name] = c.value
      return res.json()
    }
    await call('POST', '/api/setup', { code: ctx.setupCode, username: 'sam', password: 'long enough pw' })
    await call('PUT', '/api/vault', { kind: 'nextcloud', url: mock.origin, username: mock.username, password: mock.password, folder: '' })
    const tree = async (query = '') => { const n = mock.log.length; const list = await call('GET', '/api/tree' + query) as { path: string; etag: string }[]; return { list, requests: mock.log.length - n } }
    await tree()
    expect((await tree()).requests).toBe(1)
    expect((await tree('?full=1')).requests).toBe(8)
    await call('PUT', '/api/file', { path: 'School/Biology/New.md', content: 'x', baseContent: '', baseEtag: null })
    const own = (await tree()).list.find(e => e.path === 'School/Biology/New.md')!
    expect(own.etag).toBe(mock.files.get('School/Biology/New.md')!.etag)
    await call('POST', '/api/move', { from: 'School/Biology/New.md', to: 'Work/Servers/New.md' })
    expect((await tree()).list.filter(e => e.path.endsWith('New.md')).map(e => e.path)).toEqual(['Work/Servers/New.md'])
    await call('DELETE', `/api/file?path=${encodeURIComponent('Work/Servers/New.md')}&etag=${encodeURIComponent(own.etag)}`)
    mock.put('School/Maths/Algebra/Other.md', 'from another client')
    const last = (await tree()).list.map(e => e.path)
    expect(last).not.toContain('Work/Servers/New.md')
    expect(last).toContain('School/Maths/Algebra/Other.md')
  } finally {
    await ctx.app.close()
    rmSync(dataDir, { recursive: true })
  }
})
