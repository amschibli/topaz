import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { folderProblem } from '../../desktop/folder.ts'
import { readLooks } from '../../desktop/looks.ts'
import { buildApp, COOKIE } from '../src/app.ts'
import { badOnWindows } from '../src/localVault.ts'
import type { Notice } from '../src/reminders.ts'

let dir: string
let folder: string
let shown: Notice[]
let ctx: Awaited<ReturnType<typeof buildApp>>
let cookies: Record<string, string>
const start = () => buildApp({ dataDir: join(dir, 'data'), secureCookie: false, localFolder: () => folder, notify: r => { shown.push(r) } })
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  folder = join(dir, 'Notes')
  shown = []
  ctx = await start()
  const user = await ctx.store.createUser('Topaz', 'made-up password')
  cookies = { [COOKIE]: ctx.store.createSession(user.id) }
})
afterEach(async () => { await ctx.app.close(); rmSync(dir, { recursive: true }) })
const call = async (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) => { const r = await ctx.app.inject({ method, url, payload, cookies }); return { status: r.statusCode, body: r.json() } }
const place = async () => (await call('GET', '/api/session')).body.vault.url as string

it('keeps the notes in the folder that was chosen', async () => {
  mkdirSync(folder)
  writeFileSync(join(folder, 'Old.md'), 'was here before')
  expect((await call('PUT', '/api/vault', { kind: 'local' })).status).toBe(200)
  await call('PUT', '/api/file', { path: 'New.md', content: 'new', baseEtag: null, baseContent: '' })
  expect((await call('GET', '/api/tree')).body.map((e: { path: string }) => e.path).sort()).toEqual(['New.md', 'Old.md'])
  expect(readFileSync(join(folder, 'New.md'), 'utf8')).toBe('new')
  expect(existsSync(join(dir, 'data/files'))).toBe(false)

  // Choosing another one does nothing until it is confirmed. Then it has another name, so the window does not take it for the same one emptied.
  const [first, one] = [folder, await place()]
  folder = join(dir, 'Second')
  expect((await call('GET', '/api/tree')).body).toHaveLength(2)
  await call('PUT', '/api/vault', { kind: 'local' })
  expect(await place()).not.toBe(one)
  expect((await call('GET', '/api/tree')).body).toEqual([])
  expect(readdirSync(first).sort()).toEqual(['New.md', 'Old.md'])

  // The first one again, also after a restart.
  folder = first
  await call('PUT', '/api/vault', { kind: 'local' })
  await ctx.app.close()
  folder = join(dir, 'Not asked')
  ctx = await start()
  expect(await place()).toBe(one)
  expect((await call('GET', '/api/tree')).body).toHaveLength(2)
})

it('shows reminders itself', async () => {
  expect((await call('GET', '/api/reminders')).body).toEqual({ publicKey: '', devices: 1, on: true })
  const at = Date.now() - 1000
  const r = { tag: 'plan', title: 'Made-up', body: '3 cards', url: '#learn' }
  await call('PUT', '/api/reminders', { group: 'plan', list: [{ at, ...r }, { at: at + 3600_000, ...r }] })
  await ctx.reminders.sendDue()
  await ctx.reminders.sendDue()
  expect(shown).toHaveLength(1)
  expect(shown[0]).toMatchObject(r)
  expect((await call('POST', '/api/reminders/test', { ...r, tag: 'test' })).status).toBe(200)
  expect(shown).toHaveLength(2)
})

it('refuses folders with too much in them, or with its own data', () => {
  const check = (path: string) => folderProblem(path, '/home/anna', '/home/anna/.config/Topaz')
  expect(['/', '/home', '/home/anna', '/home/anna/'].map(check)).toEqual(Array(4).fill('too-much'))
  expect(['/home/anna/.config/Topaz', '/home/anna/.config/Topaz/topaz', '/home/anna/.config'].map(check)).toEqual(Array(3).fill('own-data'))
  expect(['/home/anna/Documents/Topaz', '/home/anna/..notes', '/home/anna2', '/media/stick/Notes'].map(check)).toEqual(Array(4).fill(null))
})

it('knows the names that Windows does not keep as they are', () => {
  for (const bad of ['a:b.md', 'what?.md', 'a*', 'NUL', 'nul.md', 'Con .md', 'com1.txt', 'end.', 'end ', '<x>', 'a|b', '"x"']) expect(badOnWindows(bad), bad).toBe(true)
  for (const good of ['Note.md', 'Käse & Co.md', 'console.md', 'com10.md', 'null.md', '.obsidian', 'a.b.c', 'x (conflict 2026-12-25 15.30.12).md']) expect(badOnWindows(good), good).toBe(false)
})

it('shows the question of Claude Code in the colors of the page, but only if one can read it', () => {
  const colors = { bg: '#1e1e2e', raised: '#313244', line: '#45475a', edge: '#7f849c', text: '#cdd6f4', muted: '#bac2de', accent: '#cba6f7', 'on-accent': '#11111b', code: '#29293a', 'new-bg': '#1d3a2a', 'old-bg': '#45231d' }
  expect(readLooks({ dark: true, size: 16, colors })).toEqual({ dark: true, size: 16, colors })
  const usual = readLooks({ dark: true, size: 15 })
  for (const bad of [{ text: '#1e1e2e' }, { bg: '#cdd6f4' }, { 'on-accent': '#cba6f7' }, { code: '#cdd6f4' }, { text: 'red' }, { line: 'url(x)' }, { accent: undefined }]) expect(readLooks({ dark: true, size: 15, colors: { ...colors, ...bad } })).toEqual(usual)
  // The warning is small and has to be readable, too.
  expect(readLooks({ dark: true, size: 15, colors: { ...colors, muted: '#3a3a4a' } }).colors.muted).toBe(colors.text)
  expect(readLooks({ size: 0.1 }).size).toBe(12)
  expect(readLooks(null)).toMatchObject({ dark: false, size: 15, colors: { bg: '#ffffff' } })
})
