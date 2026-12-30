import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildApp } from '../src/app.ts'
import { MockDav } from '../src/mock-dav.ts'
import { publicText } from '../src/shares.ts'

const SECRET = 'Zk4-made-up-9Qx'
const NOTE = `---\ntags: [private]\nsr-due: 2026-12-30\n---\n# Network\r\n\n![[plan.png|300]] and ![pdf](../Files/My%20guide.pdf)\n%% ask the boss for more money %%\nQ::A\n<!--SR:!2026-12-30,3,250-->\n\`%% stays %%\`\npassword: ${SECRET}\n\n[[Diary]] ![[Diary]] [[hidden.png]]\n`
let mock: MockDav
let dataDir: string
let ctx: Awaited<ReturnType<typeof buildApp>>
let cookies: Record<string, string>

async function call(method: 'GET' | 'POST' | 'DELETE' | 'PUT', url: string, payload?: object, headers: Record<string, string> = {}, as = cookies) {
  const res = await ctx.app.inject({ method, url, payload, cookies: as, headers })
  if (as === cookies) for (const c of res.cookies) cookies[c.name] = c.value
  return { status: res.statusCode, body: res.headers['content-type']?.includes('json') ? res.json() : res.rawPayload, res }
}
/** Someone with nothing but the link. */
const visit = (secret: string, target?: string) => call('GET', '/api/shared' + (target === undefined ? '' : '/file?target=' + encodeURIComponent(target)), undefined, { authorization: 'Bearer ' + secret }, {})
const share = async (path: string, days = 7) => (await call('POST', '/api/shares', { path, days })).body as { id: number; secret: string }
const list = async () => (await call('GET', '/api/shares')).body as { id: number; path: string; opened: number; secret: string; expires: number }[]

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 25, 12) })
  mock = new MockDav()
  await mock.listen()
  mock.put('Work/Network.md', NOTE)
  mock.put('Diary.md', 'very private')
  mock.put('Files/plan.png', 'the plan')
  mock.put('Files/My guide.pdf', 'the guide')
  mock.put('Files/hidden.png', 'only linked')
  dataDir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  ctx = await buildApp({ dataDir, secureCookie: true })
  cookies = {}
  await call('POST', '/api/setup', { code: ctx.setupCode, username: 'sam', password: 'long enough pw' })
  await call('PUT', '/api/vault', { kind: 'nextcloud', url: mock.origin, username: mock.username, password: mock.password, folder: '' })
})
afterEach(async () => { vi.useRealTimers(); await ctx.app.close(); await mock.close(); rmSync(dataDir, { recursive: true }) })

