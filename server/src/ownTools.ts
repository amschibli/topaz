/** Tools that the user has written: scripts behind a web address, and servers with tools for the AI (MCP). */
import { createHash } from 'node:crypto'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { leave, mcpTools, useMcpTool, type McpServer, type McpTool } from './mcpClient.ts'
import { ask, OutsideError, outsideUrl, type Limits } from './outside.ts'
import type { Store } from './store.ts'

const MANY = 50
/** Proxies in front of Topaz often give up after a minute. */
const TIMEOUT = 55_000
type Body = Record<string, unknown> | null

const word = (v: unknown, name: string, max: number): string => {
  const s = typeof v === 'string' ? v.trim() : ''
  if (!s || s.length > max) throw new OutsideError(`${name} is missing or invalid`)
  return s
}
/** Goes into a header, so it cannot hold just anything. */
const token = (v: unknown, name: string): string => {
  const s = typeof v === 'string' ? v.trim() : ''
  if (s.length > 4000 || !/^[\x21-\x7e]*$/.test(s)) throw new OutsideError(`${name} is missing or invalid`)
  return s
}
/** Unlike other servers, a script may need something after the "?". */
export function toolUrl(typed: string, only?: string[]): string {
  const u = outsideUrl(typed, only)
  const at = typed.split('#')[0]!.indexOf('?')
  if (at >= 0) u.search = typed.split('#')[0]!.slice(at)
  return u.href
}

// ---- Scripts ----

export const GETS = ['nothing', 'selection', 'note'] as const
export interface OwnTool {
  name: string; url: string; secret: string
  /** What Topaz sends along. The browser cannot send more than that. */
  gets: typeof GETS[number]
  /** What the user is asked before, one line each. The browser knows how to read it. */
  form: string
  confirm: boolean
}
export interface ToolAnswer { ok: boolean; title: string; text: string; /** Whether the text is Markdown, or for example the output of a command. */ markdown: boolean }

