import { expect, it } from 'vitest'
import { readNote, readProposal, searchNotes } from '../src/ai/tools.ts'
import { noteFor } from '../src/cards/AskAi.tsx'
import { LinkIndex } from '../src/links.ts'
import { connect } from '../src/meta.ts'
import { findSecrets, HIDDEN, redact } from '../src/secrets.ts'

// All made up. Put together here, so that scanners for leaked keys do not stumble over this file.
const hub = 'gh' + 'p_' + 'aB3'.repeat(12)
const key = ['-----BEGIN OPENSSH ' + 'PRIVATE KEY-----', 'b3BlbnNzaC1rZXktdjEAAAAA', 'QyNTUxOQAAACBmYWtlZmFr', '-----END OPENSSH ' + 'PRIVATE KEY-----'].join('\n')

it.each([
  [`token ${hub} here`, hub], [`a\n${key}\nb`, key],
  ['password: hunter2', 'hunter2'], ['DB_PASSWORD=correcthorse', 'correcthorse'], ['  "apiKey": "abcdef-123",', 'abcdef-123'],
  ['**Passwort:** Geheim!2026', 'Geheim!2026'], ['| Password | Winter#26 |', 'Winter#26'], ["password = 'two words 3'", 'two words 3'],
  ['password: %9sK!x2q', '%9sK!x2q'], ['PASSWORD=ab"c,d;e|f', 'ab"c,d;e|f'], ['pwd: $ecret1!x', '$ecret1!x'],
  ['postgres://app:s3cr3t@db/x', 's3cr3t'], ['curl -s -u admin:s3cr3t https://x', 's3cr3t'], ['sshpass -p s3cr3t ssh x', 's3cr3t'],
  ['PrivateKey = yAnz5TF+lXXJte14tji3zlMNq+hd2rYUIgJBgB3fBmk=', 'yAnz5TF+lXXJte14tji3zlMNq+hd2rYUIgJBgB3fBmk='],
  ['Authorization: Bearer abcdefghij0123456789', 'abcdefghij0123456789'], ['Authorization: bearer abcdefghij0123456789', 'abcdefghij0123456789'],
  ['Authorization: Basic dXNlcjpwYXNzMTIzNA==', 'dXNlcjpwYXNzMTIzNA=='], ['secret: secret_prod_9f8a7b6c', 'secret_prod_9f8a7b6c'],
  ['curl -H "X: Basic dXNlcjpwYXNzMTIzNA=="', 'dXNlcjpwYXNzMTIzNA=='], ['Authorization: Bearer abcdefghijklmnopqrst', 'abcdefghijklmnopqrst'],
  ['token: token-a1b2c3d4e5f6', 'token-a1b2c3d4e5f6'], ['password: password!2026#Prod', 'password!2026#Prod'],
  ['root:$6$saltsalt$abcdefghijklmnopqrstuvwxyz:1', '$6$saltsalt$abcdefghijklmnopqrstuvwxyz'],
])('finds a secret in %j', (text, secret) => {
  expect(findSecrets(text).map(s => text.slice(s.from, s.to))).toEqual([secret])
  expect(redact(text)).toBe(text.replace(secret, () => HIDDEN))
})

it.each([
  'The password is in the safe.', 'Password: ask Anna about it', 'password: ${DB_PASS}', 'PASSWORD=$DB_PASSWORD', 'token: {{ vault_token }}', 'password: <your password>',
  'password: "changeme"', 'What is a token?::A short-lived password', 'token = getToken()', 'Passwort: siehe [[KeePass]]', 'password: [[KeePass#3]]', 'https://example.org:8443/a@b',
  'Basic Authentication is simple.', 'Visual Basic Programmierung', '# Basic Configuration', 'The bearer responsibilities are clear', 'Bearer Authentication-Schemes',
  'const token = process.env.TOKEN', 'password_file: /run/secrets/db', '-----BEGIN PUBLIC KEY-----', 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIJ me', 'password: ' + HIDDEN, 'risk-assessment-for-the-new-server',
])('leaves %j alone', text => { expect(findSecrets(text)).toEqual([]) })

it('hides a secret also where a part begins in it', () => {
  const text = 'x password=correcthorse y'
  expect(redact(text, 15, text.length)).toBe(HIDDEN + ' y')
  expect(redact(text, 0, 15)).toBe('x password=' + HIDDEN)
  expect(redact(text, 23)).toBe(' y')
})

it('is fast on long lines', () => {
  const start = performance.now()
  findSecrets('password'.repeat(20_000) + ' -----BEGIN PRIVATE KEY-----'.repeat(300) + 'curl -u '.repeat(5000) + 'a-'.repeat(50_000))
  expect(performance.now() - start).toBeLessThan(2000)
})

it('the AI never gets a secret from a note', () => {
  const text = `# Box\npassword: hunter2x\n${key}\nport is 22\n`
  const notes = new Map([['Box.md', { path: 'Box.md', text }]])
  const links = new LinkIndex(notes.keys())
  const vault = { notes, links, connections: connect(notes as never, links) } as never
  const all = [readNote(vault, { path: 'Box' }).text, searchNotes(vault, { query: 'password hunter2x b3BlbnNzaC1rZXktdjEAAAAA' }).text, noteFor(text, 0).note, noteFor('long\n'.repeat(8000) + text, 40_000).note]
  for (const s of all) { expect(s).toContain(HIDDEN); expect(s).not.toMatch(/hunter2x|b3Blbn|QyNTUx/) }
  // Neither search_notes nor propose_edit can probe hidden secrets.
  expect(searchNotes(vault, { query: 'hunter2x' }).found).toBe(0)
  expect(() => readProposal(vault, 'propose_edit', { path: 'Box', edits: [{ old_text: 'password: h', new_text: 'password: x' }] })).toThrow(/not in the note/)
  // The marker must not end up in the note.
  expect(() => readProposal(vault, 'propose_edit', { path: 'Box', edits: [{ old_text: `password: ${HIDDEN}`, new_text: 'x' }] })).toThrow(/cannot see/)
  expect(() => readProposal(vault, 'propose_edit', { path: 'Box', edits: [{ old_text: 'port is 22', new_text: HIDDEN }] })).toThrow(/cannot see/)
  expect(() => readProposal(vault, 'propose_note', { path: 'New', content: HIDDEN })).toThrow(/must not/)
})
