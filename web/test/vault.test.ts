import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { addAttachment } from '../../server/src/attachments.ts'
import { MockDav } from '../../server/src/mock-dav.ts'
import { readMany, saveNote } from '../../server/src/save.ts'
import { Trees } from '../../server/src/trees.ts'
import { DavError, WebDav } from '../../server/src/webdav.ts'
import { ApiError, type SaveRequest, type SaveResult } from '../src/api.ts'
import { Vault, type VaultNotice } from '../src/vault.ts'

// Runs against the real server logic and the mock WebDAV server.
const PATH = 'Note.md'
const BASE = 'one\ntwo\nthree\nfour\nfive\n'
let mock: MockDav
let dav: WebDav
let trees: Trees
let online: boolean
let afterSave: ((b: SaveRequest) => unknown) | undefined
let afterTree: (() => void) | undefined
let notices: VaultNotice[]
let open: Vault[]
let dbName: string
let counter = 0

const asApi = async <T>(fn: () => Promise<T>): Promise<T> => {
  if (!online) throw new ApiError(0, 'offline')
  try { return await fn() } catch (e) {
    throw e instanceof DavError ? new ApiError(e.status === 412 ? 409 : e.status, e.message) : e
  }
}
const remote = {
  tree: (full: boolean) => asApi(async () => { const list = await trees.list(dav, '', full); afterTree?.(); return [...list, ...trees.skipped(dav).map(path => ({ path, type: 'skipped' as const, etag: null, size: 0 }))] }),
  read: (p: string[]) => asApi(() => readMany(dav, p)),
  save: (b: SaveRequest): Promise<SaveResult> => asApi(async () => { const r = await saveNote(dav, b); await afterSave?.(b); return r }),
  move: (a: string, b: string) => asApi(() => dav.move(a, b)),
  remove: (p: string, e: string) => asApi(() => dav.remove(p, e)),
  removeFile: (p: string, e: string) => asApi(() => dav.remove(p, e)),
  createFolder: (p: string) => asApi(() => dav.mkdirs(p)),
  moveFolder: (a: string, b: string) => asApi(async () => { await dav.list(a); await dav.move(a, b) }),
  removeFolder: (p: string) => asApi(() => dav.removeEmptyFolder(p)),
  attach: (p: string, f: Blob) => asApi(async () => {
    if (p.includes('/')) await dav.mkdirs(p.split('/').slice(0, -1).join('/'))
    return { path: await addAttachment(dav, p, Buffer.from(await f.arrayBuffer())) }
  }),
}
async function device(name = dbName) {
  const v = await Vault.open(name, remote, 100_000) // timers off, the tests call sync themselves
  v.onNotice = n => notices.push(n)
  open.push(v)
  return v
}
const change = (v: Vault, a: string, b: string, path = PATH) => v.edit(path, v.notes.get(path)!.text.replace(a, b))
const copies = () => [...mock.files.keys()].filter(p => p.includes('(conflict'))

beforeEach(async () => {
  mock = new MockDav()
  await mock.listen()
  mock.put(PATH, BASE)
  mock.put('Sub/Other.md', 'see [[Note]]\n')
  dav = new WebDav({ baseUrl: mock.baseUrl, username: mock.username, password: mock.password })
  trees = new Trees()
  online = true
  afterSave = undefined
  afterTree = undefined
  notices = []
  open = []
  dbName = `test-${++counter}`
})
afterEach(async () => { for (const v of open) await v.close(); await mock.close() })

