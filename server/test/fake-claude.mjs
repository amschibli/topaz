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
say({ type: 'system', subtype: 'init', tools: [] })
for (const text of plan.pieces ?? []) say({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } })
if (plan.hang) await new Promise(() => setInterval(() => {}, 1000))
if (plan.error) say({ type: 'assistant', error: plan.error, message: { content: [] } })
say({ type: 'result', subtype: 'success', is_error: !!plan.error, result: plan.said ?? '', stop_reason: plan.stop ?? 'end_turn' })
process.exit(plan.error ? 1 : 0)
