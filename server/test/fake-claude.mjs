#!/usr/bin/env node
// Stands for Claude Code in the tests. It writes down how it was started, and answers in the same form.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
const args = process.argv.slice(2)
const home = process.env.HOME
// The check of the desktop app has no plan.
const planned = existsSync(join(home, 'plan.json'))
const plan = planned ? JSON.parse(readFileSync(join(home, 'plan.json'), 'utf8')) : { pieces: ['Hello from ', 'the stand-in.'] }
const say = o => process.stdout.write(JSON.stringify(o) + '\n')
if (args[0] === 'auth') { say({ loggedIn: plan.loggedIn !== false, email: 'anna@example.com' }); process.exit(plan.loggedIn === false ? 1 : 0) }
if (plan.stderr) { process.stderr.write(plan.stderr); process.exit(1) }
// As the real one, it takes one message per line, and asks in between.
const waiting = new Map()
let begin
const begun = new Promise(done => { begin = done })
let system, hooks
createInterface({ input: process.stdin }).on('line', line => {
  const m = JSON.parse(line)
  if (m.request?.subtype === 'initialize') { system = m.request.systemPrompt.join(''); hooks = m.request.hooks; say({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: {} } }) }
  else if (m.request?.subtype === 'interrupt') { if (planned) writeFileSync(join(home, 'interrupted'), ''); if (plan.stubborn) process.exit(0) }
  else if (m.type === 'control_response') waiting.get(m.response.request_id)(m.response)
  else if (m.type === 'user') begin(m)
})
// A program of another user does not end when it is told to.
if (plan.stubborn) process.on('SIGTERM', () => {})
const { message: { content }, client_composed } = await begun
if (!client_composed) throw new Error('would put files into the question')
if (planned) writeFileSync(join(home, 'started.json'), JSON.stringify({ args, env: process.env, cwd: process.cwd(), system, content, pid: process.pid }))
let asked = 0
const request = r => new Promise(done => { const request_id = 'r' + ++asked; waiting.set(request_id, done); say({ type: 'control_request', request_id, request: r }) })
// Asks for the tools of Topaz, as the real one does.
let tools = []
if (args.includes('--mcp-config')) {
  if (JSON.parse(args[args.indexOf('--mcp-config') + 1]).mcpServers.topaz.type !== 'sdk') throw new Error('not direct')
  const ask = async (method, id, params) => (await request({ subtype: 'mcp_message', server_name: 'topaz', message: { jsonrpc: '2.0', id, method, params } })).response.mcp_response
  if ((await ask('initialize', 1, { protocolVersion: '2025-06-18' })).result.protocolVersion !== '2025-06-18') throw new Error('no version')
  await ask('notifications/initialized')
  tools = plan.noTools ? [] : (await ask('tools/list', 2)).result.tools
}
const use = async a => (await request({ subtype: 'can_use_tool', ...a })).response
const session = '11111111-2222-4333-8444-555555555555'
say({ type: 'system', subtype: 'init', session_id: session, cwd: plan.cwd ?? process.cwd(), tools: tools.map(t => 'mcp__topaz__' + t.name) })
// The full mode: it asks before it writes, and before each command.
if (args.includes('--permission-prompt-tool')) {
  const answers = []
  if (content === 'Later') await new Promise(done => setTimeout(done, 1500))
  for (const [i, a] of (plan.asks ?? [{ tool_name: 'Write', input: { file_path: join(process.cwd(), 'By Claude.md'), content: 'MADEBYCLAUDE' } }, { tool_name: 'Bash', input: { command: 'echo not this' } }]).entries()) {
    say({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't' + i, name: a.tool_name, input: a.input }] } })
    // In the auto mode it asks nobody, but Topaz hears of it before.
    const answer = !args.includes('auto') ? await use(a) : hooks.PreToolUse[0].matcher.split('|').includes(a.tool_name)
      && (await request({ subtype: 'hook_callback', callback_id: hooks.PreToolUse[0].hookCallbackIds[0], input: { tool_name: a.tool_name, tool_input: a.input } })).response.hookSpecificOutput?.permissionDecision === 'deny' ? { behavior: 'deny' } : { behavior: 'allow' }
    answers.push(answer)
    if (answer.behavior === 'allow' && a.tool_name === 'Write') writeFileSync(a.input.file_path, a.input.content)
    say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't' + i, is_error: answer.behavior !== 'allow', content: '' }] } })
  }
  if (planned) writeFileSync(join(home, 'answers.json'), JSON.stringify(answers))
}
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