it('keeps every note when a list of the server fails or is incomplete', async () => {
  for (const p of ['A/B/one.md', 'A/B/two.md', 'A/three.md']) mock.put(p, p)
  const v = await device()
  expect(await v.sync()).toBe(true)
  const all = [...v.notes.keys()].sort()
  expect(all).toHaveLength(5)
  mock.put('A/B/four.md', 'x')
  mock.before = (method, path) => (method === 'PROPFIND' && path === 'A/B' ? 503 : undefined)
  expect(await v.sync()).toBe(false)
  mock.before = undefined
  mock.spoil = (path, body) => (path === 'A/B' ? body.slice(0, body.lastIndexOf('<d:response>')) : body)
  expect(await v.sync()).toBe(false)
  expect([...v.notes.keys()].sort()).toEqual(all)
  expect(notices).toEqual([])
  mock.spoil = undefined
  expect(await v.sync()).toBe(true)
  expect([...v.notes.keys()].sort()).toEqual([...all, 'A/B/four.md'].sort())
  // Nothing new: one request, and nothing read again.
  const before = mock.log.length
  expect(await v.sync()).toBe(true)
  expect(mock.log.slice(before).map(l => [l.method, l.path])).toEqual([['PROPFIND', '']])
})
it('knows the files of the vault, also after a restart, and finds them like Obsidian', async () => {
  mock.put('img/a.png', 'x')
  mock.put('Sub/img/b.png', 'x')
  const v = await device()
  await v.sync()
  expect(v.findFile('a.png', 'Sub/Other.md')).toBe('img/a.png')
  expect(v.findFile('./img/b.png', 'Sub/Other.md')).toBe('Sub/img/b.png')
  expect(v.findFile('../img/a.png', 'Sub/Other.md')).toBe('img/a.png')
  expect(v.findFile('c.png', PATH)).toBeNull()
  expect(v.fileUrl('img/a.png')).toContain(encodeURIComponent(mock.files.get('img/a.png')!.etag))
  await v.close()
  online = false
  expect((await device()).findFile('b.png', PATH)).toBe('Sub/img/b.png')
})
it('does not bring back a note that was deleted elsewhere, even if the page was closed right after saving', async () => {
  const v = await device()
  await v.sync()
  v.create('New.md', 'text')
  await v.sync()
  expect(mock.files.has('New.md')).toBe(true)
  await new Promise(r => setTimeout(r, 60))
  // As after a reload: only what is stored by now counts.
  const again = await device()
  mock.files.delete('New.md')
  await again.sync()
  expect(mock.files.has('New.md')).toBe(false)
  expect(again.notes.has('New.md')).toBe(false)
})
it('knows when notes were last changed, here or elsewhere, also after a restart', async () => {
  const old = new Date('2024-03-01T10:00:00Z')
  mock.put(PATH, BASE, old)
  mock.put('Sub/Other.md', 'x', old)
  mock.put('Third.md', 'x', old)
  const v = await device()
  await v.sync()
  expect(v.times.get(PATH)).toBe(old.getTime())
  const before = Date.now()
  change(v, 'one', 'ONE')
  expect(v.times.get(PATH)).toBeGreaterThanOrEqual(before)
  await v.rename('Third.md', 'Moved.md')
  expect([v.times.has('Third.md'), v.times.get('Moved.md')]).toEqual([false, old.getTime()])
  await v.create('New.md', 'x')
  await v.remove('Sub/Other.md')
  expect([v.times.has('Sub/Other.md'), v.times.get('New.md')! >= before]).toEqual([false, true])
  // The time of the server counts as soon as everything is saved there. It only has whole seconds.
  const later = new Date(Date.now() + 5 * 60_000)
  mock.put(PATH, mock.text(PATH) + 'elsewhere\n', later)
  await v.sync()
  await v.sync()
  expect(v.times.get(PATH)! % 1000).toBe(0)
  expect(v.times.get(PATH)).toBeGreaterThan(before - 1000)
  const known = [...v.times].sort()
  await v.close()
  online = false
  expect([...(await device()).times].sort()).toEqual(known)
})
it('keeps the links of a note up to date while it changes', async () => {
  const v = await device()
  await v.sync()
  expect(v.connections.back.get(PATH)).toHaveLength(1)
  change(v, '[[Note]]', 'nothing', 'Sub/Other.md')
  expect(v.connections.back.get(PATH)).toBeUndefined()
})
it('downloads everything, then only what changed', async () => {
  const v = await device()
  expect(await v.sync()).toBe(true)
  expect(v.notes.get(PATH)!.text).toBe(BASE)
  mock.put(PATH, 'new\n')
  mock.log = []
  await v.sync()
  expect(v.notes.get(PATH)!.text).toBe('new\n')
  expect(mock.log.filter(l => l.method === 'GET').map(l => l.path)).toEqual([PATH])
})

it('keeps offline edits and new notes across a restart', async () => {
  let v = await device()
  await v.sync()
  online = false
  change(v, 'one', 'ONE')
  v.create('Folder/New.md', 'fresh')
  expect(await v.sync()).toBe(false)
  expect(v.state.kind).toBe('offline')
  await v.close()

  v = await device()
  expect(v.waiting).toBe(2)
  expect(v.notes.get(PATH)!.text).toBe(BASE.replace('one', 'ONE'))
  online = true
  mock.put(PATH, BASE.replace('five', 'FIVE'))
  expect(await v.sync()).toBe(true)
  expect(mock.text(PATH)).toBe(BASE.replace('one', 'ONE').replace('five', 'FIVE'))
  expect(mock.text('Folder/New.md')).toBe('fresh')
  expect(v.waiting).toBe(0)
})

it('keeps both versions of an offline conflict on every device', async () => {
  const pc = await device('pc' + counter)
  const phone = await device('phone' + counter)
  await pc.sync(); await phone.sync()
  change(pc, 'two', 'pc')
  change(phone, 'two', 'phone')
  await pc.sync(); await phone.sync(); await pc.sync()
  expect(copies().map(p => mock.text(p))).toEqual([BASE.replace('two', 'phone')])
  for (const v of [pc, phone]) {
    expect(v.notes.get(PATH)!.text).toBe(BASE.replace('two', 'pc'))
    expect(v.notes.get(copies()[0]!)!.text).toBe(BASE.replace('two', 'phone'))
  }
})

it('keeps what is typed while a save is merging', async () => {
  const v = await device()
  await v.sync()
  mock.put(PATH, BASE.replace('five', 'FIVE'))
  change(v, 'one', 'ONE')
  afterSave = () => { afterSave = undefined; change(v, 'three', 'THREE') }
  await v.sync()
  expect(v.notes.get(PATH)!.text).toBe('ONE\ntwo\nTHREE\nfour\nFIVE\n')
  expect(mock.text(PATH)).toBe('ONE\ntwo\nTHREE\nfour\nFIVE\n')
  expect(copies()).toEqual([])
})

it('loses nothing when typing goes on during a conflict', async () => {
  const v = await device()
  await v.sync()
  mock.put(PATH, BASE.replace('one', 'theirs'))
  change(v, 'one', 'mine')
  afterSave = () => { afterSave = undefined; change(v, 'five', 'FIVE') }
  await v.sync()
  expect(mock.text(PATH)).toBe('theirs\ntwo\nthree\nfour\nFIVE\n')
  expect(copies().map(p => mock.text(p))).toEqual([BASE.replace('one', 'mine')])
})

