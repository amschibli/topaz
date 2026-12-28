// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest'
import { zipSync, strToU8 } from 'fflate'
import { contentOf, copyName, copyNews, isDue, KEEP, makeCopy, readState } from '../src/phone/copies.ts'
import type { CopyPlace } from '../src/phone/place.ts'
import { readZip } from '../src/restore.ts'
import type { Vault } from '../src/vault.ts'

const DAY = 24 * 3600_000
let there: string[]
let folder: { name: string; ok: boolean } | null
let broken: string
const place: CopyPlace = {
  folder: async () => folder, choose: async () => folder, forget: async () => {},
  async write(name, started) {
    const at = `${name}#${there.length}#${Math.random()}`
    there.push(at)
    started(at)
    if (broken) throw new Error(broken)
    return { place: at, bytes: 10 }
  },
  async remove(at) { there = there.filter(x => x !== at) },
}
const vaultOf = (...texts: string[]) => ({ notes: new Map(texts.map((text, i) => [`${i}.md`, { text }])), files: new Map([['a.png', 'e1']]), sync: async () => true }) as unknown as Vault
beforeEach(() => { localStorage.clear(); there = []; folder = { name: 'Copies', ok: true }; broken = ''; Object.assign(globalThis, { topazCopies: place }); vi.useFakeTimers({ now: new Date('2026-12-28T10:00') }); vi.spyOn(console, 'error').mockImplementation(() => {}) })

it('writes once a day, and only if something has changed', async () => {
  expect(await makeCopy(vaultOf('a'), false)).toBe(true)
  expect(await makeCopy(vaultOf('b'), false)).toBe(false)
  vi.advanceTimersByTime(DAY)
  expect(await makeCopy(vaultOf('a'), false)).toBe(false)
  expect(await makeCopy(vaultOf('b'), false)).toBe(true)
  expect(there).toHaveLength(2)
  expect(await makeCopy(vaultOf('b'), true)).toBe(true)
  expect(copyName(new Date('2026-01-02T03:04'))).toBe('Topaz 2026-01-02 03.04.zip')
})
it('keeps the last ones, and touches no file that is not its own', async () => {
  there = ['Topaz from before.zip']
  for (let i = 0; i < KEEP + 3; i++) { await makeCopy(vaultOf(String(i)), false); vi.advanceTimersByTime(DAY) }
  expect(there).toHaveLength(KEEP + 1)
  expect(there[0]).toBe('Topaz from before.zip')
  expect(readState().copies.map(c => c.place).sort()).toEqual(there.slice(1).sort())
})
it('never replaces good copies with an empty one', async () => {
  await makeCopy(vaultOf('a'), false)
  expect(await makeCopy({ notes: new Map(), files: new Map() } as unknown as Vault, true)).toBe(false)
  expect(there).toHaveLength(1)
})
it('keeps the old copies if a new one fails, and removes the half one', async () => {
  await makeCopy(vaultOf('a'), false)
  vi.advanceTimersByTime(DAY)
  broken = 'EIO'
  await expect(makeCopy(vaultOf('b'), false)).rejects.toThrow(/could not be written/)
  expect(there).toHaveLength(2)
  expect(isDue(readState(), Date.now())).toBe(false)
  vi.advanceTimersByTime(2 * 3600_000)
  broken = ''
  await makeCopy(vaultOf('b'), false)
  expect(there).toHaveLength(2)
  expect(readState()).toMatchObject({ problem: null, unfinished: null })
})
it('asks for a folder once a week, and tells about a problem that lasts', async () => {
  folder = null
  expect(await copyNews(vaultOf('a'))).toBeNull()
  const vault = vaultOf('a', 'b', 'c')
  expect(await copyNews(vault)).toMatch(/Choose a folder/)
  expect(await copyNews(vault)).toBeNull()
  vi.advanceTimersByTime(8 * DAY)
  expect(await copyNews(vault)).toMatch(/Choose a folder/)
  vi.advanceTimersByTime(2 * DAY)
  folder = { name: 'Copies', ok: false }
  await expect(makeCopy(vault, false)).rejects.toThrow(/“Copies”/)
  expect(await copyNews(vault)).toMatch(/no new copy.*“Copies”/)
  expect(await copyNews(vault)).toBeNull()
})
it('sees each change', () => {
  const all = [vaultOf('a'), vaultOf('b'), vaultOf('a', ''), vaultOf()].map(contentOf)
  expect(new Set(all).size).toBe(4)
  expect(contentOf(vaultOf('a'))).toBe(all[0])
})

it('reads a ZIP file with packed and plain parts, and other ZIP files in it', async () => {
  const inner = zipSync({ 'x.txt': strToU8('PK') }, { level: 0 })
  const data = zipSync({ 'School/Grüsse 🎉.md': strToU8('Zürich '.repeat(500)), 'image.png': [new Uint8Array([1, 2, 3]), { level: 0 }], 'a/b.docx': [inner, { level: 0 }], 'Empty.md': new Uint8Array() })
  const { files, exact } = await readZip(new File([data], 'a.zip'))
  expect(exact).toBe(true)
  expect(files.map(f => f.path)).toEqual(['School/Grüsse 🎉.md', 'image.png', 'a/b.docx', 'Empty.md'])
  const read = async (i: number) => new Uint8Array(await files[i]!.file.arrayBuffer())
  expect(new TextDecoder().decode(await read(0))).toBe('Zürich '.repeat(500))
  expect(await read(1)).toEqual(new Uint8Array([1, 2, 3]))
  expect(await read(2)).toEqual(new Uint8Array(inner))
  await expect(readZip(new File(['nothing'], 'b.zip'))).rejects.toThrow(/damaged/)
  await expect(readZip(new File([data.slice(500)], 'b.zip'))).rejects.toThrow(/damaged/)
})
