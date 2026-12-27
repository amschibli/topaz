import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { MockDav } from '../src/mock-dav.ts'

let mock: MockDav
let dataDir: string
let ctx: Awaited<ReturnType<typeof buildApp>>
let cookies: Record<string, string> = {}
beforeEach(async () => {
  mock = new MockDav()
  await mock.listen()
  mock.put('School/Sheet 1.pdf', '%PDF-1.7 old')
  mock.put('School/Note.md', 'x')
  dataDir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  ctx = await buildApp({ dataDir, secureCookie: true })
  const res = await ctx.app.inject({ method: 'POST', url: '/api/setup', payload: { code: ctx.setupCode, username: 'sam', password: 'long enough pw' } })
  cookies = Object.fromEntries(res.cookies.map(c => [c.name, c.value]))
  await ctx.app.inject({ method: 'PUT', url: '/api/vault', cookies, payload: { kind: 'nextcloud', url: mock.origin, username: mock.username, password: mock.password, folder: '' } })
})
afterEach(async () => { await ctx.app.close(); await mock.close(); rmSync(dataDir, { recursive: true }) })
const save = async (path: string, etag: string, body: string | Buffer) => {
  const r = await ctx.app.inject({ method: 'PUT', url: `/api/attachment?path=${encodeURIComponent(path)}&etag=${encodeURIComponent(etag)}`, cookies, headers: { 'content-type': 'application/octet-stream' }, payload: body })
  return { status: r.statusCode, data: r.json() as { etag: string; size: number; text: { rev: number } | null; error?: string } }
}
const etagOf = async (path: string) => ((await ctx.app.inject({ url: '/api/tree', cookies })).json() as { path: string; etag: string }[]).find(e => e.path === path)!.etag
const PATH = 'School/Sheet 1.pdf'

it('saves marks only over the version that they were made in', async () => {
  const etag = await etagOf(PATH)
  const first = await save(PATH, etag, '%PDF-1.7 old and new')
  expect([first.status, first.data.size, mock.text(PATH)]).toEqual([200, 20, '%PDF-1.7 old and new'])
  expect(first.data.etag).toBe(await etagOf(PATH))
  // Another device still has the old one.
  expect(await save(PATH, etag, '%PDF-1.7 other')).toMatchObject({ status: 409, data: { error: 'This file was changed in the meantime' } })
  expect(mock.text(PATH)).toBe('%PDF-1.7 old and new')
  expect((await save(PATH, first.data.etag, '%PDF-1.7 third')).status).toBe(200)
  // It never makes a new file out of one that is gone.
  expect((await save('School/Gone.pdf', '"x"', '%PDF-1.7')).status).toBe(409)
  expect(mock.text('School/Gone.pdf')).toBeUndefined()
})
it('finds out the new version if the server does not say it', async () => {
  const etag = await etagOf(PATH)
  mock.omitPutEtag = true
  const { status, data } = await save(PATH, etag, '%PDF-1.7 old and new')
  expect([status, data.etag]).toEqual([200, await etagOf(PATH)])
})
it('changes nothing but PDF files', async () => {
  const etag = await etagOf(PATH)
  expect([(await save('School/Note.md', '"x"', '%PDF-1.7')).status, (await save('School/Picture.png', '"x"', '%PDF-1.7')).status, (await save(PATH, etag, 'no such file')).status, (await save(PATH, '', '%PDF-1.7')).status, (await save('../a.pdf', etag, '%PDF-1.7')).status]).toEqual([400, 400, 400, 400, 400])
  expect(mock.text(PATH)).toBe('%PDF-1.7 old')
})
it('keeps the text that was read from the file', async () => {
  const etag = await etagOf(PATH)
  await ctx.app.inject({ method: 'PUT', url: '/api/file-texts', cookies, payload: { path: PATH, etag, size: 12, pages: ['Calvin cycle'] } })
  const { data } = await save(PATH, etag, '%PDF-1.7 old and new')
  const { texts } = (await ctx.app.inject({ url: '/api/file-texts?since=1', cookies })).json() as { texts: object[] }
  expect(texts).toMatchObject([{ rev: data.text!.rev, path: PATH, etag: data.etag, size: 20, pages: ['Calvin cycle'] }])
  expect((await save(PATH, data.etag, '%PDF-1.7 x')).data.text!.rev).toBeGreaterThan(data.text!.rev)
})
it('changes drawings of Topaz, but puts nothing else into an SVG file', async () => {
  const svg = (more: string) => `<svg xmlns="http://www.w3.org/2000/svg" data-topaz-drawing="1" data-paper="blank">${more}</svg>`
  mock.put('School/Drawing.svg', svg('1'))
  const etag = await etagOf('School/Drawing.svg')
  const { status, data } = await save('School/Drawing.svg', etag, svg('2'))
  expect([status, mock.text('School/Drawing.svg'), data.etag]).toEqual([200, svg('2'), await etagOf('School/Drawing.svg')])
  expect((await save('School/Drawing.svg', etag, svg('3'))).status).toBe(409)
  for (const body of ['<svg/>', '%PDF-1.7', '<html>']) expect((await save('School/Drawing.svg', data.etag, body)).status).toBe(400)
  expect(mock.text('School/Drawing.svg')).toBe(svg('2'))
})