it('does not lose an edit made while notes are being fetched', async () => {
  const v = await device()
  await v.sync()
  mock.put(PATH, BASE.replace('five', 'FIVE'))
  mock.before = method => { if (method === 'GET') { mock.before = undefined; change(v, 'one', 'ONE') } }
  await v.sync(); await v.sync()
  expect(mock.text(PATH)).toBe(BASE.replace('one', 'ONE').replace('five', 'FIVE'))
})

it('removes notes deleted elsewhere, but not edited or just created ones', async () => {
  const v = await device()
  await v.sync()
  mock.files.delete('Sub/Other.md')
  mock.files.delete(PATH)
  change(v, 'one', 'ONE')
  let created = false
  mock.before = method => { if (method === 'PROPFIND' && !created) { created = true; v.create('Late.md', 'x') } }
  await v.sync()
  expect([...v.notes.keys()].sort()).toEqual(['Late.md', PATH])
  expect(mock.text(PATH)).toBe(BASE.replace('one', 'ONE'))
  expect(notices.map(n => n.kind).sort()).toEqual(['deleted', 'restored'])
})

it('renames on the server and updates links', async () => {
  const v = await device()
  await v.sync()
  change(v, 'one', 'ONE')
  v.rename(PATH, 'Archive/Better name.md')
  await v.sync()
  expect(mock.text(PATH)).toBeUndefined()
  expect(mock.text('Archive/Better name.md')).toBe(BASE.replace('one', 'ONE'))
  expect(mock.text('Sub/Other.md')).toBe('see [[Better name]]\n')
  expect(v.notes.has(PATH)).toBe(false)
})

/** Everything on the server, without the versions. */
const there = () => Object.fromEntries([...mock.files.keys()].sort().map(p => [p, mock.text(p)]))

it('moves, deletes and makes folders offline, and catches up after a restart', async () => {
  mock.put('Old/A.md', 'a'); mock.put('Old/B.md', 'see [[A]]')
  let v = await device()
  await v.sync()
  online = false
  v.rename('Old/A.md', 'New/Aa.md')
  change(v, 'a', 'changed', 'New/Aa.md')
  v.rename('New/Aa.md', 'New/Deep/A3.md')
  v.remove('Old/B.md')
  v.remove(PATH)
  v.createFolder('Empty/Inside')
  await v.sync()
  expect(v.state.kind).toBe('offline')
  expect([...v.notes.keys()].sort()).toEqual(['New/Deep/A3.md', 'Sub/Other.md'])
  expect(v.waiting).toBe(5) // two deleted, one moved, two folders
  await v.close()
  v = await device()
  expect([...v.notes.keys()].sort()).toEqual(['New/Deep/A3.md', 'Sub/Other.md'])
  online = true
  await v.sync(false)
  expect(there()).toEqual({ 'New/Deep/A3.md': 'changed', 'Sub/Other.md': 'see [[Note]]\n' })
  expect(mock.folders.has('Empty/Inside')).toBe(true)
  expect([...v.notes.keys()].sort()).toEqual(['New/Deep/A3.md', 'Sub/Other.md'])
  expect(v.waiting).toBe(0)
  expect(notices).toEqual([])
})

it('lets two notes change places, and moves one to where another was', async () => {
  mock.put('A.md', 'a'); mock.put('B.md', 'b'); mock.put('C.md', 'c')
  const v = await device()
  await v.sync()
  online = false
  v.move(new Map([['A.md', 'B.md'], ['B.md', 'A.md']]))
  v.remove('C.md')
  v.rename(PATH, 'C.md')
  v.create(PATH, 'a new one')
  online = true
  await v.sync()
  expect(there()).toEqual({ 'A.md': 'b', 'B.md': 'a', 'C.md': BASE, [PATH]: 'a new one', 'Sub/Other.md': 'see [[C]]\n' })
  expect([...v.notes].map(([p, n]) => [p, n.text]).sort()).toEqual(Object.entries(there()))
  expect(v.waiting).toBe(0)
  expect(notices).toEqual([])
})

it('does nothing at all if one of several cannot move', async () => {
  mock.put('A.md', 'a'); mock.put('B/A.md', 'b')
  const v = await device()
  await v.sync()
  expect(() => v.move(new Map([[PATH, 'B/Note.md'], ['A.md', 'B/a.md']]))).toThrow(/already exists/)
  expect(() => v.move(new Map([[PATH, 'x/Y.md'], ['A.md', 'X/y.md']]))).toThrow(/more than one/)
  expect(() => v.rename(PATH, 'Note.txt')).toThrow()
  expect(v.notes.has(PATH)).toBe(true)
  expect(v.waiting).toBe(0)
})

it('loses nothing if a note that was moved here changed elsewhere', async () => {
  const [a, b] = [await device('one'), await device('two')]
  await a.sync(); await b.sync()
  online = false
  change(a, 'one', 'ONE')
  a.rename(PATH, 'Moved.md')
  online = true
  change(b, 'five', 'FIVE')
  await b.sync()
  await a.sync()
  expect(mock.text('Moved.md')).toBe(BASE.replace('one', 'ONE').replace('five', 'FIVE'))
  expect(mock.text(PATH)).toBeUndefined()
  await b.sync()
  expect([...b.notes.keys()].sort()).toEqual(['Moved.md', 'Sub/Other.md'])
  expect(copies()).toEqual([])
})

