import 'fake-indexeddb/auto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { addAttachment } from '../../server/src/attachments.ts'
import { LocalVault } from '../../server/src/localVault.ts'
import { MockDav } from '../../server/src/mock-dav.ts'
import { readMany, saveNote } from '../../server/src/save.ts'
import { Trees } from '../../server/src/trees.ts'
import { DavError, WebDav } from '../../server/src/webdav.ts'
import { ApiError, type SaveRequest } from '../src/api.ts'
import { Vault } from '../src/vault.ts'

/** Always the same numbers for the same seed, so that a failure can be looked at again. */
function dice(seed: number) {
  let a = seed * 0x9e3779b9 | 0
  const next = () => { a = a + 0x6d2b79f5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 2 ** 32 }
  return { chance: (p: number) => next() < p, below: (n: number) => Math.floor(next() * n), of: <T>(list: T[]): T => list[Math.floor(next() * list.length)]! }
}
const FOLDERS = ['', 'A', 'B', 'A/C']
const NAMES = ['one', 'two', 'three', 'Four']
let counter = 0

/** Two devices do whatever comes to mind, with a bad connection. In the end both have the same, and nothing that was written is gone. */
async function play(seed: number, server: WebDav, trouble: number, log: string[]) {
  const d = dice(seed)
  const trees = new Trees()
  let calm = false
  const via = async <T>(what: string, fn: () => Promise<T>): Promise<T> => {
    if (!calm && d.chance(trouble)) { log.push(`  ${what}: no connection`); throw new ApiError(0, 'offline') }
    try {
      const r = await fn()
      // The server has done it, but its answer gets lost.
      if (!/^(tree|read)/.test(what)) log.push(`  ${what}: done${what.startsWith('save') ? ' ' + JSON.stringify(r) : ''}`)
      if (!calm && d.chance(trouble / 2)) { log.push(`  ${what}: done, answer lost`); throw new ApiError(0, 'offline') }
      return r
    } catch (e) { throw e instanceof DavError ? new ApiError(e.status === 412 ? 409 : e.status, e.message) : e }
  }
  const remote = {
    tree: (full: boolean) => via('tree', () => trees.list(server, '', full)),
    read: (p: string[]) => via('read', () => readMany(server, p)),
    save: (b: SaveRequest) => via(`save ${b.path}`, () => saveNote(server, b)),
    move: (a: string, b: string) => via(`move ${a} ${b}`, () => server.move(a, b)),
    remove: (p: string, e: string) => via(`remove ${p}`, () => server.remove(p, e)),
    removeFile: (p: string, e: string) => via(`remove ${p}`, () => server.remove(p, e)),
    createFolder: (p: string) => via(`mkdir ${p}`, () => server.mkdirs(p)),
    moveFolder: (a: string, b: string) => via(`move folder ${a} ${b}`, async () => { await server.list(a); await server.move(a, b) }),
    removeFolder: (p: string) => via(`rmdir ${p}`, () => server.removeEmptyFolder(p)),
    attach: (p: string, f: Blob) => via(`attach ${p}`, async () => {
      if (p.includes('/')) await server.mkdirs(p.split('/').slice(0, -1).join('/'))
      return { path: await addAttachment(server, p, Buffer.from(await f.arrayBuffer())) }
    }),
  }
  const names = [`chaos-${++counter}-a`, `chaos-${counter}-b`]
  const devices = await Promise.all(names.map(n => Vault.open(n, remote, 1e8)))
  const lines = new Set<string>()
  /** Whoever deletes a note has seen what is in it. */
  const deleted = new Set<string>()
  const linesOf = (text: string) => text.split('\n').filter(Boolean)
  let n = 0
  const syncs: Promise<unknown>[] = []
  for (let i = 0; i < 40; i++) {
    const at = d.below(2)
    const v = devices[at]!
    const paths = [...v.notes.keys()].sort()
    const files = [...v.files.keys()].sort()
    const what = d.below(15)
    const say = (s: string) => log.push(`${names[at]!.slice(-1)} ${s}`)
    const place = () => [d.of(FOLDERS), d.of(NAMES) + '.md'].filter(Boolean).join('/')
    try {
      if (what < 2) { const p = place(); const line = `line ${++n}`; v.create(p, line + '\n'); lines.add(line); say(`create ${p}: ${line}`) }
      else if (what < 6 && paths.length) {
        const p = d.of(paths), old = linesOf(v.notes.get(p)!.text), line = `line ${++n}`
        old.splice(d.below(old.length + 1), 0, line)
        v.edit(p, old.join('\n') + '\n'); lines.add(line); say(`edit ${p}: ${line}`)
      } else if (what === 6 && paths.length) { const p = d.of(paths), to = place(); v.rename(p, to); say(`rename ${p} ${to}`) }
      else if (what === 7 && paths.length && d.chance(0.6)) { const p = d.of(paths); const text = v.notes.get(p)!.text; v.remove(p); for (const l of linesOf(text)) deleted.add(l); say(`remove ${p}`) }
      else if (what === 8 && v.folders.length) { const f = d.of(v.folders), to = d.of(['D', 'A/E', 'B', 'B/F', 'A']); v.moveFolder(f, to); say(`move folder ${f} ${to}`) }
      else if (what === 9 && d.chance(0.4)) { await Promise.all(syncs.splice(0)); await v.close(); devices[at] = await Vault.open(names[at]!, remote, 1e8); say('restart') }
      else if (what === 12) { const p = place().replace('.md', '.txt'), line = `file ${++n}`; lines.add(line); const to = await v.addFile(p, new Blob([line])); say(`add ${to}: ${line}`) }
      else if (what === 13 && files.length) { const p = d.of(files), to = place().replace('.md', '.txt'); v.rename(p, to); say(`rename ${p} ${to}`) }
      else { say('sync'); const s = v.sync(); if (d.chance(0.7)) await s; else syncs.push(s) }
    } catch (e) { if (!(e instanceof Error) || e instanceof TypeError) throw e; /* a name that is taken */ }
  }
  await Promise.all(syncs)
  calm = true
  log.push('---')
  for (let i = 0; i < 6; i++) for (const v of devices) await v.sync(true, true)
  const list = (await server.tree()).filter(e => e.type === 'file').map(e => e.path)
  const files = list.filter(p => p.endsWith('.txt')).sort()
  const written = await Promise.all(files.map(async p => (await server.read(p)).content))
  const there = new Map((await readMany(server, list.filter(p => p.endsWith('.md')))).map(r => [r.path, 'content' in r ? r.content : '']))
  const of = (v: Vault) => Object.fromEntries([...v.notes].map(([p, x]) => [p, x.text]).sort())
  const state = { devices: devices.map(of), files: devices.map(v => [...v.files.keys()].sort()), waiting: devices.map(v => v.waiting), states: devices.map(v => v.state.kind) }
  for (const v of devices) await v.erase()
  const all = new Set([...there.values()].flatMap(linesOf).concat(written))
  const server_ = Object.fromEntries([...there].sort())
  expect(state).toEqual({ devices: [server_, server_], files: [files, files], waiting: [0, 0], states: ['synced', 'synced'] })
  expect([...lines].filter(l => !all.has(l) && !deleted.has(l)), 'lines that are gone').toEqual([])
}

const COUNT = Number(process.env.CHAOS ?? 40)
const FIRST = Number(process.env.SEED ?? 1)
for (const [name, kind] of [['a WebDAV server', 'dav'], ['a folder on the disk', 'disk']] as const) {
  it(`two devices agree in the end and lose nothing, with ${name}`, { timeout: 100_000 }, async () => {
    for (let seed = FIRST; seed < FIRST + COUNT; seed++) {
      const log: string[] = []
      const mock = new MockDav()
      const dir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
      await mock.listen()
      const server = kind === 'dav' ? new WebDav({ baseUrl: mock.baseUrl, username: mock.username, password: mock.password }) : new LocalVault('local://1/', dir)
      try { await play(seed, server, seed % 3 ? 0.12 : 0, log) } catch (e) { (e as Error).message = `Seed ${seed}\n${log.join('\n')}\n${(e as Error).message}`; throw e } finally { await mock.close(); rmSync(dir, { recursive: true }) }
    }
  })
}
