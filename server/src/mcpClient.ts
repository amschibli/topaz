/**
 * Uses the tools of servers that the user has connected, over the Model Context Protocol (MCP). It speaks the version of July 2026,
 * where every request stands for itself, and the ones before it, which begin with "initialize". Only tools are used, nothing else
 * that a server may offer.
 * See https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http
 */
import { createHash } from 'node:crypto'
import { drop, open, OutsideError, type Limits } from './outside.ts'

const MODERN = '2026-07-28'
/** The tools of all of these look the same. */
const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const META = 'io.modelcontextprotocol/'
const INFO = { name: 'topaz', title: 'Topaz', version: '1.0.0' }
const HEADER_MISMATCH = -32020
const UNSUPPORTED_VERSION = -32022
/** Only servers of the new version know these. */
const isModern = (code: number) => code <= HEADER_MISMATCH && code >= -32029
const MANY = 100
const MAX_SCHEMA = 30_000
/** Longer answers would fill the memory of the AI. */
const MAX_ANSWER = 40_000

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
export interface McpServer { name: string; url: string; token: string }
export interface McpTool {
  name: string; title: string; description: string; schema: Json
  /** Values that also go into a header, by their place in the input. */
  headers: { name: string; path: string[] }[]
  /** What the server says about it. Nobody checks that. */
  readOnly: boolean
}

/** What a server answered to one request. */
interface Reply { status: number; session: string | null; result?: Json; error?: { code: number; message: string; data?: unknown } }
class RpcError extends Error { code: number; constructor(code: number, message: string) { super(message); this.code = code } }

/** Reads one answer, which comes as JSON or as a stream of events with news before it. */
async function post(s: McpServer, body: Json, headers: Record<string, string>, limits: Limits): Promise<Reply> {
  const res = await open(s.name, s.url, {
    method: 'POST', body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(s.token && { Authorization: 'Bearer ' + s.token }), ...headers },
  }, { max: 4_000_000, ...limits })
  if (res.status === 401 || res.status === 403) { await drop(res.pieces); throw new OutsideError(`${s.name} refused the token`) }
  const reply: Reply = { status: res.status, session: res.headers.get('mcp-session-id') }
  const take = (text: string): boolean => {
    let m: unknown
    try { m = JSON.parse(text) } catch { return false }
    if (!isObject(m) || !('result' in m || 'error' in m)) return false
    // An error may come without a number, if the server could not even read it.
    if (m.id !== body.id && !(isObject(m.error) && (m.id === undefined || m.id === null))) return false
    if (isObject(m.error)) reply.error = { code: Number(m.error.code) || 0, message: String(m.error.message ?? '').slice(0, 2000), data: m.error.data }
    else if (isObject(m.result)) reply.result = m.result
    return true
  }
  const stream = /^text\/event-stream\b/i.test(res.headers.get('content-type') ?? '')
  let text = ''
  for await (const p of res.pieces) {
    text += p
    if (!stream) continue
    const events = text.split(/\r\n\r\n|\n\n|\r\r/)
    text = events.pop()!
    // Some servers leave the stream open after the answer.
    if (events.some(e => take(dataOf(e)))) return reply
  }
  take(stream ? dataOf(text) : text)
  return reply
}
const dataOf = (event: string) => event.split(/\r\n|\r|\n/).flatMap(l => (/^data(?::|$)/.test(l) ? [l.slice(5).replace(/^ /, '')] : [])).join('\n')

/** How a server wants to be spoken to. */
type Way = { version: string; session: string | null }
const ways = new Map<string, Way>()
const keyOf = (s: McpServer) => createHash('sha256').update(s.url + '\n' + s.token).digest('hex')
let count = 0

const modernHeaders = (method: string) => ({ 'MCP-Protocol-Version': MODERN, 'Mcp-Method': method })
const modernMeta = { [META + 'protocolVersion']: MODERN, [META + 'clientInfo']: INFO, [META + 'clientCapabilities']: {} }
const legacyHeaders = (w: Way) => ({ 'MCP-Protocol-Version': w.version, ...(w.session && { 'Mcp-Session-Id': w.session }) })