it('keeps an edited note that was deleted or moved elsewhere while it was moved here', async () => {
  const v = await device()
  await v.sync()
  online = false
  change(v, 'one', 'ONE')
  v.rename(PATH, 'Mine.md')
  v.rename('Sub/Other.md', 'Mine too.md')
  mock.files.delete(PATH)
  mock.files.delete('Sub/Other.md')
  online = true
  await v.sync()
  await v.sync()
  // The one without an edit follows the other device. Its link to the moved note was an edit, though.
  expect(there()).toEqual({ 'Mine.md': BASE.replace('one', 'ONE'), 'Mine too.md': 'see [[Mine]]\n' })
  v.rename('Mine.md', 'Again.md'); online = false; await v.sync(); mock.files.delete('Mine.md'); online = true
  await v.sync()
  expect(notices.at(-1)).toEqual({ kind: 'deleted', path: 'Again.md' })
  expect(v.notes.has('Again.md')).toBe(false)
})

it('finds another name if the new one was taken elsewhere in the meantime', async () => {
  const v = await device()
  await v.sync()
  online = false
  v.rename(PATH, 'Plan.md')
  mock.put('Plan.md', 'theirs')
  online = true
  await v.sync(); await v.sync()
  expect(there()).toEqual({ 'Plan.md': 'theirs', 'Plan 2.md': BASE, 'Sub/Other.md': 'see [[Plan 2]]\n' })
  expect(v.notes.get('Plan.md')!.text).toBe('theirs')
  expect(notices).toContainEqual({ kind: 'renamed', path: 'Plan.md', to: 'Plan 2.md' })
})

it('goes on where it stopped when an answer gets lost', async () => {
  mock.put('F/A.md', 'a'); mock.put('F/x.png', 'x')
  const v = await device()
  await v.sync()
  const real = { ...remote }
  const lost = <A extends unknown[]>(fn: (...a: A) => Promise<unknown>) => async (...a: A) => { await fn(...a); throw new ApiError(0, 'lost') }
  Object.assign(remote, { move: lost(real.move), moveFolder: lost(real.moveFolder), remove: lost(real.remove), removeFile: lost(real.removeFile), attach: lost(real.attach) })
  try {
    v.rename(PATH, 'Moved.md')
    v.moveFolder('F', 'G')
    v.remove('Sub/Other.md')
    await v.addFile('new.png', new Blob(['new']))
    for (let i = 0; i < 6; i++) await v.sync()
  } finally { Object.assign(remote, real) }
  await v.sync(); await v.sync()
  expect(there()).toEqual({ 'G/A.md': 'a', 'G/x.png': 'x', 'Moved.md': BASE, 'new.png': 'new' })
  expect([...v.notes.keys()].sort()).toEqual(['G/A.md', 'Moved.md'])
  expect([...v.files.keys()].sort()).toEqual(['G/x.png', 'new.png'])
  expect(v.waiting).toBe(0)
})

it('moves a folder in one step, with its files and what else is in it', async () => {
  mock.put('F/A.md', 'see ![[F/img/x.png]] and ![y](img/y.png)'); mock.put('F/img/x.png', 'x'); mock.put('F/img/y.png', 'y'); mock.put('F/.hidden', 'h'); mock.put('img/x.png', 'other')
  const v = await device()
  await v.sync()
  const calls: string[] = []
  mock.before = method => { calls.push(method) }
  v.moveFolder('F', 'Deep/G')
  expect(v.findFile('Deep/G/img/x.png', 'Deep/G/A.md')).toBe('Deep/G/img/x.png')
  expect(v.fileUrl('Deep/G/img/x.png')).toContain('path=F%2Fimg%2Fx.png')
  await v.sync()
  expect(calls.filter(m => m === 'MOVE')).toHaveLength(1)
  expect(there()).toMatchObject({ 'Deep/G/A.md': 'see ![[Deep/G/img/x.png]] and ![y](img/y.png)', 'Deep/G/img/x.png': 'x', 'Deep/G/.hidden': 'h' })
  expect([...mock.folders].filter(Boolean).sort()).toEqual(['Deep', 'Deep/G', 'Deep/G/img', 'Sub', 'img'].sort())
  expect(v.folders).toEqual(['Deep', 'Deep/G', 'Deep/G/img', 'Sub', 'img'].sort())
  expect(v.fileUrl('Deep/G/img/x.png')).toContain('path=Deep%2FG%2Fimg%2Fx.png')
  expect(v.waiting).toBe(0)
  expect(() => v.moveFolder('Deep', 'Deep/G/Deep')).toThrow(/itself/)
  expect(() => v.moveFolder('Deep', 'sub')).toThrow(/already exists/)
})

it('moves the files of a folder one by one if that folder is taken elsewhere', async () => {
  mock.put('F/A.md', 'a'); mock.put('F/x.png', 'x')
  const v = await device()
  await v.sync()
  online = false
  v.moveFolder('F', 'G')
  mock.put('G/A.md', 'theirs'); mock.put('F/Late.md', 'late')
  online = true
  await v.sync(); await v.sync()
  expect(there()).toMatchObject({ 'G/A.md': 'theirs', 'G/A 2.md': 'a', 'G/x.png': 'x', 'F/Late.md': 'late' })
  expect([...v.notes.keys()].sort()).toEqual(['F/Late.md', 'G/A 2.md', 'G/A.md', PATH, 'Sub/Other.md'].sort())
})

