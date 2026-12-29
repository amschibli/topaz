import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { buildApp } from '../src/app.ts'
import { forFull } from '../src/assistant.ts'
import { askFull, inFolder, visible, type Approve, type Question } from '../src/fullMode.ts'

const program = join(import.meta.dirname, 'fake-claude.mjs')
let home: string, folder: string
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'topaz-full-'))
  folder = join(home, 'notes')
  mkdirSync(join(folder, 'Bio'), { recursive: true })
  mkdirSync(join(folder, '.hidden'))
  for (const f of ['A.md', 'Bio/B.md', '.hidden/C.md', 'picture.png']) writeFileSync(join(folder, f), 'old')
  vi.stubEnv('HOME', home)
})
afterEach(() => { vi.unstubAllEnvs(); rmSync(home, { recursive: true, force: true }) })
const plan = (p: object) => writeFileSync(join(home, 'plan.json'), JSON.stringify(p))
const read = (name: string) => JSON.parse(readFileSync(join(home, name), 'utf8'))

async function ask(asks: object[], answer: (q: Question) => Awaited<ReturnType<Approve>>, session: string | null = null) {
  plan({ asks, pieces: ['Done.'] })
  const questions: Question[] = [], notes: string[] = [], out: any[] = []
  for await (const p of askFull({ program, model: 'default', effort: 'low', folder, copies: join(home, 'copies'), session, approve: async q => { questions.push(q); return answer(q) }, onNote: (path, before) => notes.push(`${path}: ${before}`) }, 'Please.', new AbortController().signal)) out.push(p)
  return { questions, notes, out, answers: read('answers.json') as { behavior: string }[] }
}
const write = (path: string, content = 'new') => ({ tool_name: 'Write', input: { file_path: join(folder, path), content } })
const bash = (command: string) => ({ tool_name: 'Bash', input: { command, description: 'for you' } })

