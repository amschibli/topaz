import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildApp } from '../src/app.ts'
import { MockDav } from '../src/mock-dav.ts'
import { changeTodo, newTodo, readTodo } from '../src/vtodo.ts'

const NOW = new Date('2026-12-26T10:00:00Z')
const ics = (...lines: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VTODO', 'UID:u1', ...lines, 'END:VTODO', 'END:VCALENDAR'].join('\r\n') + '\r\n'

describe('the text of a task', () => {
  it('reads what other programs write', () => {
    expect(readTodo(ics('SUMMARY:Buy bread\\, milk\\; a\\\\b', 'DUE;VALUE=DATE:20261227', 'PRIORITY:1'))).toEqual({ uid: 'u1', title: 'Buy bread, milk; a\\b', due: '2026-12-27', priority: 0, done: false, repeats: false })
    // A folded line, and a time that is already the next day here.
    expect(readTodo(ics('SUMMARY;LANGUAGE=de:Lang', ' er Titel', 'DUE:20261226T233000Z', 'STATUS:COMPLETED'), 'Europe/Zurich')).toMatchObject({ title: 'Langer Titel', due: '2026-12-27', done: true, priority: 3 })
    expect(readTodo(ics('SUMMARY:x', 'DUE;TZID="Europe/Zurich":20261226T233000', 'RRULE:FREQ=DAILY'))).toMatchObject({ due: '2026-12-26', repeats: true })
    expect([1, 2, 4, 5, 6, 8, 9, 0].map(n => readTodo(ics(`PRIORITY:${n}`))!.priority)).toEqual([0, 1, 1, 2, 4, 4, 5, 3])
    // The title of a reminder is not that of the task.
    expect(readTodo(ics('BEGIN:VALARM', 'SUMMARY:Alarm', 'DUE:20200101', 'END:VALARM', 'SUMMARY:Task'))).toMatchObject({ title: 'Task', due: null })
    expect(readTodo('BEGIN:VCALENDAR\nBEGIN:VEVENT\nEND:VEVENT\nEND:VCALENDAR')).toBeNull()
  })
  it('changes only what was changed', () => {
    const old = ics('SUMMARY:Old', 'DESCRIPTION:Long text\\nwith lines', 'DTSTART;TZID=Europe/Zurich:20261224T090000', 'DUE;TZID=Europe/Zurich:20261226T140000', 'X-APPLE-SORT-ORDER:5', 'CATEGORIES:home', 'RELATED-TO:parent', 'SEQUENCE:4', 'BEGIN:VALARM', 'TRIGGER:-PT15M', 'ACTION:DISPLAY', 'END:VALARM')
    const next = changeTodo(old, { title: 'New, better', due: '2026-12-23', priority: 1, done: true }, 'Europe/Zurich', NOW)!
    for (const line of ['SUMMARY:New\\, better', 'DESCRIPTION:Long text\\nwith lines', 'DUE;TZID=Europe/Zurich:20261223T140000', 'DTSTART;TZID=Europe/Zurich:20261223T090000', 'PRIORITY:3', 'X-APPLE-SORT-ORDER:5', 'RELATED-TO:parent', 'STATUS:COMPLETED', 'COMPLETED:20261226T100000Z', 'PERCENT-COMPLETE:100', 'SEQUENCE:5', 'TRIGGER:-PT15M']) expect(next.split('\r\n')).toContain(line)
    // New lines stand before the reminder, not in it.
    expect(next.indexOf('STATUS:')).toBeLessThan(next.indexOf('BEGIN:VALARM'))
    const open = changeTodo(next, { done: false, due: null, priority: 3 }, 'Europe/Zurich', NOW)!
    expect(readTodo(open)).toMatchObject({ done: false, due: null, priority: 3 })
    expect(open).not.toMatch(/COMPLETED|PRIORITY|DUE/)
  })
  it('makes new ones, with lines that are not too long', () => {
    const t = newTodo('n1', { title: 'Zürich '.repeat(30), due: '2026-12-31', priority: 3, note: 'Projects/Trip' }, NOW)
    expect(readTodo(t)).toMatchObject({ uid: 'n1', title: 'Zürich '.repeat(30).trim(), due: '2026-12-31', done: false })
    expect(t).toContain('DUE;VALUE=DATE:20261231')
    expect(Math.max(...t.split('\r\n').map(l => Buffer.byteLength(l)))).toBeLessThanOrEqual(75)
  })
})

describe('the task list', () => {
  let dav: MockDav
  let dataDir: string
  let ctx: Awaited<ReturnType<typeof buildApp>>
  let cookies: Record<string, string>
  beforeEach(async () => {
    dav = new MockDav()
    await dav.listen()
    dataDir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
    ctx = await buildApp({ dataDir, secureCookie: false })
    cookies = {}
    await call('POST', '/api/setup', { code: ctx.setupCode, username: 'sam', password: 'long enough pw' })
    expect((await call('PUT', '/api/vault', { kind: 'nextcloud', url: dav.origin, username: dav.username, password: dav.password, folder: '' })).status).toBe(200)
    dav.calendars.add('personal', 'Personal', '#0082c9')
    dav.calendars.add('shared', 'Shared', '#0082c9', false, true)
    dav.calendars.put('personal', 'e.ics', 'BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:e\nSUMMARY:Dentist\nEND:VEVENT\nEND:VCALENDAR')
  })
  afterEach(async () => { await ctx.app.close(); await dav.close(); rmSync(dataDir, { recursive: true }) })
  async function call(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) {
    const res = await ctx.app.inject({ method, url, payload, cookies })
    for (const c of res.cookies) cookies[c.name] = c.value
    return { status: res.statusCode, body: res.json() }
  }
  const link = (uid: string, more: object = {}) => ({ uid, id: uid + '.ics', path: 'a.md', line: 0, text: uid, title: uid, due: '2026-12-31', priority: 3, done: false, ...more })
  const files = () => [...dav.calendars.all.get('topaz')!.events.keys()]

  it('makes a list, and leaves out those that cannot be changed', async () => {
    expect((await call('GET', '/api/todos')).body).toEqual({ on: false })
    const { body } = await call('GET', '/api/todos/lists')
    expect(body.on).toBeNull()
    expect(body.lists.map((l: { id: string }) => l.id)).toEqual(['personal', 'tasks'])
    expect((await call('POST', '/api/todos/on', {})).body).toEqual({ list: 'topaz', name: 'Topaz' })
    expect(dav.calendars.all.get('topaz')).toMatchObject({ name: 'Topaz', tasks: true })
    expect((await call('GET', '/api/todos?tz=Europe/Zurich')).body).toEqual({ on: true, version: 1, links: [], todos: [], gone: [] })
    // The new list is no calendar for events.
    expect((await call('GET', '/api/calendar?from=2026-12-01&to=2026-12-31')).body.calendars.map((c: { id: string }) => c.id)).not.toContain('topaz')
    expect((await call('POST', '/api/todos/on', { list: 'shared' })).status).toBe(400)
    await call('DELETE', '/api/todos')
    expect((await call('GET', '/api/todos')).body).toEqual({ on: false })
    // On again: the same list.
    expect((await call('POST', '/api/todos/on', {})).status).toBe(200)
    // Somebody deletes it. That must not look as if all tasks were deleted.
    dav.calendars.all.delete('topaz')
    expect((await call('GET', '/api/todos')).body.error).toBe('This task list no longer exists')
  })
  it('writes, asks little, and finds out what was done or deleted there', async () => {
    await call('POST', '/api/todos/on', {})
    const create = (uid: string) => ({ kind: 'create', uid, id: uid + '.ics', title: uid, due: '2026-12-31', priority: 1, note: 'a' })
    expect((await call('POST', '/api/todos', { version: 1, links: [link('one'), link('two'), link('three')], writes: ['one', 'two', 'three'].map(create) })).body).toEqual({ version: 2, failed: [] })
    expect(files()).toEqual(['one.ics', 'two.ics', 'three.ics'])
    expect((await call('GET', '/api/todos')).body.todos.map((t: { uid: string; priority: number }) => [t.uid, t.priority])).toEqual([['one', 1], ['two', 1], ['three', 1]])
    // Nothing changed: one small question is enough.
    dav.calendars.asked = []
    await call('GET', '/api/todos')
    expect(dav.calendars.asked).toEqual(['PROPFIND topaz'])
    const read = (id: string) => dav.calendars.all.get('topaz')!.events.get(id)!.ics
    dav.calendars.put('topaz', 'one.ics', changeTodo(read('one.ics'), { done: true }, 'UTC')!)
    dav.calendars.all.get('topaz')!.events.delete('two.ics')
    const { body } = await call('GET', '/api/todos')
    expect([body.todos.map((t: { uid: string; done: boolean }) => [t.uid, t.done]).sort(), body.gone]).toEqual([[['one', true], ['three', false]], ['two']])
  })
  it('never writes over a newer version, and lets only one device change something', async () => {
    await call('POST', '/api/todos/on', {})
    await call('POST', '/api/todos', { version: 1, links: [link('one')], writes: [{ kind: 'create', uid: 'one', id: 'one.ics', title: 'one', due: null, priority: 3 }] })
    const [todo] = (await call('GET', '/api/todos')).body.todos
    dav.calendars.put('topaz', 'one.ics', changeTodo(dav.calendars.all.get('topaz')!.events.get('one.ics')!.ics, { title: 'From the phone' }, 'UTC')!)
    const change = { kind: 'change', uid: 'one', id: 'one.ics', etag: todo.etag, title: 'From the note' }
    expect((await call('POST', '/api/todos', { version: 1, links: [], writes: [] })).status).toBe(409)
    expect((await call('POST', '/api/todos', { version: 2, links: [link('one', { title: 'From the note' })], writes: [change] })).body).toEqual({ version: 3, failed: ['one'] })
    // What was agreed before still counts, so the next look sees both sides.
    const now = (await call('GET', '/api/todos')).body
    expect([now.links[0].title, now.todos[0].title]).toEqual(['one', 'From the phone'])
    // Neither is it removed with an old version.
    expect((await call('POST', '/api/todos', { version: 3, links: [], writes: [{ kind: 'remove', uid: 'one', id: 'one.ics', etag: todo.etag }] })).body.failed).toEqual(['one'])
    expect([files(), (await call('GET', '/api/todos')).body.links.length]).toEqual([['one.ics'], 1])
  })
  it('rests while another vault is connected', async () => {
    const connect = (folder: string) => call('PUT', '/api/vault', { kind: 'nextcloud', url: dav.origin, username: dav.username, password: dav.password, folder })
    dav.folders.add('Other')
    await call('POST', '/api/todos/on', {})
    await call('POST', '/api/todos', { version: 1, links: [link('one')], writes: [{ kind: 'create', uid: 'one', id: 'one.ics', title: 'one', due: null, priority: 3 }] })
    // As it was saved before the vault was written down.
    const { id, vault: _, ...old } = ctx.store.connections<{ vault?: string }>(1, 'todos')[0]!
    ctx.store.saveConnection(1, 'todos', old, id)
    await ctx.app.close()
    ctx = await buildApp({ dataDir, secureCookie: false })
    expect((await call('GET', '/api/todos')).body.links).toHaveLength(1)
    expect((await connect('Other')).status).toBe(200)
    expect((await call('GET', '/api/todos')).body).toEqual({ on: false })
    expect((await call('GET', '/api/todos/lists')).body).toMatchObject({ on: null, elsewhere: true })
    expect((await call('POST', '/api/todos', { version: 2, links: [], writes: [{ kind: 'remove', uid: 'one', id: 'one.ics', etag: '"x"' }] })).status).toBe(409)
    await call('DELETE', '/api/todos')
    await connect('')
    expect((await call('GET', '/api/todos')).body).toMatchObject({ on: true, version: 2, links: [{ uid: 'one' }], todos: [{ uid: 'one' }] })
    // Turned on over there, it ends here.
    await connect('Other')
    await call('POST', '/api/todos/on', {})
    expect((await call('GET', '/api/todos')).body).toMatchObject({ on: true, links: [] })
    await connect('')
    expect((await call('GET', '/api/todos')).body).toEqual({ on: false })
    expect(files()).toEqual(['one.ics'])
  })
  it('keeps what was written when the connection breaks', async () => {
    await call('POST', '/api/todos/on', {})
    const real = dav.calendars.handle.bind(dav.calendars)
    dav.calendars.handle = (method, path, body, headers, send) => (path.endsWith('/b.ics') ? send(500) : real(method, path, body, headers, send))
    const { body } = await call('POST', '/api/todos', { version: 1, links: ['a', 'b', 'c'].map(u => link(u)), writes: ['a', 'b', 'c'].map(uid => ({ kind: 'create', uid, id: uid + '.ics', title: uid, due: null, priority: 3 })) })
    expect([body.failed, !!body.problem, (await call('GET', '/api/todos')).body.links.map((l: { uid: string }) => l.uid)]).toEqual([['b', 'c'], true, ['a']])
  })
  it('refuses what is no task, and works only for people who are logged in', async () => {
    await call('POST', '/api/todos/on', {})
    for (const bad of [{ version: 1 }, { version: 1, links: [{}], writes: [] }, { version: 1, links: [], writes: [{ kind: 'create', uid: 'x', id: '../x', title: 'x', priority: 3 }] }, { version: 1, links: [], writes: [{ kind: 'create', uid: 'x', id: 'x', title: 'x', priority: 9 }] }, { version: 1, links: [link('x', { due: 'soon' })], writes: [] }]) expect((await call('POST', '/api/todos', bad)).status).toBe(400)
    for (const url of ['/api/todos', '/api/todos/lists', '/api/todos/count?list=x']) expect((await ctx.app.inject({ url })).statusCode).toBe(401)
    expect((await ctx.app.inject({ url: '/api/todos', method: 'POST', payload: {} })).statusCode).toBe(401)
  })
})
