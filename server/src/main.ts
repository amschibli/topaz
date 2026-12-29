import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { buildApp } from './app.ts'

const env = process.env
const setting = (name: string) => env['TOPAZ_' + name]
const webDir = join(import.meta.dirname, '../../web/dist')
if (!existsSync(webDir)) throw new Error('Run "npm run build" first')

const { app, setupCode } = await buildApp({
  dataDir: setting('DATA') ?? join(import.meta.dirname, '../../data'),
  secureCookie: setting('INSECURE_COOKIE') !== '1',
  // Address of the reverse proxy, so rate limits see the real client.
  trustProxy: setting('TRUST_PROXY') || false,
  webDir,
  // The name of the one account that may use the Claude Code of this server.
  claudeCode: setting('CLAUDE_CODE') ? { user: setting('CLAUDE_CODE')!, path: setting('CLAUDE_CODE_PATH') || undefined } : undefined,
  backup: { dir: setting('BACKUP_DIR') || undefined, keep: Number(setting('BACKUP_KEEP') || 7) },
  logger: true,
})
await app.listen({ host: env.HOST ?? '127.0.0.1', port: Number(env.PORT ?? 18000) })
// Docker sends SIGTERM. Open downloads and AI answers must not hold up the stop for long.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    setTimeout(() => process.exit(0), 5000).unref()
    void app.close().then(() => process.exit(0), () => process.exit(1))
  })
}
if (setupCode) console.log(`\n  First start. Setup code: ${setupCode}\n`)
