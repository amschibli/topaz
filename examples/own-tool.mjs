/**
 * A tool of your own for Topaz: says whether a port on a host can be reached. It needs only Node 22 or newer.
 *
 *   TOOL_SECRET=something-long node own-tool.mjs
 *
 * In Topaz, under Settings → Extensions → Add a tool:
 *   Address          http://SERVER:8099/check-port
 *   Secret           something-long
 *   What it asks you Host
 *                    Port = 443
 */
import { createHash, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { connect } from 'node:net'

const HOST = process.env.HOST ?? '127.0.0.1'
const PORT = Number(process.env.PORT ?? 8099)
const SECRET = process.env.TOOL_SECRET
if (!SECRET) { console.error('Set TOOL_SECRET, or everybody in the network could use this.'); process.exit(1) }

/** Each tool gets what Topaz sends, and answers with Markdown. An error is shown to you as well. */
const tools = {
  '/check-port': async ({ input }) => {
    const host = input.Host?.trim()
    const port = Number(input.Port)
    if (!host || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Give a host and a port')
    const start = Date.now()
    const problem = await new Promise(done => {
      const socket = connect({ host, port, timeout: 5000 }, () => { socket.destroy(); done(null) })
      socket.on('timeout', () => { socket.destroy(); done('no answer after 5 seconds') })
      socket.on('error', e => done(e.code ?? e.message))
    })
    return {
      title: `${host}:${port}`,
      text: problem ? `**Not reachable:** ${problem}\n\n- [ ] Find out why ${host}:${port} does not answer` : `**Reachable** after ${Date.now() - start} ms`,
    }
  },
}

const hash = text => createHash('sha256').update(text).digest()
createServer(async (req, res) => {
  const send = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)) }
  try {
    if (!timingSafeEqual(hash(req.headers.authorization ?? ''), hash(`Bearer ${SECRET}`))) return send(401, { error: 'Wrong secret' })
    const tool = Object.hasOwn(tools, req.url) && tools[req.url]
    if (!tool || req.method !== 'POST') return send(404, { error: 'There is no such tool' })
    const chunks = []
    let bytes = 0
    for await (const part of req) {
      bytes += part.length
      if (bytes > 5_000_000) { send(413, { error: 'Too much text' }); req.destroy(); return }
      chunks.push(part)
    }
    send(200, await tool(JSON.parse(Buffer.concat(chunks).toString('utf8'))))
  } catch (e) { send(400, { error: e.message }) }
}).listen(PORT, HOST, () => console.log(`Waiting for Topaz on http://${HOST}:${PORT}`))