it('leaves out what is not meant for others', () => {
  const text = publicText(NOTE)
  for (const secret of [SECRET, 'private', 'sr-due', 'boss', 'SR:']) expect(text).not.toContain(secret)
  expect(text).toContain('`%% stays %%`')
  expect(text).toMatch(/^# Network/)
  expect(publicText('---\n---\nx')).toBe('x')
  expect(publicText('a\n\n---\nb: c\n---\n')).toBe('a\n\n---\nb: c\n---\n')
})

it('leaves out the whole comment, also if a secret is at its end', () => {
  for (const hidden of [`<!-- my remark, password: ${SECRET}-->`, `%%my remark, token: ${SECRET}%%`, `<!--\nmy remark\npassword: ${SECRET}-->`]) expect(publicText(`a ${hidden} b`)).toBe('a  b')
  expect(publicText(`a ${SECRET.slice(0, 3)}\n<!-- my remark, never closed\nmore of it`)).toBe('a Zk4\n')
})

describe('a shared note', () => {
  it('shows the note as it is now, and its pictures, without a login', async () => {
    const { secret } = await share('Work/Network.md')
    const { status, body, res } = await visit(secret)
    expect(status).toBe(200)
    expect(body.title).toBe('Network')
    expect(body.text).toBe(publicText(NOTE))
    expect(body.files).toEqual([{ target: 'plan.png', size: 8 }, { target: '../Files/My guide.pdf', size: 9 }])
    expect(res.headers['cache-control']).toBe('no-store')
    const picture = await visit(secret, 'plan.png')
    expect([picture.body.toString(), picture.res.headers['content-type']]).toEqual(['the plan', 'image/png'])
    expect((await visit(secret, '../Files/My guide.pdf')).body.toString()).toBe('the guide')
    mock.put('Work/Network.md', 'changed')
    expect((await visit(secret)).body).toMatchObject({ text: 'changed', files: [] })
    expect((await list())[0]).toMatchObject({ path: 'Work/Network.md', opened: 2, secret })
  })
  it('does not say where a photo or video was taken', async () => {
    const box = (type: string, body: string) => { const b = Buffer.from('....' + type + body, 'latin1'); b.writeUInt32BE(b.length); return b.toString('latin1') }
    const binary = (s: string) => Buffer.from(s, 'latin1')
    mock.put('Files/plan.png', binary('\xff\xd8\xff\xe1\0\x0fExif\0\0GPS 47N\xff\xd9'))
    mock.put('Files/trip.mp4', binary(box('ftyp', 'mp42') + box('mdat', 'the film') + box('moov', box('udta', 'GPS 47N'))))
    mock.put('Work/Network.md', '![[plan.png]] ![[trip.mp4]]')
    const { secret } = await share('Work/Network.md')
    expect((await visit(secret, 'plan.png')).body).toEqual(binary('\xff\xd8\xff\xd9'))
    const film = (await visit(secret, 'trip.mp4')).body as Buffer
    expect([film.includes('the film'), film.includes('GPS')]).toEqual([true, false])
    // Better no picture than one that tells too much.
    mock.put('Files/plan.png', binary('\xff\xd8 broken GPS 47N'))
    expect((await visit(secret, 'plan.png')).status).toBe(422)
  })
  it('shows nothing else', async () => {
    const { secret } = await share('Work/Network.md')
    for (const target of ['Diary', 'Diary.md', 'hidden.png', 'Files/hidden.png', 'Files/plan.png', '../Diary.md', '../../secret', '']) expect((await visit(secret, target)).status, target).toBe(404)
    // The link is no login.
    for (const url of ['/api/tree', '/api/shares', '/api/attachment?path=Files/plan.png', '/api/v1/notes']) {
      expect((await call('GET', url, undefined, { authorization: 'Bearer ' + secret }, {})).status, url).toBe(401)
    }
    for (const wrong of ['', 'x'.repeat(43), secret.slice(1), secret + 'x']) expect((await visit(wrong)).status).toBe(404)
  })
  it('ends on its day, or at once when it is taken back', async () => {
    const { secret } = await share('Work/Network.md', 1)
    const second = await share('Work/Network.md', 30)
    vi.setSystemTime(Date.now() + 86_400_000 - 1000)
    expect((await visit(secret)).status).toBe(200)
    vi.setSystemTime(Date.now() + 1000)
    expect((await visit(secret)).status).toBe(404)
    expect((await visit(secret, 'plan.png')).status).toBe(404)
    expect((await list()).map(s => s.id)).toEqual([second.id])
    expect((await visit(second.secret)).status).toBe(200)
    await call('DELETE', '/api/shares?id=' + second.id)
    expect((await visit(second.secret)).status).toBe(404)
    expect((await visit(second.secret, 'plan.png')).status).toBe(404)
  })
  it('goes along when the note or its folder is renamed, and ends when it is deleted', async () => {
    const { secret } = await share('Work/Network.md')
    await call('POST', '/api/move', { from: 'Work/Network.md', to: 'Work/Net.md' })
    await call('POST', '/api/move-folder', { from: 'Work', to: 'Job' })
    expect((await visit(secret)).body.title).toBe('Net')
    expect((await list())[0]!.path).toBe('Job/Net.md')
    mock.files.delete('Job/Net.md')
    expect((await visit(secret)).status).toBe(404)
  })
  it('does not lead to another note that gets the same name later', async () => {
    const first = await share('Work/Network.md')
    const { body } = await call('POST', '/api/read', { paths: ['Work/Network.md'] })
    expect((await call('DELETE', `/api/file?path=Work/Network.md&etag=${encodeURIComponent(body[0].etag)}`)).status).toBe(200)
    expect(await list()).toEqual([])
    mock.put('Work/Network.md', 'new and private')
    expect((await visit(first.secret)).status).toBe(404)
    // Deleted outside of Topaz, and then something else is moved there.
    const second = await share('Work/Network.md')
    mock.files.delete('Work/Network.md')
    await call('POST', '/api/move', { from: 'Diary.md', to: 'Work/Network.md' })
    expect((await visit(second.secret)).status).toBe(404)
    const third = await share('Work/Network.md')
    for (const f of [...mock.files.keys()]) if (f.startsWith('Work/')) mock.files.delete(f)
    mock.folders.delete('Work')
    mock.put('Private/Network.md', 'private too')
    expect((await call('POST', '/api/move-folder', { from: 'Private', to: 'Work' })).status).toBe(200)
    expect((await visit(third.secret)).status).toBe(404)
  })
  it('belongs to one vault', async () => {
    const { secret } = await share('Work/Network.md')
    mock.put('Other/Work/Network.md', 'of the other vault')
    await call('PUT', '/api/vault', { kind: 'nextcloud', url: mock.origin, username: mock.username, password: mock.password, folder: 'Other' })
    expect((await visit(secret)).status).toBe(404)
    expect(await list()).toEqual([])
  })
  it('can only be made by someone who is logged in, for a note that exists', async () => {
    expect((await call('POST', '/api/shares', { path: 'Work/Network.md', days: 7 }, {}, {})).status).toBe(401)
    expect((await call('DELETE', '/api/shares?id=1', undefined, {}, {})).status).toBe(401)
    for (const [path, days, status] of [['Nothing.md', 7, 404], ['Files/plan.png', 7, 400], ['../x.md', 7, 400], ['Diary.md', 0, 400], ['Diary.md', 1000, 400], ['Diary.md', 'x', 400]] as const) {
      expect((await call('POST', '/api/shares', { path, days })).status, path + days).toBe(status)
    }
    expect(await list()).toEqual([])
  })
  describe('a shared folder', () => {
    const note = (secret: string, path: string, target?: string) => call('GET', `/api/shared${target === undefined ? '' : '/file'}?note=${encodeURIComponent(path)}${target === undefined ? '' : '&target=' + encodeURIComponent(target)}`, undefined, { authorization: 'Bearer ' + secret }, {})
    beforeEach(() => {
      mock.put('Work/Deep/Router.md', '---\nx: 1\n---\nhello %%hidden%%')
      mock.put('Work/plan.txt', 'no note')
      mock.put('Workshop/Other.md', 'not in the folder')
    })
    it('lists its notes and shows each, as it is now', async () => {
      const { secret } = await share('Work')
      expect((await visit(secret)).body).toMatchObject({ title: 'Work', notes: ['Deep/Router.md', 'Network.md'], text: '', files: [] })
      expect((await note(secret, 'Deep/Router.md')).body).toMatchObject({ title: 'Router', text: 'hello ' })
      expect((await note(secret, 'Network.md')).body.text).toBe(publicText(NOTE))
      expect((await note(secret, 'Network.md', 'plan.png')).body.toString()).toBe('the plan')
      mock.put('Work/New.md', 'later')
      expect((await visit(secret)).body.notes).toContain('New.md')
      // Notes within it are no further visits.
      expect((await list())[0]).toMatchObject({ path: 'Work', opened: 2 })
    })
    it('shows nothing else', async () => {
      const { secret } = await share('Work')
      for (const path of ['../Diary.md', 'Diary.md', 'Work/Network.md', 'Deep/../../Diary.md', 'plan.txt', 'Deep', '/Network.md', 'shop/Other.md']) expect((await note(secret, path)).status, path).toBe(404)
      for (const [path, target] of [['Network.md', 'hidden.png'], ['Network.md', 'Diary'], ['Deep/Router.md', 'plan.png'], ['../Diary.md', 'plan.png'], ['', 'plan.png']]) expect((await note(secret, path!, target)).status, path + target!).toBe(404)
      expect((await visit(secret, 'plan.png')).status).toBe(404)
      const single = await share('Work/Network.md')
      expect((await note(single.secret, 'Deep/Router.md')).status).toBe(404)
      expect((await note(single.secret, 'Deep/Router.md', 'plan.png')).status).toBe(404)
    })
    it('goes along when it is renamed, and forgets a note that was moved out at once', async () => {
      const { secret } = await share('Work')
      expect((await note(secret, 'Network.md', 'plan.png')).status).toBe(200)
      await call('POST', '/api/move-folder', { from: 'Work', to: 'School/Job' })
      expect((await list())[0]!.path).toBe('School/Job')
      expect((await visit(secret)).body).toMatchObject({ title: 'Job', notes: ['Deep/Router.md', 'Network.md'] })
      await call('POST', '/api/move', { from: 'School/Job/Network.md', to: 'Network.md' })
      expect((await note(secret, 'Network.md')).status).toBe(404)
    })
    it('needs notes in it', async () => {
      for (const path of ['Files', 'Nowhere', 'Files/plan.png', '', '..', 'Work/']) expect((await call('POST', '/api/shares', { path, days: 7 })).status, path).toBe(400)
    })
  })
  it('says honestly when Nextcloud cannot be reached, instead of that the link ended', async () => {
    const { secret } = await share('Work/Network.md')
    mock.before = () => 503
    expect((await visit(secret)).status).toBe(502)
  })
})

describe('a shared deck', () => {
  const deck = (more = {}) => ({
    deck: 'bio', name: 'Biology', days: 7, cards: [{ front: `Q? password: ${SECRET}`, back: 'A %%remark%% ![[plan.png]]', cloze: false, files: { 'plan.png': 'plan.png' } }],
    anki: [{ deck: 'bio', id: 'x', kind: 'basic', front: 'Q?', back: 'A <img src="plan.png">', schedules: [{ due: '2026-12-30', interval: 3, ease: 250 }] }], media: [{ name: 'plan.png', path: 'Files/plan.png' }], ...more,
  })
  const make = async (more = {}) => call('POST', '/api/shared-decks', deck(more))
  const visitor = (path: string, secret: string) => call('GET', path, undefined, { authorization: 'Bearer ' + secret }, {})
  it('shows the cards and their pictures, and nothing else', async () => {
    const { secret } = (await make()).body
    const { body, res } = await visitor('/api/shared', secret)
    expect(body).toMatchObject({ title: 'Biology', cards: [{ back: 'A  ![[plan.png]]' }] })
    for (const hidden of [SECRET, 'remark', '2026-12-30', 'Files/']) expect(res.payload).not.toContain(hidden)
    expect(String((await visitor('/api/shared/file?target=plan.png', secret)).body)).toBe('the plan')
    for (const t of ['hidden.png', 'Files/plan.png', '../Diary.md', '']) expect((await visitor('/api/shared/file?target=' + encodeURIComponent(t), secret)).status).toBe(404)
    const file = await visitor('/api/shared/deck', secret)
    expect(file.body.subarray(0, 2).toString()).toBe('PK')
    expect(file.body.includes('2026-12-30')).toBe(false)
    expect((await visitor('/api/shared/deck', 'x'.repeat(43))).status).toBe(404)
    expect((await call('GET', '/api/shared-decks')).body).toMatchObject([{ name: 'Biology', cards: 1, opened: 1 }])
  })
  it('keeps its link when the cards are updated, and ends when it is taken back or over', async () => {
    const { id, secret } = (await make()).body
    expect((await make({ id, name: 'Bio 2' })).body).toEqual({ id, secret })
    expect((await visitor('/api/shared', secret)).body.title).toBe('Bio 2')
    expect((await make({ id: 99 })).status).toBe(404)
    vi.setSystemTime(Date.now() + 8 * 86_400_000)
    expect((await visitor('/api/shared', secret)).status).toBe(404)
    vi.setSystemTime(Date.now() - 8 * 86_400_000)
    const other = (await make()).body
    await call('DELETE', '/api/shared-decks?id=' + other.id)
    expect((await visitor('/api/shared', other.secret)).status).toBe(404)
  })
  it('refuses what is not a deck', async () => {
    for (const bad of [{ cards: [] }, { cards: [{ front: 1 }] }, { anki: [] }, { name: ' ' }, { days: 0 }, { media: [{ name: 'x', path: '../secret.key' }] }, { media: [{ name: 'x', path: 'Diary.md' }] }]) expect((await make(bad)).status).toBe(400)
    expect((await visitor('/api/shared-decks', 'x'.repeat(43))).status).toBe(401)
  })
})