it('asks before each change and command, and does what the user says', async () => {
  const r = await ask([write('New.txt'), write('A.md'), bash('ls'), bash('rm x')], q => (q.path === 'A.md' || q.text === 'rm x' ? 'no' : 'once'))
  expect(r.questions).toEqual([{ kind: 'write', path: 'New.txt', text: 'new' }, { kind: 'write', path: 'A.md', text: 'new' }, { kind: 'command', text: 'ls', about: 'for you' }, { kind: 'command', text: 'rm x', about: 'for you' }])
  expect(r.answers.map(a => a.behavior)).toEqual(['allow', 'deny', 'allow', 'deny'])
  expect([existsSync(join(folder, 'New.txt')), readFileSync(join(folder, 'A.md'), 'utf8'), r.notes]).toEqual([true, 'old', []])
  expect(r.out).toEqual([
    { step: { tool: 'Write', detail: 'New.txt', path: 'New.txt', ok: true } }, { step: { tool: 'Write', detail: 'A.md', path: 'A.md', ok: false } },
    { step: { tool: 'Bash', detail: 'ls', ok: true } }, { step: { tool: 'Bash', detail: 'rm x', ok: false } }, { text: 'Done.' }, { session: '11111111-2222-4333-8444-555555555555' },
  ])
  // All notes were copied before the first command, and nothing else.
  const [copy] = readdirSync(join(home, 'copies'))
  expect(readdirSync(join(home, 'copies', copy!), { recursive: true }).sort()).toEqual(['A.md', 'Bio', 'Bio/B.md'])
})
it('can allow all changes to files for one question, but no commands', async () => {
  const r = await ask([write('A.md'), write('Bio/B.md'), bash('ls')], q => (q.kind === 'write' ? 'files' : 'no'))
  expect(r.questions.map(q => q.kind)).toEqual(['write', 'command'])
  expect(r.notes).toEqual(['A.md: old', 'Bio/B.md: old'])
  expect(existsSync(join(home, 'copies'))).toBe(false)
})
it('does not even ask about hidden files, those outside, other tools and what nobody can check', async () => {
  const r = await ask([write('../out.txt'), write('.hidden/C.md'), write('Bio/.x'), { tool_name: 'WebFetch', input: {} }, bash('x'.repeat(4000)), bash('a\n'.repeat(60)), bash('')], () => 'files')
  expect(r.questions).toEqual([])
  expect(r.answers.every(a => a.behavior === 'deny')).toBe(true)
})
it('decides itself in the auto mode, which the user allows once in a chat, and still keeps the notes', async () => {
  plan({ asks: [write('A.md'), write('../out.md'), write('.hidden/C.md'), bash('a\n'.repeat(60))], pieces: [] })
  const kinds: string[] = [], notes: string[] = []
  const go = async (session: string | null, answer: 'once' | 'no') => { for await (const _ of askFull({ program, model: 'default', effort: 'low', folder, copies: join(home, 'copies'), session, auto: true, approve: async q => { kinds.push(q.kind); return answer }, onNote: (p, before) => notes.push(`${p}: ${before}`) }, 'x', new AbortController().signal)); }
  // Without the permission, it asks as usual.
  await go(null, 'no')
  expect([kinds, notes, read('started.json').args.includes('auto')]).toEqual([['auto', 'write'], [], false])
  kinds.length = 0
  await go(null, 'once')
  expect([kinds, notes]).toEqual([['auto'], ['A.md: old']])
  expect(read('answers.json').map((a: { behavior: string }) => a.behavior)).toEqual(['allow', 'deny', 'deny', 'allow'])
  expect(readdirSync(join(home, 'copies'))).toHaveLength(1)
  expect(existsSync(join(home, 'out.md'))).toBe(false)
  expect(read('started.json').system).toContain('does not see each change')
  await go('11111111-2222-4333-8444-555555555555', 'no')
  expect(kinds).toEqual(['auto'])
})
it('works with a start script that runs Claude Code as another user, who sees the folder elsewhere', async () => {
  const other = (path: string) => ({ tool_name: 'Write', input: { file_path: path, content: 'new' } })
  plan({ cwd: '/home/other/notes', asks: [other('/home/other/notes/Bio/B.md'), other('/home/other/x.md'), other(join(folder, 'A.md'))].map(a => ({ ...a, tool_name: 'Edit', input: { ...a.input, old_string: 'a', new_string: 'b' } })), pieces: [] })
  const paths: unknown[] = [], notes: string[] = []
  const go = async () => { for await (const _ of askFull({ program, model: 'default', effort: 'low', folder, copies: join(home, 'copies'), session: null, approve: async q => { paths.push(q.path); return 'once' }, onNote: p => notes.push(p) }, 'x', new AbortController().signal)); }
  await go()
  expect([paths, notes]).toEqual([['Bio/B.md'], ['Bio/B.md']])
  // The script did not go to the folder.
  plan({ cwd: '/home/other/work', asks: [other('/home/other/work/x.md')], pieces: [] })
  await expect(go()).rejects.toThrow('cannot work in the folder of your notes, and was started in “/home/other/work”')
  expect(paths).toHaveLength(1)
})
it('goes on with a conversation, in the folder of the notes', async () => {
  const session = '11111111-2222-4333-8444-555555555555'
  await ask([], () => 'no', session)
  const { args, cwd, content } = read('started.json')
  expect(args).toContain(`--resume=${session}`)
  expect(args).toContain('--setting-sources=')
  expect(args).not.toContain('')
  expect(cwd.endsWith('/notes')).toBe(true)
  expect(content).toBe('Please.')
  expect(forFull([{ role: 'user', text: 'a' }, { role: 'assistant', service: 'claude-full', raw: { session } }, { role: 'user', text: 'b' }, { role: 'user', text: 'c' }])).toEqual({ session, question: 'b\n\nc' })
})
it('shows what could hide something', () => {
  expect(visible('ls \u202e\u200b\u001b[0m\r\n\tä 🌱')).toBe('ls \\u{202e}\\u{200b}\\u{1b}[0m\n\tä 🌱')
  expect([inFolder('/n', 'a/b.md'), inFolder('/n', '/n/../x'), inFolder('/n', '/n'), inFolder('/n', '/nn/a')]).toEqual(['a/b.md', null, null, null])
})
it('is only there where the program can ask, with notes in a folder', async () => {
  plan({ asks: [], pieces: ['Done.'] })
  for (const approve of [undefined, async () => 'no' as const]) {
    const { app, store } = await buildApp({ dataDir: join(home, 'data' + !!approve), secureCookie: false, claudeCode: { user: 'anna', path: program }, approve })
    try {
      const { id } = await store.createUser('anna', 'long-enough-password')
      const r = await app.inject({ method: 'POST', url: '/api/login', payload: { username: 'anna', password: 'long-enough-password' } })
      const cookie = String(r.headers['set-cookie']).split(';')[0]!
      store.setAi(id, { id: 'claude-code', name: '', provider: 'claude-code', model: 'default', baseUrl: '', apiKey: '' })
      const send = async () => (await app.inject({ method: 'POST', url: '/api/ai/assistant', headers: { cookie }, payload: { full: true, turns: [{ role: 'user', text: 'x' }] } })).body
      const offered = async () => (await app.inject({ url: '/api/ai', headers: { cookie } })).json().full
      expect([await offered(), await send()]).toEqual([false, expect.stringContaining('only in the desktop app')])
      store.useLocalVault(id, folder)
      expect(await offered()).toBe(!!approve)
      expect(await send()).toContain(approve ? '"service":"claude-full"' : 'only in the desktop app')
    } finally { await app.close() }
  }
})
