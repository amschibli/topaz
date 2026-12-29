import 'fake-indexeddb/auto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { addAttachment } from '../../server/src/attachments.ts'
import { LocalVault } from '../../server/src/localVault.ts'
import { readMany, saveNote } from '../../server/src/save.ts'
import { DavError } from '../../server/src/webdav.ts'
import { ApiError, type SaveRequest } from '../src/api.ts'
import { Vault } from '../src/vault.ts'
import { bad, random } from './dice.ts'

let counter = 0

/** Nobody else changes anything here. So there is nothing to merge, and the server has to end up with exactly what is on the device. */
random('one device with a bad connection', 60, async d => {
  const dir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  const server = new LocalVault('local://1/', dir)
  const log: string[] = []
  let calm = false
  const onTheirWay = new Set<Promise<unknown>>()
  const via = <T>(what: string, fn: () => Promise<T>): Promise<T> => {
    const r = ask(what, fn), end = r.then(() => {}, () => {}).finally(() => onTheirWay.delete(end))
    onTheirWay.add(end)
    return r
  }
  const ask = async <T>(what: string, fn: () => Promise<T>): Promise<T> => {
    if (!calm && d.chance(0.15)) { log.push(`  ${what}: no connection`); throw new ApiError(0, 'offline') }
    try {
      const r = await fn()
      if (!calm && d.chance(0.25)) { log.push(`  ${what}: done, answer lost`); throw new ApiError(0, 'offline') }
      if (!/^(tree|read)/.test(what)) log.push(`  ${what}: done`)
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
    attach: (p: string, f: Blob) => via(`attach ${p}`, async () => {
      if (p.includes('/')) await server.mkdirs(p.split('/').slice(0, -1).join('/'))
      return { path: await addAttachment(server, p, Buffer.from(await f.arrayBuffer())) }
    }),
  }
  const name = `typing-${++counter}`
  let v = await Vault.open(name, remote, 1e8)
  const watch = () => { v.onNotice = n => { log.push(`  notice ${JSON.stringify(n)}`); const x = n.kind === 'renamed' ? files.get(n.path) : undefined; if (n.kind === 'renamed' && x) { files.delete(n.path); files.set(n.to, x) } else if (n.kind !== 'renamed') bad(`A notice about something that nobody else did: ${n.kind}`, log.join('\n')) } }
  let wrong: unknown
  let n = 0
  /** What is in each file, by its place here. */
  let files = new Map<string, string>()
  const upTo = (path: string) => path.split('/').slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join('/'))
  const allFolders = () => new Set([...v.folders, ...[...v.notes.keys(), ...v.files.keys()].flatMap(upTo)])
  const tryTo = (what: string, fn: () => void) => { try { fn(); log.push(what); return true } catch (e) { if (e instanceof TypeError) throw e; return false /* a name that is taken */ } }
  const syncs: Promise<unknown>[] = []
  const sync = () => v.sync().catch((e: unknown) => { wrong ??= e })
  watch()
  try {
    for (let i = 0; i < 30; i++) {
      const paths = [...v.notes.keys()].sort()
      const what = d.below(20), inside = (f: string) => (p: string) => p.startsWith(f + '/')
      if (!paths.length || what === 0) {
        const p = [d.of(['', 'A', 'B']), d.of(['one', 'two', 'three']) + '.md'].filter(Boolean).join('/')
        if (!v.notes.has(p)) { const text = d.chance(0.3) ? '' : `# ${d.below(100)}\n`; v.create(p, text); log.push(`create ${p} ${JSON.stringify(text)}`) }
      } else if (what < 8) {
        const p = d.of(paths), old = v.notes.get(p)!.text
        const at = d.chance(0.8) ? old.length : d.below(old.length + 1)
        const text = d.chance(0.8) ? old.slice(0, at) + d.of(['a', 'word ', 'more', '\n', '\n- [ ] ']) + old.slice(at) : old.slice(0, -1 - d.below(4))
        v.edit(p, text); log.push(`type ${p} ${JSON.stringify(text)}`)
      } else if (what === 8) { const p = d.of(paths); v.remove(p); log.push(`remove ${p}`) }
      else if (what === 9) { const p = d.of(paths), to = d.of(['', 'A/', 'B/']) + d.of(['one', 'two', 'three']) + '.md'; if (!v.notes.has(to)) { v.rename(p, to); log.push(`rename ${p} ${to}`) } }
      else if (what === 10) { log.push('closed and opened again'); await v.close(); await Promise.all([...onTheirWay]) /* what was on its way arrives, and nobody hears the answer */; v = await Vault.open(name, remote, 1e8); watch() }
      else if (what === 11 && allFolders().size) {
        const f = d.of([...allFolders()].sort()), to = d.of(['A', 'B', 'D', 'A/E', 'B/F'])
        if (f !== to && tryTo(`move folder ${f} ${to}`, () => v.moveFolder(f, to))) files = new Map([...files].map(([p, x]) => [inside(f)(p) ? to + p.slice(f.length) : p, x]))
      } else if (what === 12 && allFolders().size) { const f = d.of([...allFolders()].sort()); if (tryTo(`remove folder ${f}`, () => v.removeFolder(f))) files = new Map([...files].filter(([p]) => !inside(f)(p))) }
      else if (what === 13) { const p = await v.addFile(d.of(['', 'A/', 'B/']) + d.of(['x', 'y']) + '.txt', new Blob([`file ${++n}`])); files.set(p, `file ${n}`); log.push(`add ${p}: file ${n}`) }
      else if (what === 14 && files.size) {
        const p = d.of([...files.keys()]), to = d.of(['', 'A/', 'D/']) + d.of(['x', 'y', 'z']) + '.txt', x = files.get(p)!
        if (d.chance(0.4)) { if (tryTo(`remove ${p}`, () => v.remove(p))) files.delete(p) }
        else if (p !== to && tryTo(`rename ${p} ${to}`, () => v.rename(p, to))) { files.delete(p); files.set(to, x) }
      }
      else { log.push('sync'); const s = sync(); if (d.chance(0.6)) await s; else syncs.push(s) }
    }
    await Promise.all(syncs)
    calm = true
    log.push('---')
    // An empty folder may stay behind after several lost answers, but none may be missing.
    const folders = allFolders()
    const here = Object.fromEntries([...v.notes].map(([p, n]): [string, string] => [p, n.text]).sort())
    for (let i = 0; i < 4; i++) await v.sync(true, true)
    if (wrong) throw wrong
    const list = (await server.tree()).filter(e => e.type === 'file').map(e => e.path)
    const there = Object.fromEntries((await readMany(server, list)).map((r): [string, string] => [r.path, 'content' in r ? r.content : '?']).sort())
    const after = Object.fromEntries([...v.notes].map(([p, n]): [string, string] => [p, n.text]).sort())
    const mine = JSON.stringify([...files].sort())
    const other = JSON.stringify(list.filter(p => p.endsWith('.txt')).sort().map(p => [p, readFileSync(join(dir, p), 'utf8')]))
    for (const p of files.keys()) { delete there[p] }
    log.push(`files ${mine}`, `there ${other}`, `folders ${[...folders]} / ${v.folders.join()}`)
    if (mine !== other || JSON.stringify([...v.files.keys()].sort()) !== JSON.stringify([...files.keys()].sort())) bad('Not the same files', log.join('\n'))
    if (JSON.stringify([here, here]) !== JSON.stringify([after, there]) || v.waiting || [...folders].some(f => !v.folders.includes(f))) bad('Not the same', `${log.join('\n')}\nhere  ${JSON.stringify(here)}\nafter ${JSON.stringify(after)}\nthere ${JSON.stringify(there)}`)
  } finally { await v.erase(); rmSync(dir, { recursive: true }) }
})