/** Makes something to show out of whatever a script sends. */
export function readAnswer(status: number, type: string, text: string): ToolAnswer {
  // Spaces before the first word may belong to a table.
  const plain = (text: string): ToolAnswer => ({ ok: status < 400, title: '', text: text.replace(/\r\n/g, '\n').replace(/^(?:[ \t]*\n)+|\s+$/g, ''), markdown: false })
  let data: unknown
  if (/\bjson\b/i.test(type) || /^\s*[{[]/.test(text)) try { data = JSON.parse(text) } catch { /* only looked like it */ }
  if (typeof data === 'string') return plain(data)
  if (data !== undefined) {
    const { text: said, error, title } = (data ?? {}) as Record<string, unknown>
    const words = typeof said === 'string' ? said : status >= 400 && typeof error === 'string' ? error : null
    return words === null ? plain(JSON.stringify(data, null, 2)) : { ...plain(words), title: typeof title === 'string' ? title.trim().slice(0, 200) : '', markdown: true }
  }
  return { ...plain(text), markdown: /^text\/markdown\b/i.test(type) }
}

// ---- Tools for the AI ----

export const MODES = ['ask', 'always', 'off'] as const
export type Mode = typeof MODES[number]
export interface Connected extends McpServer {
  /** Begins the names that the AI sees. */
  prefix: string
  /** As they were when the user last looked at them. Only these exist for the AI, whatever the server says later. */
  tools: (McpTool & { mode: Mode })[]
}
/** A name that every AI service takes, and that says where the tool comes from. */
export function aiName(prefix: string, name: string): string {
  const full = `${prefix}__${name.replace(/[^\w-]/g, '_')}`
  // Two names could become the same, so one that was changed gets something of its own.
  return full.length <= 64 && full === `${prefix}__${name}` ? full : `${full.slice(0, 55)}_${createHash('sha256').update(name).digest('hex').slice(0, 8)}`
}
export function prefixFor(name: string, taken: string[]): string {
  const base = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 20) || 'server'
  let prefix = base
  for (let n = 2; taken.includes(prefix); n++) prefix = `${base}${n}`
  return prefix
}
const looks = ({ title, description, schema, headers, readOnly }: McpTool) => JSON.stringify([title, description, schema, headers, readOnly])
/** What the user has allowed stays only for tools that still are what they were. */
export function merged(old: Connected['tools'], now: McpTool[]): { tools: Connected['tools']; added: number; changed: number; removed: number } {
  const before = new Map(old.map(t => [t.name, t]))
  let added = 0
  let changed = 0
  const tools = now.map(t => {
    const was = before.get(t.name)
    if (!was) { added++; return { ...t, mode: 'ask' as Mode } }
    const same = looks(was) === looks(t)
    if (!same) changed++
    return { ...t, mode: same || was.mode === 'off' ? was.mode : 'ask' as Mode }
  })
  return { tools, added, changed, removed: old.filter(t => !now.some(x => x.name === t.name)).length }
}

export function ownToolRoutes(app: FastifyInstance, { store, userOf, only }: { store: Store; userOf: (req: FastifyRequest) => number; only?: string[] }) {
  const strict = { config: { rateLimit: { max: 30, timeWindow: '5 minutes' } } }
  /** Ends the request to the tool when the user stops waiting. */
  const until = (reply: FastifyReply): Limits => { const c = new AbortController(); reply.raw.on('close', () => c.abort()); return { timeout: TIMEOUT, signal: c.signal } }

  app.get('/api/own-tools', async req => store.connections<OwnTool>(userOf(req), 'tools').map(({ id, name, url, gets, form, confirm, secret }) => ({ id, name, url, gets, form, confirm, secret: secret !== '' })))
  /** A new one, or changes to the one with this id. */
  app.post<{ Body: Body }>('/api/own-tools', strict, async req => {
    const user = userOf(req)
    const b = req.body ?? {}
    const all = store.connections<OwnTool>(user, 'tools')
    const old = all.find(t => t.id === b.id)
    if (b.id !== undefined && !old) throw new OutsideError('This tool no longer exists')
    if (!old && all.length >= MANY) throw new OutsideError('There are too many connections')
    const gets = GETS.find(g => g === b.gets)
    if (!gets || typeof b.form !== 'string' || b.form.length > 4000) throw new OutsideError('The settings are invalid')
    const url = toolUrl(word(b.url, 'Address', 2000), only)
    // A saved secret only goes to the server it was saved for.
    const secret = token(b.secret, 'Secret') || (old && b.forget !== true && new URL(old.url).origin === new URL(url).origin ? old.secret : '')
    return { id: store.saveConnection(user, 'tools', { name: word(b.name, 'Name', 60), url, secret, gets, form: b.form.trim(), confirm: b.confirm === true } satisfies OwnTool, old?.id), lost: !!old?.secret && !secret && b.forget !== true }
  })
  app.delete<{ Querystring: { id?: string } }>('/api/own-tools', async req => { store.removeConnection(userOf(req), 'tools', Number(req.query.id) || 0); return { ok: true } })
  app.post<{ Body: Body }>('/api/own-tools/run', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req, reply): Promise<ToolAnswer> => {
    const b = req.body ?? {}
    const tool = store.connections<OwnTool>(userOf(req), 'tools').find(t => t.id === b.id)
    if (!tool) throw new OutsideError('This tool no longer exists')
    const input = Object.fromEntries(Object.entries(b.input && typeof b.input === 'object' ? b.input : {}).filter(([, v]) => typeof v === 'string'))
    const note = b.note as { name?: unknown; text?: unknown } | undefined
    const sent = {
      tool: tool.name, input,
      ...(tool.gets !== 'nothing' && typeof b.selection === 'string' && { selection: b.selection }),
      ...(tool.gets === 'note' && typeof note?.name === 'string' && typeof note.text === 'string' && { note: { name: note.name, text: note.text } }),
    }
    const { status, headers, text } = await ask(tool.name, toolUrl(tool.url, only), {
      method: 'POST', body: JSON.stringify(sent),
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/markdown, text/plain', 'User-Agent': 'Topaz', ...(tool.secret && { Authorization: 'Bearer ' + tool.secret }) },
    }, { ...until(reply), max: 1_000_000 })
    const answer = readAnswer(status, headers.get('content-type') ?? '', text)
    return answer.ok ? answer : { ...answer, title: `${tool.name} answered with error ${status}` }
  })

  // ---- Tools for the AI ----
  const servers = (user: number) => store.connections<Connected>(user, 'mcp')
  const find = (req: FastifyRequest, id: unknown) => {
    const s = servers(userOf(req)).find(x => x.id === id)
    if (!s) throw new OutsideError('This server is no longer connected')
    return s
  }
  const save = ({ id, ...s }: Connected & { id: number }, user: number) => store.saveConnection(user, 'mcp', s, id)
  app.get('/api/mcp-servers', async req => servers(userOf(req)).map(({ id, name, url, prefix, tools }) => ({
    id, name, url, tools: tools.map(t => ({ name: t.name, ai: aiName(prefix, t.name), title: t.title, description: t.description, schema: t.schema, readOnly: t.readOnly, mode: t.mode })),
  })))
  app.post<{ Body: Body }>('/api/mcp-servers', strict, async (req, reply) => {
    const user = userOf(req)
    const url = toolUrl(word(req.body?.url, 'Address', 2000), only)
    const s = { name: word(req.body?.name || new URL(url).host, 'Name', 60), url, token: token(req.body?.token, 'Token') }
    if (servers(user).length >= 20) throw new OutsideError('There are too many connections')
    const { tools, skipped } = await mcpTools(s, { ...until(reply), timeout: 20_000 })
    store.saveConnection(user, 'mcp', { ...s, prefix: prefixFor(s.name, servers(user).map(x => x.prefix)), tools: merged([], tools).tools } satisfies Connected)
    return { count: tools.length, skipped }
  })
  app.post<{ Body: Body }>('/api/mcp-servers/refresh', strict, async (req, reply) => {
    const s = find(req, req.body?.id)
    toolUrl(s.url, only)
    const { tools, skipped } = await mcpTools(s, { ...until(reply), timeout: 20_000 })
    // What was allowed in the meantime counts.
    const now = find(req, s.id)
    const { tools: next, ...news } = merged(now.tools, tools)
    save({ ...now, tools: next }, userOf(req))
    return { ...news, skipped }
  })
  app.patch<{ Body: Body }>('/api/mcp-servers', async req => {
    const s = find(req, req.body?.id)
    const mode = MODES.find(m => m === req.body?.mode)
    const tool = s.tools.find(t => t.name === req.body?.tool)
    if (!mode || !tool) throw new OutsideError('The settings are invalid')
    save({ ...s, tools: s.tools.map(t => (t === tool ? { ...t, mode } : t)) }, userOf(req))
    return { ok: true }
  })
  app.delete<{ Querystring: { id?: string } }>('/api/mcp-servers', async req => {
    const s = servers(userOf(req)).find(x => x.id === Number(req.query.id))
    if (s) {
      store.removeConnection(userOf(req), 'mcp', s.id)
      if (!only || only.includes(new URL(s.url).origin)) void leave(s)
    }
    return { ok: true }
  })
  app.post<{ Body: Body }>('/api/mcp-servers/call', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req, reply) => {
    for (const s of servers(userOf(req))) {
      const tool = s.tools.find(t => aiName(s.prefix, t.name) === req.body?.tool)
      if (!tool) continue
      if (tool.mode === 'off') throw new OutsideError('This tool is turned off')
      const input = req.body?.input
      toolUrl(s.url, only)
      return useMcpTool(s, tool, input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : {}, until(reply))
    }
    throw new OutsideError('This tool no longer exists')
  })
}
