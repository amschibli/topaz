import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'

it('counts logins by the address the proxy saw, not by what the client claims', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  const { app } = await buildApp({ dataDir, secureCookie: true, trustProxy: '192.0.2.10' })
  const login = async (remoteAddress: string, forwarded: string) => (await app.inject({
    method: 'POST', url: '/api/login', remoteAddress, headers: { 'x-forwarded-for': forwarded }, payload: { username: 'a', password: 'b' },
  })).statusCode
  // Nginx Proxy Manager appends the real address to whatever the client sent.
  for (let i = 0; i < 10; i++) expect(await login('192.0.2.10', `203.0.113.${i}, 192.0.2.10, 198.51.100.5`)).toBe(403)
  expect(await login('192.0.2.10', '203.0.113.99, 198.51.100.5')).toBe(429)
  expect(await login('192.0.2.10', '198.51.100.6')).toBe(403)
  // Around the proxy, the header counts for nothing.
  for (let i = 0; i < 10; i++) expect(await login('192.0.2.77', `203.0.113.${i}`)).toBe(403)
  expect(await login('192.0.2.77', '203.0.113.99')).toBe(429)
  await app.close()
  rmSync(dataDir, { recursive: true })
})

it('believes a range too, for a proxy in Docker whose address can change', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  const { app } = await buildApp({ dataDir, secureCookie: true, trustProxy: '192.0.2.0/28,127.0.0.1' })
  app.get('/who', async req => req.ip)
  const who = async (remoteAddress: string) => (await app.inject({ url: '/who', remoteAddress, headers: { 'x-forwarded-for': '198.51.100.1' } })).body
  expect(await who('192.0.2.14')).toBe('198.51.100.1')
  expect(await who('127.0.0.1')).toBe('198.51.100.1')
  expect(await who('192.0.2.16')).toBe('192.0.2.16')
  await app.close()
  rmSync(dataDir, { recursive: true })
})
