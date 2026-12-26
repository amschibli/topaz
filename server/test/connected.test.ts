import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { grammarHome } from '../src/grammar.ts'
import { assignedIssues, issueHome } from '../src/issues.ts'
import { MockTools } from '../src/mock-tools.ts'

let tools: MockTools
let dataDir: string
let ctx: Awaited<ReturnType<typeof buildApp>>
let cookies: Record<string, string>
beforeEach(async () => {
  tools = new MockTools()
  await tools.listen()
  dataDir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  ctx = await buildApp({ dataDir, secureCookie: false })
  cookies = {}
  await call('POST', '/api/setup', { code: ctx.setupCode, username: 'sam', password: 'long enough pw' })
})
afterEach(async () => { await ctx.app.close(); await tools.close(); rmSync(dataDir, { recursive: true }) })
async function call(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) {
  const res = await ctx.app.inject({ method, url, payload, cookies })
  for (const c of res.cookies) cookies[c.name] = c.value
  return { status: res.statusCode, body: res.json() }
}

describe('grammar', () => {
  const pieces = [{ text: 'Some ' }, { markup: '**' }, { text: 'speling' }, { markup: '**' }, { text: ' ' }, { markup: '     ', interpretAs: 'X1' }, { text: ' very good. He go home.' }]
  it('asks the server of the user', async () => {
    expect((await call('POST', '/api/grammar', { pieces })).body.error).toBe('No grammar server is set up yet')
    await call('PATCH', '/api/preferences', { grammarUrl: tools.origin + '/v2/check' })
    const { body } = await call('POST', '/api/grammar', { pieces, language: 'auto', variants: ['de-CH', 'en-GB', 'x;y'], picky: false, mother: 'de-CH' })
    expect(tools.checked).toEqual(['Some speling X1 very good. He go home.'])
    expect(body.language).toBe('en-GB')
    // The places count everything that was sent.
    expect(body.problems.map((p: { from: number; to: number; kind: string }) => [p.from, p.to, p.kind])).toEqual([[7, 14, 'spelling'], [34, 39, 'grammar']])
    expect(body.problems[0]).toMatchObject({ rule: 'MORFOLOGIK_RULE', instead: ['spelling', 'spewing'] })
    expect((await call('POST', '/api/grammar', { pieces, picky: true })).body.problems).toHaveLength(3)
    expect((await call('GET', '/api/grammar')).body).toEqual({ languages: 3 })
  })
  it('says what is wrong', async () => {
    await call('PATCH', '/api/preferences', { grammarUrl: tools.origin })
    for (const bad of [undefined, [], 'x', [{ text: 5 }], [{ text: 'x'.repeat(40_001) }]]) expect((await call('POST', '/api/grammar', { pieces: bad })).status).toBe(400)
    tools.broken = 500
    expect((await call('POST', '/api/grammar', { pieces })).body.error).toBe('The grammar server answered with error 500')
    tools.broken = 302
    expect((await call('GET', '/api/grammar')).body.error).toBe('The grammar server is at another address')
    await tools.close()
    expect((await call('GET', '/api/grammar')).body.error).toBe('The grammar server could not be reached')
    await tools.listen()
  })
  it('takes the address as people write it, but not the public server', () => {
    for (const a of ['http://lt:8010', 'http://lt:8010/', 'http://lt:8010/v2', 'http://lt:8010/v2/check', ' http://lt:8010/v2/check/ ']) expect(grammarHome(a)).toBe('http://lt:8010')
    expect(grammarHome('https://example.com/lt/v2')).toBe('https://example.com/lt')
    for (const a of ['https://api.languagetool.org', 'https://api.languagetoolplus.com/v2']) expect(() => grammarHome(a)).toThrow(/Run your own/)
    for (const a of ['file:///etc/passwd', 'http://a:b@lt:8010']) expect(() => grammarHome(a)).toThrow()
    expect(() => grammarHome('http://lt:8010', ['http://127.0.0.1:5'])).toThrow(/made-up/)
  })
})

describe('issues', () => {
  const add = (service: string, extra: object = {}) => call('POST', '/api/issue-accounts', { service, url: tools.origin, name: service, token: tools.token, ...extra })
  it('lists what is assigned in all accounts', async () => {
    expect((await add('github')).body).toEqual({ count: 2 })
    await add('gitlab')
    await add('forgejo', { name: '' })
    const { body } = await call('GET', '/api/issues')
    expect(body).toMatchObject({ accounts: 3, failed: [] })
    expect(body.issues.map((i: Record<string, unknown>) => [i.account, i.repo, i.number, i.due, i.pull])).toEqual([
      ['github', 'ana/shop', 12, '2026-12-31', false], ['github', 'ana/shop', 15, null, true], ['gitlab', 'ops/infra', 7, '2026-12-29', false], [new URL(tools.origin).host, 'home/docs', 3, null, false]])
    expect(body.issues[0].labels).toEqual(['bug'])
    // The token stays on the server, and there it is encrypted.
    const accounts = (await call('GET', '/api/issue-accounts')).body
    expect([accounts.length, JSON.stringify(accounts).includes(tools.token), readFileSync(join(dataDir, 'topaz.db')).includes(tools.token)]).toEqual([3, false, false])
    // It is not asked again with every look.
    const before = tools.asked.length
    await call('GET', '/api/issues')
    expect(tools.asked.length).toBe(before)
    await call('DELETE', `/api/issue-accounts?id=${accounts[0].id}`)
    expect((await call('GET', '/api/issues')).body.issues).toHaveLength(2)
  })
  it('refuses a wrong token, and keeps going if one server is down', async () => {
    expect((await add('gitlab', { token: 'wrong' })).body.error).toBe('gitlab refused the token')
    expect((await add('gitlab', { token: '' })).body.error).toBe('Token is missing or invalid')
    expect((await add('svn')).status).toBe(400)
    expect((await add('forgejo', { url: '' })).body.error).toBe('The address is missing')
    expect((await call('GET', '/api/issue-accounts')).body).toEqual([])
    ctx.store.saveConnection(1, 'issues', { service: 'forgejo', name: 'Old', url: 'http://127.0.0.1:1', token: 'x' })
    await add('gitlab')
    const { body } = await call('GET', '/api/issues')
    expect([body.issues.length, body.failed]).toEqual([1, ['Old could not be reached']])
  })
  it('only follows web addresses, and sends the token nowhere else', async () => {
    tools.issues.github = [{ title: 'x', number: 1, html_url: 'javascript:alert(1)' }, { title: 'y', number: 2, html_url: 'https://github.example/a/b/issues/2' }]
    expect((await assignedIssues({ service: 'github', name: 'G', url: tools.origin, token: tools.token })).map(i => i.title)).toEqual(['y'])
    expect([issueHome('github', ''), issueHome('github', 'https://api.github.com'), issueHome('gitlab', 'git.example.com/api/v4/'), issueHome('forgejo', 'https://example.com/git/')]).toEqual(['https://github.com', 'https://github.com', 'https://git.example.com', 'https://example.com/git'])
    expect((await ctx.app.inject({ url: '/api/issues' })).statusCode).toBe(401)
  })
})
