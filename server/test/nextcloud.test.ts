import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { MockDav } from '../src/mock-dav.ts'
import { nextcloudHome } from '../src/nextcloud.ts'

let mock: MockDav
let dataDir: string
let ctx: Awaited<ReturnType<typeof buildApp>>
let cookies: Record<string, string> = {}
beforeEach(async () => {
  mock = new MockDav()
  await mock.listen()
  mock.put('School/Essay & notes.docx', 'x')
  dataDir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  ctx = await buildApp({ dataDir, secureCookie: true })
  const res = await ctx.app.inject({ method: 'POST', url: '/api/setup', payload: { code: ctx.setupCode, username: 'sam', password: 'long enough pw' } })
  cookies = Object.fromEntries(res.cookies.map(c => [c.name, c.value]))
  await ctx.app.inject({ method: 'PUT', url: '/api/vault', cookies, payload: { kind: 'nextcloud', url: mock.origin, username: mock.username, password: mock.password, folder: '' } })
})
afterEach(async () => { await ctx.app.close(); await mock.close(); rmSync(dataDir, { recursive: true }) })
const open = (path: string, withCookies = true) => ctx.app.inject({ url: '/api/nextcloud?path=' + encodeURIComponent(path), ...(withCookies && { cookies }) })

it('knows where people open Nextcloud', () => {
  const vault = 'https://cloud.example.org/nc/remote.php/dav/files/ana/Notes/'
  expect(nextcloudHome(vault, '')).toBe('https://cloud.example.org/nc')
  expect(nextcloudHome(vault, undefined)).toBe('https://cloud.example.org/nc')
  expect(nextcloudHome('http://nextcloud:80/remote.php/dav/files/ana/', ' https://cloud.example.org/ ')).toBe('https://cloud.example.org')
  expect(nextcloudHome(vault, 'https://cloud.example.org/index.php/apps/files')).toBe('https://cloud.example.org')
  // Only web addresses.
  for (const bad of ['javascript:alert(1)', 'nonsense', 5, 'https://me:pw@cloud.example.org']) expect(nextcloudHome(vault, bad)).toBe('https://cloud.example.org/nc')
  expect(nextcloudHome('https://dav.example.org/notes/', 'https://cloud.example.org')).toBeNull()
})

it('sends the browser to the file', async () => {
  const res = await open('School/Essay & notes.docx')
  expect(res.statusCode).toBe(302)
  expect(res.headers.location).toMatch(new RegExp(`^${mock.origin}/index\\.php/f/\\d+$`))
  expect(await (await fetch(res.headers.location!)).text()).toContain('Essay &amp; notes.docx')
  await ctx.app.inject({ method: 'PATCH', url: '/api/preferences', cookies, payload: { nextcloudUrl: 'https://cloud.example.org' } })
  expect((await open('School/Essay & notes.docx')).headers.location).toMatch(/^https:\/\/cloud\.example\.org\/index\.php\/f\/\d+$/)
})
it('says what is wrong in the new tab', async () => {
  const gone = await open('School/Gone.docx')
  expect([gone.statusCode, gone.headers['content-type']]).toEqual([404, 'text/plain; charset=utf-8'])
  expect((await open('../secret.docx')).statusCode).toBe(502)
  expect((await open('School/Essay & notes.docx', false)).statusCode).toBe(401)
})