it('deletes a folder, but not what came into it elsewhere', async () => {
  for (const f of ['F', 'H']) { mock.put(f + '/A.md', 'a'); mock.put(f + '/s/x.png', 'x') }
  const v = await device()
  await v.sync()
  online = false
  v.removeFolder('F'); v.removeFolder('H')
  expect([...v.notes.keys(), ...v.files.keys(), ...v.folders].filter(p => /^[FH]/.test(p))).toEqual([])
  mock.put('F/New.md', 'new'); mock.put('F/A.md', 'changed')
  online = true
  await v.sync(); await v.sync()
  expect(there()).toEqual({ 'F/A.md': 'changed', 'F/New.md': 'new', [PATH]: BASE, 'Sub/Other.md': 'see [[Note]]\n' })
  expect(mock.folders.has('H')).toBe(false)
  expect(notices).toEqual([{ kind: 'kept', path: 'F/A.md' }])
  expect(v.notes.get('F/A.md')!.text).toBe('changed')
})

it('adds files offline and sends them later, also if they were moved or the name is taken', async () => {
  let v = await device()
  await v.sync()
  online = false
  expect(await v.addFile('img/a.png', new Blob(['one']))).toBe('img/a.png')
  expect(await v.addFile('img/a.png', new Blob(['two']))).toBe('img/a 2.png')
  await v.addFile('c.png', new Blob(['three']))
  change(v, 'one', '![[img/a.png]] ![[c.png]]')
  v.rename('c.png', 'pics/c.png')
  await v.addFile('never.png', new Blob(['x']))
  v.remove('never.png')
  await v.sync()
  await v.close()
  v = await device()
  const url = v.fileUrl('pics/c.png')
  expect(url).toMatch(/^blob:/)
  expect(await (await fetch(url)).text()).toBe('three')
  mock.put('img/a.png', 'theirs')
  online = true
  await v.sync(); await v.sync()
  expect(there()).toMatchObject({ 'img/a.png': 'theirs', 'pics/c.png': 'three' })
  expect(Object.values(there()).sort()).toEqual(expect.arrayContaining(['one', 'theirs', 'three', 'two']))
  const link = /!\[\[([^\]]*)\]\] !/.exec(mock.text(PATH)!)![1]!
  expect(mock.text(v.findFile(link, PATH)!)).toBe('one')
  expect(mock.files.has('never.png')).toBe(false)
  expect(v.fileUrl('pics/c.png')).toMatch(/^\/api/)
  expect(v.waiting).toBe(0)
})

it('keeps a file that the server does not take', async () => {
  const v = await device()
  await v.sync()
  const { attach } = remote
  remote.attach = async () => { throw new ApiError(413, 'too large') }
  try { await v.addFile('big.mp3', new Blob(['x'])); await v.sync() } finally { remote.attach = attach }
  expect(v.state).toEqual({ kind: 'error', message: 'too large' })
  expect(v.fileUrl('big.mp3')).toMatch(/^blob:/)
  await v.sync()
  expect(mock.text('big.mp3')).toBe('x')
  expect(v.state.kind).toBe('synced')
})

it('takes a change back that the server does not allow, and sends the rest', async () => {
  mock.put('Shared/A.md', 'a'); mock.put('Shared/B.md', 'b')
  const v = await device()
  await v.sync()
  mock.before = (method, path) => (path.startsWith('Shared') && method !== 'PROPFIND' && method !== 'GET' ? 403 : undefined)
  v.rename('Shared/A.md', 'Mine.md')
  v.remove('Shared/B.md')
  change(v, 'one', 'ONE')
  await v.sync(); await v.sync()
  expect(there()).toMatchObject({ 'Shared/A.md': 'a', 'Shared/B.md': 'b', [PATH]: BASE.replace('one', 'ONE') })
  expect([...v.notes.keys()].sort()).toEqual([PATH, 'Shared/A.md', 'Shared/B.md', 'Sub/Other.md'].sort())
  expect(notices.map(n => n.kind)).toEqual(['refused', 'refused'])
  expect(v.waiting).toBe(0)
})

it('follows a note that is moved or deleted while it is being saved', async () => {
  const v = await device()
  await v.sync()
  v.create('New.md', 'text'); v.create('Gone.md', 'text')
  afterSave = b => { if (b.path === 'New.md') v.rename('New.md', 'Moved.md'); if (b.path === 'Gone.md') v.remove('Gone.md') }
  await v.sync()
  afterSave = undefined
  await v.sync()
  expect(there()).toEqual({ 'Moved.md': 'text', [PATH]: BASE, 'Sub/Other.md': 'see [[Note]]\n' })
  expect([...v.notes.keys()].sort()).toEqual(['Moved.md', PATH, 'Sub/Other.md'].sort())
})

