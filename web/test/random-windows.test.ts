import 'fake-indexeddb/auto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { LocalVault } from '../../server/src/localVault.ts'
import { readMany, saveNote } from '../../server/src/save.ts'
import { DavError } from '../../server/src/webdav.ts'
import { ApiError, type SaveRequest } from '../src/api.ts'
import { Vault } from '../src/vault.ts'
import { bad, random } from './dice.ts'

/** Browsers let only one window sync at a time, over HTTPS and on this computer. Older versions of Node do not know these locks. */
if (!globalThis.navigator?.locks) {
  const ends = new Map<string, Promise<unknown>>()
  const request = <T>(name: string, fn: () => Promise<T>) => { const run = (ends.get(name) ?? Promise.resolve()).then(fn); ends.set(name, run.catch(() => {})); return run }
  Object.defineProperty(globalThis.navigator, 'locks', { value: { request } })
}

let counter = 0
const FOLDERS = ['', 'A/', 'B/', 'A/C/']
const NAMES = ['one', 'two', 'three']

/** Two windows of one browser share what is stored. Another program, such as Syncthing, changes the same folder on the server. */
random('two windows and another program', 40, async (d, seed) => {
  const dir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  const server = new LocalVault('local://1/', dir)
  const log: string[] = []
  const trouble = seed % 2 ? 0 : 0.1
  let calm = false
  const onTheirWay = new Set<Promise<unknown>>()
  const via = <T>(what: string, fn: () => Promise<T>): Promise<T> => {
    const r = ask(what, fn), end = r.then(() => {}, () => {}).finally(() => onTheirWay.delete(end))
    onTheirWay.add(end)
    return r
  }
  /** The server is doing nothing, and has not for a moment. On a slow computer, the windows also sync by themselves in between. */
  const quiet = async () => { do { await Promise.all([...onTheirWay]); await new Promise(r => setTimeout(r, 5)) } while (onTheirWay.size) }
  const ask = async <T>(what: string, fn: () => Promise<T>): Promise<T> => {
    if (!calm && d.chance(trouble)) { log.push(`  ${what}: no connection`); throw new ApiError(0, 'offline') }
    try {
      const r = await fn()
      if (!calm && d.chance(trouble)) { log.push(`  ${what}: done, answer lost`); throw new ApiError(0, 'offline') }
      if (!/^(tree|read)/.test(what)) log.push(`  ${what}: done ${JSON.stringify(r) ?? ''}`)
      return r
    } catch (e) { throw e instanceof DavError ? new ApiError(e.status === 412 ? 409 : e.status, e.message) : e }
  }
  const remote = {
    tree: () => via('tree', () => server.tree()),
    read: (p: string[]) => via(`read ${p}`, () => readMany(server, p)),
    save: (b: SaveRequest) => via(`save ${b.path} ${JSON.stringify(b.content)}`, () => saveNote(server, b)),
    move: (a: string, b: string) => via(`move ${a} ${b}`, () => server.move(a, b)),
    remove: (p: string, e: string) => via(`remove ${p}`, () => server.remove(p, e)),
    removeFile: (p: string, e: string) => via(`remove ${p}`, () => server.remove(p, e)),
    createFolder: (p: string) => via(`mkdir ${p}`, () => server.mkdirs(p)),
    moveFolder: (a: string, b: string) => via(`move folder ${a} ${b}`, async () => { await server.list(a); await server.move(a, b) }),
    removeFolder: (p: string) => via(`rmdir ${p}`, () => server.removeEmptyFolder(p)),
    attach: () => Promise.reject(new Error('not here')),
  }
  const name = `windows-${++counter}`
  const windows = [await Vault.open(name, remote, 1e8), await Vault.open(name, remote, 1e8)]
  const lines = new Set<string>(), deleted = new Set<string>()
  const linesOf = (text: string) => text.split('\n').filter(Boolean)
  const drop = (text: string) => { for (const l of linesOf(text)) deleted.add(l) }
  const onDisk = () => (readdirSync(dir, { recursive: true }) as string[]).filter(p => p.endsWith('.md')).sort()
  let n = 0
  let wrong: unknown
  const syncs: Promise<unknown>[] = []
  const textsOf = (w: Vault) => JSON.stringify([...w.notes].map(([p, x]) => [p, x.text]).sort((x, y) => (x[0]! < y[0]! ? -1 : 1)))
  /** What one window does reaches the other within a moment, and people do not switch faster than that. A busy computer needs longer. */
  const settle = async () => {
    for (const w of windows) await w.persist()
    await new Promise(r => setTimeout(r, 5))
    for (const end = Date.now() + 1000; textsOf(windows[0]!) !== textsOf(windows[1]!) && Date.now() < end;) await new Promise(r => setTimeout(r, 2))
  }
  try {
    for (let i = 0; i < 30; i++) {
      const at = d.below(2), v = windows[at]!, paths = [...v.notes.keys()].sort(), what = d.below(16), place = () => d.of(FOLDERS) + d.of(NAMES) + '.md'
      const say = (s: string) => log.push(`${'ab'[at]} ${s}`)
      const insert = (old: string) => { const all = linesOf(old), line = `line ${++n}`; all.splice(d.below(all.length + 1), 0, line); lines.add(line); return all.join('\n') + '\n' }
      if (what < 2) { const p = place(); if (!v.notes.has(p)) { const text = insert(''); v.create(p, text); say(`create ${p} ${JSON.stringify(text)}`) } }
      else if (what < 6 && paths.length) { const p = d.of(paths), text = insert(v.notes.get(p)!.text); v.edit(p, text); say(`edit ${p} ${JSON.stringify(text)}`) }
      else if (what === 6 && paths.length) { const p = d.of(paths); drop(v.notes.get(p)!.text); v.remove(p); say(`remove ${p}`) }
      else if (what === 7 && paths.length) { const p = d.of(paths), to = place(); if (!v.notes.has(to)) { v.rename(p, to); say(`rename ${p} ${to}`) } }
      else if (what === 8 && v.folders.length) { const f = d.of(v.folders); for (const [p, x] of v.notes) if (p.startsWith(f + '/')) drop(x.text); v.removeFolder(f); say(`remove folder ${f}`) }
      else if (what < 12) {
        // The other program. It knows nothing of versions, and simply writes. Not in the same millisecond as the server, which nobody could tell apart.
        await Promise.all(syncs)
        await quiet()
        const all = onDisk(), p = all.length && d.chance(0.8) ? d.of(all) : null, how = d.below(4)
        if (!p) { const to = place(); if (!all.includes(to)) { mkdirSync(dirname(join(dir, to)), { recursive: true }); const text = insert(''); writeFileSync(join(dir, to), text); log.push(`disk new ${to} ${JSON.stringify(text)}`) } }
        else if (how < 2) { const text = insert(readFileSync(join(dir, p), 'utf8')); writeFileSync(join(dir, p), text); log.push(`disk change ${p} ${JSON.stringify(text)}`) }
        else if (how === 2) { drop(readFileSync(join(dir, p), 'utf8')); rmSync(join(dir, p)); log.push(`disk remove ${p}`) }
        else { const to = place(); if (!all.includes(to)) { mkdirSync(dirname(join(dir, to)), { recursive: true }); renameSync(join(dir, p), join(dir, to)); log.push(`disk rename ${p} ${to}`) } }
      } else { say('sync'); const s = v.sync().catch((e: unknown) => { wrong ??= e }); if (d.chance(0.6)) await s; else syncs.push(s) }
      await settle()
    }
    await Promise.all(syncs)
    calm = true
    log.push('---')
    for (let i = 0; i < 6; i++) for (const w of windows) { await settle(); await w.sync(true, true) }
    await settle()
    if (wrong) throw wrong
    await quiet()
    const there = JSON.stringify(onDisk().map(p => [p, readFileSync(join(dir, p), 'utf8')]))
    const [a, b] = windows.map(textsOf)
    const end = `\na     ${a}\nb     ${b}\ndisk  ${there}\nwaiting ${windows.map(w => w.waiting)} ${JSON.stringify(windows.map(w => w.state))}`
    if (a !== there || b !== there || windows.some(w => w.waiting)) bad('Not the same', log.join('\n') + end)
    const gone = [...lines].filter(l => !deleted.has(l) && !there.includes(l + '\\n'))
    if (gone.length) bad(`Gone: ${gone.join(', ')}`, log.join('\n') + end)
  } finally { await windows[0]!.close(); await windows[1]!.erase(); rmSync(dir, { recursive: true }) }
})
