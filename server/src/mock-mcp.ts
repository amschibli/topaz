/** A made-up server with tools for the AI, for tests and development. It checks requests as strictly as the protocol asks for. */
import type { IncomingHttpHeaders } from 'node:http'

const META = 'io.modelcontextprotocol/'
export interface McpAnswer { status: number; headers?: Record<string, string>; /** Written as they are, as JSON or as events. */ json?: unknown; events?: string[]; /** Leaves the stream open after the events. */ open?: boolean }

export class MockMcp {
  /** The new version of the protocol, the ones before it, or both. */
  era: 'modern' | 'legacy' | 'both' = 'both'
  /** Answers as a stream of events. */
  stream = false
  calls: { name: string; input: any; headers: IncomingHttpHeaders }[] = []
  methods: string[] = []
  sessions = new Set<string>()
  tools: Record<string, any>[] = [
    { name: 'check_host', title: 'Check a host', description: 'Says whether a host answers. Use it when the user asks about the state of a server.', inputSchema: { type: 'object', properties: { host: { type: 'string', description: 'Name of the host', 'x-mcp-header': 'Host' }, port: { type: 'integer' } }, required: ['host'] }, annotations: { readOnlyHint: true } },
    { name: 'restart.service', description: 'Restarts a service.', inputSchema: { type: 'object', properties: { service: { type: 'string' } }, required: ['service'] }, annotations: { destructiveHint: true } },
  ]

  handle(method: string, headers: IncomingHttpHeaders, body: any): McpAnswer {
    if (method === 'DELETE') { this.sessions.delete(String(headers['mcp-session-id'])); return { status: 200, json: {} } }
    if (method !== 'POST') return { status: 405, json: { error: 'POST only' } }
    this.methods.push(body.method)
    const fail = (status: number, code: number, message: string, data?: unknown): McpAnswer => ({ status, json: { jsonrpc: '2.0', id: body.id, error: { code, message, data } } })
    const answer = (result: object): McpAnswer => {
      const json = { jsonrpc: '2.0', id: body.id, result }
      if (!this.stream) return { status: 200, json }
      return { status: 200, open: true, events: [': still there\r\n\r\n', 'event: message\r\ndata: {"jsonrpc":"2.0","method":"notifications/message","params":{"data":"working"}}\r\n\r\n', `event: message\r\ndata: ${JSON.stringify(json)}\r\n\r\n`] }
    }
    if (!/application\/json/.test(headers.accept ?? '') || !/text\/event-stream/.test(headers.accept ?? '')) return fail(406, -32000, 'Not Acceptable')
    const meta = body.params?._meta
    const run = () => {
      if (body.method === 'tools/list') {
        const first = body.params?.cursor === undefined
        return answer(this.tools.length > 1 ? { resultType: 'complete', tools: first ? this.tools.slice(0, 1) : this.tools.slice(1), ...(first && { nextCursor: 'more' }) } : { tools: this.tools })
      }
      if (body.method === 'tools/call') {
        const { name, arguments: input } = body.params
        this.calls.push({ name, input, headers })
        if (name === 'check_host') return answer({ resultType: 'complete', content: [{ type: 'text', text: input.host === 'down' ? 'No such host' : `${input.host} answers after 12 ms. Password: hunter2-secret` }, { type: 'image', data: 'x', mimeType: 'image/png' }], isError: input.host === 'down' })
        if (name === 'restart.service') return answer({ content: [], structuredContent: { restarted: input.service } })
        return fail(200, -32602, `Unknown tool: ${name}`)
      }
      return fail(404, -32601, 'Method not found')
    }
    if (this.era !== 'legacy' && meta?.[META + 'protocolVersion']) {
      const version = headers['mcp-protocol-version']
      if (version !== meta[META + 'protocolVersion'] || headers['mcp-method'] !== body.method) return fail(400, -32020, 'Header mismatch')
      if (version !== '2026-07-28') return fail(400, -32022, 'Unsupported protocol version', { supported: ['2026-07-28'], requested: version })
      if (!meta[META + 'clientCapabilities']) return fail(400, -32602, 'Invalid params')
      if (body.method === 'server/discover') return answer({ resultType: 'complete', supportedVersions: this.era === 'both' ? ['2026-07-28', '2025-11-25'] : ['2026-07-28'], capabilities: { tools: {} } })
      if (body.method === 'tools/call') {
        const decode = (v: unknown) => { const m = /^=\?base64\?(.*)\?=$/.exec(String(v)); return m ? Buffer.from(m[1]!, 'base64').toString() : v }
        if (decode(headers['mcp-name']) !== body.params.name) return fail(400, -32020, 'Header mismatch: Mcp-Name')
        const props = this.tools.find(t => t.name === body.params.name)?.inputSchema.properties ?? {}
        for (const [key, p] of Object.entries<any>(props)) {
          const value = body.params.arguments[key]
          if (p['x-mcp-header'] && value !== undefined && decode(headers['mcp-param-' + p['x-mcp-header'].toLowerCase()]) !== String(value)) return fail(400, -32020, `Header mismatch: Mcp-Param-${p['x-mcp-header']}`)
        }
      }
      return run()
    }
    if (this.era === 'modern') return fail(400, -32020, 'Header mismatch: MCP-Protocol-Version is missing')
    if (body.method === 'initialize') {
      const id = `session-${this.methods.length}`
      this.sessions.add(id)
      return { ...answer({ protocolVersion: body.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'mock', version: '1' } }), headers: { 'Mcp-Session-Id': id } }
    }
    const session = headers['mcp-session-id']
    // Not an error that a server of the new version would send.
    if (!session) return fail(400, -32000, 'Bad Request: No valid session ID provided')
    if (!this.sessions.has(String(session))) return fail(404, -32001, 'Session not found')
    if (body.id === undefined) return { status: 202 }
    return run()
  }
}
