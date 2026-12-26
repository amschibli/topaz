/** Development API: demo account, permanently tied to the mock WebDAV server. */
import { join } from 'node:path'

// "npm run demo" serves the built app from here, because only that can be installed and used offline.
const demo = process.argv.includes('--demo')
import { buildApp } from './app.ts'
import { MockAi } from './mock-ai.ts'

const dav = Number(process.env.TOPAZ_DEV_DAV ?? 18001)
const { app, store } = await buildApp({
  // Separate, so the demo and the dev server can run side by side, each with its own mock AI.
  dataDir: join(import.meta.dirname, '../../.dev-data', demo ? 'demo' : ''),
  secureCookie: false,
  lockVault: true,
  // The made-up school in mock-dav-main.ts.
  lockCalendars: `http://127.0.0.1:${dav + 2}`,
  // Those of mock-tools.ts and mock-imap.ts.
  lockTools: [`http://127.0.0.1:${dav + 4}`, `imap://127.0.0.1:${dav + 5}`],
  // The browser check listens here.
  pushTo: `http://127.0.0.1:${dav + 3}`,
  // TOPAZ_DEV_AI=1 allows a real AI here. Mind that anyone on your network can log in as demo.
  lockAi: process.env.TOPAZ_DEV_AI !== '1',
  webDir: demo ? join(import.meta.dirname, '../../web/dist') : undefined,
})
const user = (await store.verifyUser('demo', 'demo-password')) ?? (await store.createUser('demo', 'demo-password'))
store.setVault(user.id, {
  baseUrl: `http://127.0.0.1:${dav}/remote.php/dav/files/demo/`,
  username: 'demo',
  password: 'demo-app-password',
})
if (process.env.TOPAZ_DEV_AI !== '1') {
  const mock = new MockAi()
  mock.delay = 40
  await mock.listen()
  store.setAi(user.id, { id: 'own-mock', name: 'Homelab', provider: 'openai', model: 'mock-model', baseUrl: mock.origin + '/v1', apiKey: mock.key })
  store.setAi(user.id, { id: 'anthropic', name: '', provider: 'anthropic', model: 'claude-opus-5-6', baseUrl: mock.origin, apiKey: mock.key })
}
await app.listen(demo ? { host: '0.0.0.0', port: Number(process.env.PORT ?? 18000) } : { host: '127.0.0.1', port: 18002 })
console.log((demo ? 'Demo' : 'API') + ' ready. Log in with demo / demo-password')