async function findWay(s: McpServer, limits: Limits): Promise<Way> {
  const known = ways.get(keyOf(s))
  if (known) return known
  const keep = (w: Way) => { if (ways.size >= 500) ways.delete(ways.keys().next().value!); ways.set(keyOf(s), w); return w }
  const strange = () => new OutsideError(`${s.name} did not answer as expected. Check the address`)
  const first = await post(s, { jsonrpc: '2.0', id: ++count, method: 'server/discover', params: { _meta: modernMeta } }, modernHeaders('server/discover'), limits)
  const listed = first.result?.supportedVersions ?? (first.error?.code === UNSUPPORTED_VERSION && isObject(first.error.data) ? first.error.data.supported : undefined)
  if (Array.isArray(listed)) {
    if (listed.includes(MODERN)) return keep({ version: MODERN, session: null })
    if (!LEGACY.some(v => listed.includes(v))) throw new OutsideError(`${s.name} speaks a version of MCP that Topaz does not know`)
  } else if (first.error && isModern(first.error.code)) throw new RpcError(first.error.code, first.error.message)
  if (first.status >= 500) throw new OutsideError(`${s.name} answered with error ${first.status}`)
  const begun = await post(s, { jsonrpc: '2.0', id: ++count, method: 'initialize', params: { protocolVersion: LEGACY[0], capabilities: {}, clientInfo: INFO } }, {}, limits)
  if (!begun.result) throw begun.error && begun.status < 400 ? new RpcError(begun.error.code, begun.error.message) : strange()
  const version = String(begun.result.protocolVersion)
  if (!LEGACY.includes(version)) throw new OutsideError(`${s.name} speaks a version of MCP that Topaz does not know`)
  const session = begun.session && /^[\x21-\x7e]{1,1000}$/.test(begun.session) ? begun.session : null
  const way = { version, session }
  await post(s, { jsonrpc: '2.0', method: 'notifications/initialized' }, legacyHeaders(way), limits)
  return keep(way)
}

async function request(s: McpServer, method: string, params: Json, extra: Record<string, string>, limits: Limits): Promise<Json> {
  for (let again = false; ; again = true) {
    const way = await findWay(s, limits)
    const modern = way.version === MODERN
    const r = await post(s, { jsonrpc: '2.0', id: ++count, method, params: modern ? { ...params, _meta: modernMeta } : params }, modern ? { ...modernHeaders(method), ...extra } : legacyHeaders(way), limits)
    if (r.result) return r.result
    // The session has ended, or the server is another one since its last update. It has not done anything yet in either case.
    const stale = modern ? r.error?.code === UNSUPPORTED_VERSION || (r.status === 400 && !r.error) : (r.status === 404 && way.session !== null) || (r.status === 400 && !again)
    if (stale) { ways.delete(keyOf(s)); if (!again) continue }
    if (r.error) throw new RpcError(r.error.code, r.error.message)
    throw new OutsideError(r.status >= 400 ? `${s.name} answered with error ${r.status}` : `${s.name} did not answer as expected. Check the address`)
  }
}
/** Says goodbye to a server that was removed. Those of the new version keep nothing. */
export async function leave(s: McpServer) {
  const way = ways.get(keyOf(s))
  ways.delete(keyOf(s))
  if (!way?.session) return
  try { const { pieces } = await open(s.name, s.url, { method: 'DELETE', headers: { ...legacyHeaders(way), ...(s.token && { Authorization: 'Bearer ' + s.token }) } }, { timeout: 5000 }); await drop(pieces) } catch { /* it ends by itself */ }
}
/** What went wrong, in words for the user. */
const shown = (s: McpServer) => (e: unknown): never => { throw e instanceof RpcError ? new OutsideError(`${s.name} answered with an error: ${e.message || e.code}`) : e }

// ---- What the tools look like ----

/**
 * Which values have to be repeated in a header. Null if the marks for that are wrong: the protocol wants such a tool to be left out.
 */
