import { describe, expect, it } from 'vitest'
import { changeFor, compareNote, outdatedKey, stillRight, tellingWords } from '../src/cards/outdated.ts'
import { parseNote } from '../src/cards/parse.ts'
import { DEFAULTS } from '../src/cards/settings.ts'

const s = DEFAULTS
const note = (body: string, cards = CARDS) => `---\ntags: [flashcards]\n---\n# Server\n\n${body}\n\n${cards}\n`
const CARDS = 'Which port does the web server use?::8080\nWho makes backups?::The nightly job\nIs remote login allowed for root?::Yes'
const BODY = 'The web server listens on port 8080. It runs as nginx.\n\nThe nightly job makes the backups. Remote login is allowed for root.\n\nLogs are in /var/log/nginx.'
function changed(before: string, now: string, cards = CARDS) {
  const [a, b] = [note(before, cards), note(now, cards)]
  const c = compareNote('Server.md', a, b, s)
  return parseNote('Server.md', b, s).flatMap(q => { const x = changeFor(q, c); return x ? [[q.cards[0]!.front.split(' ')[0], x.before, x.after]] : [] })
}

describe('flashcards whose note has changed', () => {
  it('finds the card that a new fact is about, and only that one', () => {
    expect(changed(BODY, BODY.replace('8080', '8443'))).toEqual([['Which', ['The web server listens on port 8080.'], ['The web server listens on port 8443.']]])
    expect(changed(BODY, BODY.replace('nightly', 'hourly'))).toEqual([['Who', ['The nightly job makes the backups.'], ['The hourly job makes the backups.']]])
  })
  it('notices a “not” and text that is gone', () => {
    expect(changed(BODY, BODY.replace('is allowed', 'is not allowed'))).toMatchObject([['Is', ['Remote login is allowed for root.'], ['Remote login is not allowed for root.']]])
    expect(changed(BODY, BODY.replace('The nightly job makes the backups. ', ''))).toEqual([['Who', ['The nightly job makes the backups.'], []]])
  })
  it('says nothing about what changes no fact', () => {
    expect(changed(BODY, BODY)).toEqual([])
    // Other text, new text, another look, another order, a link, a corrected spelling, and line ends of Windows.
    expect(changed(BODY, BODY.replace('/var/log/nginx', '/srv/log'))).toEqual([])
    expect(changed(BODY, BODY + '\n\nThe web server also has a port for tests: 9090.')).toEqual([])
    expect(changed(BODY, BODY.replace('port 8080', '**port 8080**').replace('The nightly job', '- The [[Jobs|nightly job]]'))).toEqual([])
    expect(changed(BODY, BODY.split('\n\n').reverse().join('\n\n'))).toEqual([])
    expect(changed(BODY.replace('nightly', 'nigthly'), BODY)).toEqual([])
    expect(changed(BODY, BODY.replaceAll('\n', '\r\n'))).toEqual([])
  })
  it('leaves out the cards themselves and their schedules', () => {
    const now = CARDS.replace('8080', '8080 <!--SR:!2026-12-30,3,250-->').replace('nightly job', 'night watch')
    const c = compareNote('Server.md', note(BODY), note(BODY, now), s)
    expect(c.hunks).toEqual([])
  })
  it('takes numbers, names and long words, but no filling ones', () => {
    expect([...tellingWords('With the DNS server at 10.0.0.1, which für über gives 42% more?')]).toEqual(['dns', 'server', '10.0.0.1', 'gives', '42'])
  })
  it('remembers what the user has checked, until the note changes again', () => {
    const q = parseNote('Server.md', note(BODY), s)[0]!
    const key = outdatedKey(q, { before: ['a'], after: ['b'] })
    expect(outdatedKey(q, { before: ['older'], after: ['b'] })).toBe(key)
    expect(outdatedKey(q, { before: ['a'], after: ['c'] })).not.toBe(key)
    expect(outdatedKey(q, { before: ['a'], after: [] })).not.toBe(outdatedKey(q, { before: ['x'], after: [] }))
    expect(stillRight(['x', key, 'y'], key)).toEqual(['x', 'y', key])
    expect(stillRight(Array.from({ length: 300 }, (_, i) => String(i)), 'new')).toHaveLength(300)
  })
})
