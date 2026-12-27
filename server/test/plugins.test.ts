import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { LARGEST, readPlugin, wantsMore } from '../../shared/plugins.ts'
import { buildApp, COOKIE } from '../src/app.ts'

let dir: string
let ctx: Awaited<ReturnType<typeof buildApp>>
let cookies: Record<string, string>
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  ctx = await buildApp({ dataDir: dir, secureCookie: true })
  cookies = { [COOKIE]: ctx.store.createSession((await ctx.store.createUser('sam', 'long enough pw')).id) }
})
afterEach(async () => { await ctx.app.close(); rmSync(dir, { recursive: true }) })
const call = async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object, as = cookies) => { const r = await ctx.app.inject({ method, url, payload, cookies: as }); return { status: r.statusCode, body: r.json() } }
const plugin = (about: object, code = '') => `/* topaz-plugin\n${JSON.stringify({ id: 'a', name: 'A', version: '1', ...about })}\n*/\n${code}`

it('reads the description at the top, and refuses what is not clear', () => {
  expect(readPlugin(plugin({ hosts: ['api.example.com'], permissions: ['note:read', 'note:read'] }))).toEqual({ id: 'a', name: 'A', version: '1', author: '', description: '', permissions: ['note:read'], hosts: ['api.example.com'], themes: [] })
  for (const file of ['note-statistics', 'sort-list', 'catppuccin']) expect(readPlugin(readFileSync(new URL(`../../examples/plugins/${file}.js`, import.meta.url), 'utf8')).id).toBe(file)
  for (const bad of ['alert(1)', '/* topaz-plugin {oops} */', plugin({ id: '../x' }), plugin({ id: 'A' }), plugin({ name: '' }), plugin({ name: 'a\u202eb' }), plugin({ name: 5 }), plugin({ permissions: ['calendar'] }), plugin({ permissions: 'note:read' }), plugin({}, 'x'.repeat(LARGEST))]) expect(() => readPlugin(bad), bad.slice(0, 80)).toThrow()
  // These would end up in the rules for the browser, or open the own network.
  for (const host of ['*', '*.example.com', 'https://example.com', 'example.com:8443', 'example.com/a', "example.com 'unsafe-eval'", 'example.com; script-src *', 'localhost', '192.168.1.1', '127.0.0.1', '[::1]', 'nas.local', 'router.lan', 'example.com.', 'Example.com']) expect(() => readPlugin(plugin({ hosts: [host] })), host).toThrow()
})
it('takes only themes with plain colors that one can read', () => {
  const dark = { bg: '#1e1e2e', side: '#181825', raised: '#313244', line: '#45475a', edge: '#7f849c', text: '#cdd6f4', muted: '#a6adc8', accent: '#cba6f7', 'on-accent': '#11111b' }
  const read = (...themes: unknown[]) => readPlugin(plugin({ themes })).themes
  const night = { id: 'night', name: 'Night', dark }
  expect(read(night)).toEqual([night])
  for (const colors of [{ ...dark, bg: 'red' }, { ...dark, bg: 'url(https://example.com)' }, { ...dark, bg: '#1e1e2e;x' }, { ...dark, text: undefined }, { ...dark, other: '#ffffff' }, { ...dark, text: '#1e1e2f' }, { ...dark, danger: '#181825' }, { ...dark, 'on-accent': '#cba6f7' }, []]) expect(() => read({ ...night, dark: colors }), JSON.stringify(colors)).toThrow(/“Night”/)
  for (const theme of [{ id: 'night', name: 'Night' }, { ...night, id: 'a:b' }, { ...night, name: '' }, null, 5]) expect(() => read(theme), JSON.stringify(theme)).toThrow(/themes/)
  expect(() => read(night, night)).toThrow(/themes/)
})
it('notices if a new version wants more', () => {
  const v = (permissions: string[], hosts: string[] = []) => readPlugin(plugin({ permissions, hosts }))
  expect(wantsMore(v(['note:read']), v(['note:read', 'note:write']))).toBe(false)
  expect(wantsMore(v(['notes:read']), v(['note:read']))).toBe(true)
  expect(wantsMore(v([], ['example.com']), v([]))).toBe(true)
})
it('keeps plugins and what they store, for each user', async () => {
  const code = plugin({}, 'one')
  expect((await call('PUT', '/api/plugins', { code })).status).toBe(200)
  expect((await call('PUT', '/api/plugins', { code: 'no plugin' })).status).toBe(400)
  await call('PUT', '/api/plugins/data', { id: 'a', data: '{"goal":3}' })
  await call('POST', '/api/plugins/switch', { id: 'a', on: false })
  expect((await call('GET', '/api/plugins')).body).toEqual([{ code, on: false }])
  // A new version is on, and still knows what the old one has stored.
  await call('PUT', '/api/plugins', { code: plugin({ version: '2' }) })
  expect((await call('GET', '/api/plugins')).body).toEqual([{ code: plugin({ version: '2' }), on: true }])
  expect((await call('GET', '/api/plugins/data?id=a')).body).toEqual({ data: '{"goal":3}' })
  expect((await call('PUT', '/api/plugins/data', { id: 'a', data: 'x'.repeat(256 * 1024 + 1) })).status).toBe(400)
  expect((await call('PUT', '/api/plugins/data', { id: 'other', data: '{}' })).status).toBe(400)

  const other = { [COOKIE]: ctx.store.createSession((await ctx.store.createUser('ana', 'long enough pw')).id) }
  expect((await call('GET', '/api/plugins', undefined, other)).body).toEqual([])
  expect((await call('GET', '/api/plugins/data?id=a', undefined, other)).body).toEqual({ data: '{}' })
  expect((await call('GET', '/api/plugins/frame?id=a', undefined, other)).status).toBe(400)
  await call('DELETE', '/api/plugins?id=a', undefined, other)
  expect((await call('GET', '/api/plugins')).body).toHaveLength(1)
  await call('DELETE', '/api/plugins?id=a')
  await call('PUT', '/api/plugins', { code })
  expect((await call('GET', '/api/plugins/data?id=a')).body).toEqual({ data: '{}' })
})
it('gives the frame no rights, and only the servers that were allowed', async () => {
  await call('PUT', '/api/plugins', { code: plugin({}, '</script><script>alert(1)') })
  await call('PUT', '/api/plugins', { code: plugin({ id: 'b', hosts: ['api.example.com'] }) })
  const frame = async (id: string) => { const r = await ctx.app.inject({ url: '/api/plugins/frame?id=' + id, cookies }); return { html: r.payload, rules: String(r.headers['content-security-policy']) } }
  const a = await frame('a')
  expect(a.rules).toMatch(/^default-src 'none'; script-src 'sha256-[\w+/=]+'; worker-src blob:; connect-src 'none'; .*frame-ancestors 'self'; sandbox allow-scripts$/)
  expect(a.html).not.toContain('alert(1)')
  const script = /<script>([\s\S]*)<\/script>$/.exec(a.html)![1]!
  expect(a.rules).toContain(createHash('sha256').update(script).digest('base64'))
  expect((await frame('b')).rules).toContain('; connect-src https://api.example.com; ')
})