export function headersOf(schema: Json): McpTool['headers'] | null {
  const out: McpTool['headers'] = []
  let ok = true
  const look = (node: unknown, path: string[] | null) => {
    if (Array.isArray(node)) { for (const x of node) look(x, null); return }
    if (!isObject(node)) return
    if ('x-mcp-header' in node) {
      const name = node['x-mcp-header']
      if (!path?.length || typeof name !== 'string' || !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name) || !['string', 'integer', 'boolean'].includes(String(node.type)) || out.some(h => h.name.toLowerCase() === name.toLowerCase())) ok = false
      else out.push({ name, path })
    }
    for (const [key, value] of Object.entries(node)) {
      // These hold values, not descriptions of values.
      if (['const', 'enum', 'default', 'examples', 'x-mcp-header'].includes(key)) continue
      if (['properties', 'patternProperties', '$defs', 'definitions', 'dependentSchemas'].includes(key) && isObject(value)) for (const [name, sub] of Object.entries(value)) look(sub, key === 'properties' && path ? [...path, name] : null)
      else look(value, null)
    }
  }
  look(schema, [])
  return ok ? out : null
}
/** A value as it may stand in a header. */
export function headerValue(v: string | number | boolean): string {
  const s = String(v)
  return /^[\x20-\x7e]*$/.test(s) && s === s.trim() && !/^=\?base64\?.*\?=$/.test(s) ? s : `=?base64?${Buffer.from(s, 'utf8').toString('base64')}?=`
}
function toolOf(t: unknown): McpTool | null {
  if (!isObject(t) || typeof t.name !== 'string' || !t.name || t.name.length > 128 || !isObject(t.inputSchema) || t.inputSchema.type !== 'object') return null
  if (JSON.stringify(t.inputSchema).length > MAX_SCHEMA) return null
  const headers = headersOf(t.inputSchema)
  const about = isObject(t.annotations) ? t.annotations : {}
  return headers && {
    name: t.name, title: String(t.title ?? about.title ?? '').trim().slice(0, 100) || t.name, description: typeof t.description === 'string' ? t.description.trim().slice(0, 8000) : '',
    schema: t.inputSchema, headers, readOnly: about.readOnlyHint === true,
  }
}
/** All tools of a server. `skipped` counts those that nobody could use, because their description is broken. */
export async function mcpTools(s: McpServer, limits: Limits = {}): Promise<{ tools: McpTool[]; skipped: number }> {
  const tools = new Map<string, McpTool>()
  let skipped = 0
  let cursor: unknown
  for (let page = 0; page < 20; page++) {
    const r = await request(s, 'tools/list', cursor === undefined ? {} : { cursor }, {}, limits).catch(shown(s))
    if (!Array.isArray(r.tools)) throw new OutsideError(`${s.name} did not answer as expected. Check the address`)
    for (const raw of r.tools) {
      const tool = toolOf(raw)
      if (!tool || tools.size >= MANY) skipped++
      else tools.set(tool.name, tool)
    }
    cursor = r.nextCursor
    if (typeof cursor !== 'string' || !cursor) break
  }
  return { tools: [...tools.values()], skipped }
}

// ---- Using them ----

const valueAt = (input: Json, path: string[]) => path.reduce<unknown>((v, k) => (isObject(v) && Object.hasOwn(v, k) ? v[k] : undefined), input)
/** Everything in an answer that can be read. */
export function answerOf(r: Json): string {
  const parts = (Array.isArray(r.content) ? r.content : []).filter(isObject).flatMap(c => {
    if (c.type === 'text') return [String(c.text ?? '')]
    if (c.type === 'resource' && isObject(c.resource)) return [typeof c.resource.text === 'string' ? c.resource.text : `[A file that cannot be shown: ${String(c.resource.uri)}]`]
    if (c.type === 'resource_link') return [`[${String(c.title ?? c.name)}: ${String(c.uri)}]`]
    return [`[Something that cannot be shown: ${String(c.mimeType ?? c.type)}]`]
  })
  const text = parts.length || r.structuredContent === undefined ? parts.join('\n\n') : JSON.stringify(r.structuredContent, null, 2)
  return text.length > MAX_ANSWER ? `${text.slice(0, MAX_ANSWER)}\n[The answer was longer. The rest is left out.]` : text
}
export async function useMcpTool(s: McpServer, tool: McpTool, input: Json, limits: Limits = {}): Promise<{ text: string; failed: boolean }> {
  const call = (t: McpTool) => request(s, 'tools/call', { name: t.name, arguments: input }, {
    'Mcp-Name': headerValue(t.name),
    ...Object.fromEntries(t.headers.flatMap(h => { const v = valueAt(input, h.path); return ['string', 'number', 'boolean'].includes(typeof v) ? [['Mcp-Param-' + h.name, headerValue(v as string)]] : [] })),
  }, { timeout: 55_000, ...limits })
  const r = await call(tool).catch(async e => {
    if (!(e instanceof RpcError) || e.code !== HEADER_MISMATCH) throw e
    // The server wants other headers than when it was connected. Refuse if the tool itself changed.
    const now = (await mcpTools(s, limits)).tools.find(t => t.name === tool.name)
    if (!now || now.title !== tool.title || now.description !== tool.description || now.readOnly !== tool.readOnly) {
      throw new OutsideError(`${s.name} changed this tool. Refresh it in settings before using it again`)
    }
    return call(now)
  }).catch(shown(s))
  if (r.resultType !== undefined && r.resultType !== 'complete') throw new OutsideError(`${s.name} asks for something that Topaz cannot answer`)
  return { text: answerOf(r), failed: r.isError === true }
}
