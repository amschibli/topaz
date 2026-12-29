#!/usr/bin/env node
// Stands for Claude Code in the tests. It writes down how it was started, and answers in the same form.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const args = process.argv.slice(2)
const home = process.env.HOME
// The check of the desktop app has no plan.
const planned = existsSync(join(home, 'plan.json'))
const plan = planned ? JSON.parse(readFileSync(join(home, 'plan.json'), 'utf8')) : { pieces: ['Hello from ', 'the stand-in.'] }
const say = o => process.stdout.write(JSON.stringify(o) + '\n')
if (args[0] === 'auth') { say({ loggedIn: plan.loggedIn !== false, email: 'anna@example.com' }); process.exit(plan.loggedIn === false ? 1 : 0) }
if (plan.stderr) { process.stderr.write(plan.stderr); process.exit(1) }
let input = ''
for await (const s of process.stdin) input += s
const file = args[args.indexOf('--system-prompt-file') + 1]
if (planned) writeFileSync(join(home, 'started.json'), JSON.stringify({ args, env: process.env, cwd: process.cwd(), system: readFileSync(file, 'utf8'), content: JSON.parse(input).message.content, pid: process.pid }))
// Asks for the tools of Topaz over MCP, as the real one does.
let tools = []
if (args.includes('--mcp-config')) {
  const { url, headers } = JSON.parse(readFileSync(args[args.indexOf('--mcp-config') + 1], 'utf8')).mcpServers.topaz
  const ask = (method, id, more = {}) => fetch(url, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', ...more }, body: JSON.stringify({ jsonrpc: '2.0', id, method, params: { protocolVersion: '2025-06-18' } }) })
  if ((await ask('tools/list', 1, { Authorization: 'Bearer wrong' })).status !== 401) throw new Error('open to everybody')
  if ((await (await ask('initialize', 1)).json()).result.protocolVersion !== '2025-06-18') throw new Error('no version')
  if ((await ask('notifications/initialized')).status !== 202) throw new Error('not accepted')
  tools = plan.noTools ? [] : (await (await ask('tools/list', 2)).json()).result.tools
}
say({ type: 'system', subtype: 'init', tools: tools.map(t => 'mcp__topaz__' + t.name) })
for (const text of plan.pieces ?? []) say({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } })
for (const [index, [name, ...json]] of (plan.calls ?? []).entries()) {
  if (!tools.some(t => t.name === name)) throw new Error('no tool ' + name)
  say({ type: 'stream_event', event: { type: 'content_block_start', index, content_block: { type: 'tool_use', id: 'toolu_' + index, name: 'mcp__topaz__' + name, input: {} } } })
  for (const partial_json of json) say({ type: 'stream_event', event: { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json } } })
}
if (plan.calls) { say({ type: 'stream_event', event: { type: 'message_stop' } }); await new Promise(() => setInterval(() => {}, 1000)) }
if (plan.hang) await new Promise(() => setInterval(() => {}, 1000))
if (plan.error) say({ type: 'assistant', error: plan.error, message: { content: [] } })
say({ type: 'result', subtype: 'success', is_error: !!plan.error, result: plan.said ?? '', stop_reason: plan.stop ?? 'end_turn' })
process.exit(plan.error ? 1 : 0)