it('keeps what came from elsewhere into a note that is deleted while it is being saved', async () => {
  const v = await device()
  await v.sync()
  mock.put(PATH, BASE.replace('one', 'ONE'))
  change(v, 'five', 'FIVE')
  afterSave = () => { afterSave = undefined; v.remove(PATH) }
  await v.sync()
  await v.sync()
  expect(mock.text(PATH)).toBe(BASE.replace('one', 'ONE').replace('five', 'FIVE'))
  expect(v.notes.get(PATH)!.text).toBe(mock.text(PATH))
  expect(notices).toContainEqual({ kind: 'kept', path: PATH })
})
it('keeps a note that comes into a folder while that is being deleted because it is empty', async () => {
  mock.put('Old/x.md', 'x')
  const v = await device()
  await v.sync()
  v.removeFolder('Old')
  let looked = 0
  mock.before = (method, path) => { if (method === 'MOVE' && path === 'Old' && !looked++) mock.put('Old/new.md', 'new'); return undefined }
  await v.sync()
  await v.sync()
  mock.before = undefined
  expect(looked).toBe(1)
  expect(mock.text('Old/new.md')).toBe('new')
  expect(v.notes.get('Old/new.md')?.text).toBe('new')
  expect([...mock.folders].filter(f => f.includes('.topaz'))).toEqual([])
})
it('tells other windows what was moved and deleted', async () => {
  mock.put('x.png', 'x')
  const [a, b] = [await device(), await device()]
  await a.sync(); await b.sync()
  online = false
  change(a, 'one', 'ONE')
  a.rename(PATH, 'Moved.md')
  a.remove('Sub/Other.md')
  a.rename('x.png', 'y.png')
  await a.addFile('new.png', new Blob(['new']))
  await a.persist()
  await expect.poll(() => b.fileUrl('new.png')).toMatch(/^blob:/)
  expect([...b.notes.keys()]).toEqual(['Moved.md'])
  expect([...b.files.keys()].sort()).toEqual(['new.png', 'y.png'])
  online = true
  // The other window does the work.
  await b.sync(); await b.persist()
  expect(there()).toEqual({ 'Moved.md': BASE.replace('one', 'ONE'), 'new.png': 'new', 'y.png': 'x' })
  await expect.poll(() => a.waiting).toBe(0)
  await a.sync()
  expect(there()).toEqual({ 'Moved.md': BASE.replace('one', 'ONE'), 'new.png': 'new', 'y.png': 'x' })
})

it('does not delete a note that just changed elsewhere', async () => {
  const v = await device()
  await v.sync()
  mock.put(PATH, 'important\n')
  v.remove(PATH)
  await v.sync()
  expect(notices).toEqual([{ kind: 'kept', path: PATH }])
  expect(v.notes.get(PATH)!.text).toBe('important\n')
})

it('refuses names that are taken or not portable', async () => {
  const v = await device()
  await v.sync()
  for (const p of ['note.md', 'a:b.md', '.x.md', 'a//b.md', 'a#b.md']) expect(() => v.create(p), p).toThrow()
})

it('a note that is locked on the server does not hold up the others', async () => {
  const v = await device()
  await v.sync()
  mock.put('Locked.md', 'later')
  mock.put(PATH, 'changed elsewhere\n')
  mock.put('Good.md', 'good')
  mock.before = (method, path) => (method === 'GET' && (path === 'Locked.md' || path === PATH) ? 423 : undefined)
  const old = v.notes.get(PATH)!.text
  try {
    await v.sync(); await v.sync()
    expect([v.state.kind, v.notes.get('Good.md')!.text, v.notes.has('Locked.md'), v.notes.get(PATH)!.text]).toEqual(['synced', 'good', false, old])
    expect(notices.filter(n => n.kind === 'locked')).toMatchObject([{ count: 2 }])
  } finally { mock.before = undefined }
  await v.sync()
  expect([v.notes.get('Locked.md')!.text, v.notes.get(PATH)!.text]).toEqual(['later', 'changed elsewhere\n'])
})
it('says once which names cannot be used', async () => {
  const v = await device()
  mock.put('Odd/a\\b.md', 'x')
  await v.sync(); await v.sync()
  expect(notices).toEqual([{ kind: 'skipped', path: 'Odd/a\\b.md', count: 1 }])
  expect([v.state.kind, [...v.files.keys()], v.notes.has('Odd/a\\b.md')]).toEqual(['synced', [], false])
  mock.put('c\\d.md', 'x')
  await v.sync()
  expect(notices.slice(1)).toEqual([{ kind: 'skipped', path: 'c\\d.md', count: 1 }])
})
it('one bad note does not block the others', async () => {
  const v = await device()
  await v.sync()
  mock.put('Bad.md', Buffer.from([0xff]))
  mock.put('Good.md', 'good')
  await v.sync(); await v.sync()
  expect(v.notes.get('Good.md')!.text).toBe('good')
  expect(notices).toEqual([{ kind: 'unreadable', path: '', count: 1 }])
})

it('shares edits between two windows', async () => {
  const a = await device()
  const b = await device()
  await a.sync(); await b.sync()
  const seen: string[] = []
  b.watchTexts((_, t) => seen.push(t))
  change(a, 'one', 'ONE')
  await a.persist()
  await expect.poll(() => b.notes.get(PATH)!.text).toBe(BASE.replace('one', 'ONE'))
  expect(seen).toHaveLength(1)
  await Promise.all([a.sync(), b.sync()])
  expect(mock.text(PATH)).toBe(BASE.replace('one', 'ONE'))
  expect(copies()).toEqual([])
  // Undoing back to the server text must reach the other window as well.
  change(a, 'one', 'x'); change(a, 'x', 'one')
  change(a, 'ONE', 'draft'); await a.persist()
  await expect.poll(() => b.notes.get(PATH)!.text).toContain('draft')
  change(a, 'draft', 'ONE'); await a.persist()
  await expect.poll(() => b.notes.get(PATH)!.text).toBe(BASE.replace('one', 'ONE'))
})

it('keeps what the other window brought while a save was on its way, without locks', async () => {
  // Over plain http in a network, the browser has no locks, so two windows may sync at once.
  vi.stubGlobal('navigator', {})
  try {
    const a = await device(), b = await device()
    await a.sync()
    change(a, 'two', 'two and mine')
    await a.persist()
    await vi.waitFor(() => expect(b.notes.get(PATH)?.text).toContain('mine'))
    afterSave = async () => {
      afterSave = undefined
      await b.sync()
      // Another program takes the line away again, and the other window hears of it.
      mock.put(PATH, BASE.replace('five', 'five and theirs'))
      await b.sync()
      await b.persist()
      await vi.waitFor(() => expect(a.notes.get(PATH)?.text).toContain('theirs'))
      // Then the line is back.
      mock.put(PATH, BASE.replace('two', 'two and mine'))
    }
    await a.sync()
    await a.sync()
    expect(mock.text(PATH)).toContain('mine')
    expect(a.notes.get(PATH)!.text).toContain('mine')
  } finally { vi.unstubAllGlobals() }
})

