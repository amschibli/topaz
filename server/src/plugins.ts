/**
 * Plugins that the user has installed. The server only keeps them, so that all devices have the same. It never runs them:
 * that happens in the browser, in a frame without any rights, whose page is made here.
 */
import { createHash } from 'node:crypto'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { LARGEST, readPlugin, type PluginInfo } from '../../shared/plugins.ts'
import { OutsideError } from './outside.ts'
import { FRAME } from './pluginFrame.ts'
import type { Store } from './store.ts'

const MANY = 30
const DATA = 256 * 1024
const HASH = `'sha256-${createHash('sha256').update(FRAME).digest('base64')}'`
const info = (code: string): PluginInfo => { try { return readPlugin(code) } catch (e) { throw new OutsideError((e as Error).message) } }

/**
 * The frame has no origin of its own, so it has no login and cannot reach the page around it. It may start one worker, and
 * talk to the servers that the user has allowed for this plugin, and nothing else.
 */
export const framePolicy = (hosts: string[]) =>
  `default-src 'none'; script-src ${HASH}; worker-src blob:; connect-src ${hosts.length ? hosts.map(h => 'https://' + h).join(' ') : "'none'"}; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox allow-scripts`

export function pluginRoutes(app: FastifyInstance, { store, userOf }: { store: Store; userOf: (req: FastifyRequest) => number }) {
  const idOf = (v: unknown) => (typeof v === 'string' ? v : '')
  app.get('/api/plugins', async req => store.plugins(userOf(req)).map(p => ({ code: p.code, on: p.on })))
  app.put<{ Body: Record<string, unknown> | null }>('/api/plugins', { bodyLimit: 4 * LARGEST }, async req => {
    const user = userOf(req)
    const code = req.body?.code
    if (typeof code !== 'string') throw new OutsideError('This file is not a plugin for Topaz')
    const { id } = info(code)
    const all = store.plugins(user)
    if (all.length >= MANY && !all.some(p => p.id === id)) throw new OutsideError('There are too many plugins')
    store.savePlugin(user, id, code)
    return { ok: true }
  })
  app.post<{ Body: Record<string, unknown> | null }>('/api/plugins/switch', async req => {
    if (!store.switchPlugin(userOf(req), idOf(req.body?.id), req.body?.on === true)) throw new OutsideError('This plugin is not installed any more')
    return { ok: true }
  })
  app.delete<{ Querystring: { id?: string } }>('/api/plugins', async req => { store.removePlugin(userOf(req), idOf(req.query.id)); return { ok: true } })
  app.get<{ Querystring: { id?: string } }>('/api/plugins/data', async req => ({ data: store.pluginData(userOf(req), idOf(req.query.id)) }))
  app.put<{ Body: Record<string, unknown> | null }>('/api/plugins/data', { bodyLimit: 4 * DATA }, async req => {
    const data = req.body?.data
    if (typeof data !== 'string' || data.length > DATA) throw new OutsideError('This plugin wants to keep too much')
    try { JSON.parse(data) } catch { throw new OutsideError('The plugin data is invalid') }
    if (!store.setPluginData(userOf(req), idOf(req.body?.id), data)) throw new OutsideError('This plugin is not installed any more')
    return { ok: true }
  })
  app.get<{ Querystring: { id?: string } }>('/api/plugins/frame', async (req, reply) => {
    const plugin = store.plugins(userOf(req)).find(p => p.id === req.query.id)
    if (!plugin) throw new OutsideError('This plugin is not installed any more')
    return reply.type('text/html; charset=utf-8').headers({ 'Content-Security-Policy': framePolicy(info(plugin.code).hosts), 'Cache-Control': 'no-store, no-transform' })
      .send(`<!doctype html><meta charset="utf-8"><title>Plugin</title><script>${FRAME}</script>`)
  })
}