it('an unsent edit survives another window downloading a newer version', async () => {
  const a = await device()
  const b = await device()
  await a.sync(); await b.sync()
  await a.persist(); await b.persist()
  mock.put(PATH, BASE.replace('five', 'FIVE'))
  change(a, 'one', 'ONE')
  await b.sync() // b has not heard of the edit yet, and stores the newer version first
  await b.persist()
  await a.persist()
  await expect.poll(() => b.notes.get(PATH)!.text).toBe(BASE.replace('one', 'ONE'))
  await a.close()
  const reopened = await device()
  expect(reopened.notes.get(PATH)!.text).toBe(BASE.replace('one', 'ONE'))
  await b.sync()
  expect(mock.text(PATH)).toBe(BASE.replace('one', 'ONE').replace('five', 'FIVE'))
})

it.each([PATH, 'New.md'])('keeps what was typed in one window while the other one gets the answer to a save (%s)', async path => {
  const a = await device(), b = await device()
  await a.sync(); await b.sync()
  let answered = false
  afterSave = async () => {
    afterSave = undefined
    await b.persist()
    await vi.waitFor(() => expect(a.notes.get(path)?.text).toContain('one 1'))
    change(a, 'one 1', 'one 1 2', path)
    await a.persist()
    await vi.waitFor(() => expect(b.notes.get(path)?.text).toContain('one 1 2'))
    // The other window has not heard of this yet when the answer comes, a moment later.
    change(a, 'one 1 2', 'one 1 2 3', path)
    await new Promise(r => setTimeout(r, 5))
    answered = true
  }
  // A new note is sent at once.
  if (path === PATH) change(b, 'one', 'one 1'); else b.create(path, 'one 1\n')
  await b.sync(false)
  expect(answered).toBe(true)
  await b.persist()
  await new Promise(r => setTimeout(r, 100))
  await a.persist()
  expect(a.notes.get(path)!.text).toContain('one 1 2 3')
  await vi.waitFor(() => expect(b.notes.get(path)!.text).toContain('one 1 2 3'))
  await b.sync(); await a.sync()
  // The server has an answer that the newer text does not know of. It may keep both, but must not lose it.
  expect([path, ...copies()].map(p => mock.text(p)).join()).toContain('one 1 2 3')
})

it('looks once more if asked to while a list is on its way', async () => {
  const v = await device()
  await v.sync()
  let asked: Promise<boolean> | undefined
  let lists = 0
  afterTree = () => {
    lists++
    if (asked) return
    // Too late for this list. "Sync now" has to find it all the same.
    mock.put('Late.md', 'late\n')
    asked = v.sync()
  }
  await v.sync()
  expect(await asked).toBe(true)
  expect(v.notes.get('Late.md')?.text).toBe('late\n')
  expect(lists).toBe(2)
})

// ---- Something is done here while the server is still at the step before ----
type Step = 'move' | 'moveFolder' | 'createFolder' | 'removeFolder'
/** Runs `act` once, when the server has done such a step but the answer is still on its way. */
async function during(step: Step, act: () => void, fn: () => Promise<unknown>) {
  const real = remote[step] as (...a: string[]) => Promise<any>
  let left = 1
  Object.assign(remote, { [step]: async (...a: string[]) => { const r = await real(...a); if (left-- > 0) act(); return r } })
  try { await fn() } finally { Object.assign(remote, { [step]: real }) }
  expect(left).toBeLessThanOrEqual(0)
}
const onServer = () => [...mock.files.keys()].filter(f => !['Sub/Other.md', PATH].includes(f)).sort()
async function withFolder() {
  mock.put('F/one.md', 'one'); mock.put('F/Deep/two.md', '[[one]]'); mock.put('F/Deep/paper.pdf', 'pdf')
  const v = await device()
  await v.sync()
  return v
}
const settle = async (v: Vault) => { for (let i = 0; i < 3; i++) expect(await v.sync()).toBe(true) }
/** The same here and on the server, with nothing left to do. */
function agrees(v: Vault, files: string[]) {
  expect(onServer()).toEqual(files)
  expect([...v.notes.keys(), ...v.files.keys()].filter(f => !['Sub/Other.md', PATH].includes(f)).sort()).toEqual(files)
  expect(v.waiting).toBe(0)
  expect(v.folders.filter(f => f !== 'Sub')).toEqual([...mock.folders].filter(f => f && f !== 'Sub').sort())
}
it('deletes a folder for good that was renamed a moment before', async () => {
  const v = await withFolder()
  v.moveFolder('F', 'G')
  await during('moveFolder', () => v.removeFolder('G'), () => v.sync())
  await settle(v)
  agrees(v, [])
  expect(v.folders).toEqual(['Sub'])
})
it('takes a renamed folder back while the server is still renaming it', async () => {
  const v = await withFolder()
  v.moveFolder('F', 'G')
  await during('moveFolder', () => v.moveFolder('G', 'F'), () => v.sync())
  await settle(v)
  agrees(v, ['F/Deep/paper.pdf', 'F/Deep/two.md', 'F/one.md'])
  expect(notices).toEqual([])
})
it('moves on what the server is still moving', async () => {
  const v = await withFolder()
  v.moveFolder('F', 'G')
  await during('moveFolder', () => { v.rename('G/one.md', 'Top.md'); v.remove('G/Deep/paper.pdf') }, () => v.sync())
  await settle(v)
  agrees(v, ['G/Deep/two.md', 'Top.md'])
})
it('takes back or deletes a single note or file while the server is moving it', async () => {
  const v = await withFolder()
  v.rename('F/one.md', 'F/uno.md')
  await during('move', () => v.rename('F/uno.md', 'F/one.md'), () => v.sync())
  await settle(v)
  v.rename('F/Deep/paper.pdf', 'F/paper.pdf')
  await during('move', () => v.rename('F/paper.pdf', 'F/Deep/paper.pdf'), () => v.sync())
  await settle(v)
  agrees(v, ['F/Deep/paper.pdf', 'F/Deep/two.md', 'F/one.md'])
  v.rename('F/one.md', 'F/uno.md')
  await during('move', () => v.remove('F/uno.md'), () => v.sync())
  await settle(v)
  agrees(v, ['F/Deep/paper.pdf', 'F/Deep/two.md'])
  expect(notices).toEqual([])
})
it('deletes a new folder, or makes a deleted one again, while the server is at it', async () => {
  const v = await device()
  await v.sync()
  v.createFolder('New')
  await during('createFolder', () => v.removeFolder('New'), () => v.sync())
  await settle(v)
  agrees(v, [])
  expect(v.folders).toEqual(['Sub'])
  v.createFolder('Again')
  await settle(v)
  v.removeFolder('Again')
  await during('removeFolder', () => v.createFolder('Again'), () => v.sync())
  await settle(v)
  expect(v.folders).toEqual(['Again', 'Sub'])
  expect(mock.folders.has('Again')).toBe(true)
})

const lose = (n: number) => { for (const p of [...mock.files.keys()].slice(0, n)) mock.files.delete(p) }
it('asks before it deletes most of the notes, because the server may have lost them', async () => {
  for (let i = 0; i < 20; i++) mock.put(`Many/${i}.md`, `text ${i}\n`)
  const v = await device()
  await v.sync()
  const all = [...v.notes.keys()].sort()
  lose(999)
  await v.sync()
  expect([...v.notes.keys()].sort()).toEqual(all)
  expect(v.missing).toHaveLength(all.length)
  expect(notices).toEqual([])
  // It is still so after a restart, and what is typed in the meantime is sent.
  await v.close()
  const w = await device()
  change(w, 'one', 'ONE')
  await w.sync()
  expect(w.missing).toHaveLength(all.length - 1)
  expect(mock.text(PATH)).toContain('ONE')
  expect(await w.sendMissing()).toBe(true)
  expect(w.missing).toEqual([])
  expect([...mock.files.keys()].sort()).toEqual(all)
  expect(mock.text('Many/7.md')).toBe('text 7\n')
  expect(copies()).toEqual([])
})
it('deletes many notes if that is confirmed, and asks again the next time', async () => {
  for (let i = 0; i < 20; i++) mock.put(`Many/${i}.md`, 'x')
  const v = await device()
  await v.sync()
  lose(999)
  await v.sync()
  await v.dropMissing()
  expect(v.notes.size).toBe(0)
  for (let i = 0; i < 20; i++) mock.put(`Again/${i}.md`, 'x')
  await v.sync()
  lose(999)
  await v.sync()
  expect(v.missing).toHaveLength(20)
})
it('does not ask when notes come back, a folder was renamed elsewhere, or only some are gone', async () => {
  for (let i = 0; i < 20; i++) mock.put(`Many/${i}.md`, `text ${i}`)
  const v = await device()
  await v.sync()
  const kept = new Map(mock.files)
  lose(999)
  await v.sync()
  for (const [p, f] of kept) mock.files.set(p, f)
  await v.sync()
  expect(v.missing).toEqual([])
  for (let i = 0; i < 20; i++) { mock.files.delete(`Many/${i}.md`); mock.put(`Other/${i}.md`, `text ${i}`) }
  await v.sync()
  expect(v.missing).toEqual([])
  expect(v.notes.has('Other/3.md') && !v.notes.has('Many/3.md')).toBe(true)
  lose(4)
  await v.sync()
  expect(v.missing).toEqual([])
  expect(v.notes.size).toBe(18)
})

it('keeps the last text of a note that was deleted before it was saved', async () => {
  const kept: string[] = []
  Object.assign(remote, { keepDeleted: (p: string, text: string) => asApi(async () => { kept.push(`${p}: ${text}`) }) })
  try {
    const v = await device()
    await v.sync()
    online = false
    v.create('Offline.md', 'written on the train')
    v.create('Back.md', 'deleted and taken back')
    v.create('Empty.md')
    change(v, 'three', 'three, and more')
    for (const p of ['Offline.md', 'Back.md', 'Empty.md', PATH]) v.remove(p)
    v.create('Back.md', 'deleted and taken back')
    await v.sync()
    expect(kept).toEqual([])
    online = true
    await v.sync()
    expect(kept).toEqual(['Offline.md: written on the train', 'Note.md: one\ntwo\nthree, and more\nfour\nfive\n'])
    expect([mock.files.has(PATH), mock.files.has('Back.md'), v.waiting]).toEqual([false, true, 0])
    // What the server has already needs nothing more.
    v.remove('Back.md')
    await v.sync()
    expect(kept).toHaveLength(2)
  } finally { delete (remote as { keepDeleted?: unknown }).keepDeleted }
})
