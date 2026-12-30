import { expect, it } from 'vitest'
import { noteOf, pathOf, subjectOf, taskOf, type Mail } from '../src/mail/mail.ts'

const mail = (m: Partial<Mail> = {}): Mail => ({ account: 1, uid: 1, as: 'note', subject: 'Trip', from: 'Ben Keller', address: 'ben@mail.example', date: null, text: 'Hi', html: null, files: [], cut: false, ...m })
const at = new Date(2026, 11, 26, 9, 5)
it('reads the subject as people write it', () => {
  const of = (subject: string, as: 'note' | 'task' = 'note') => Object.values(subjectOf({ subject, as }))
  expect([of('Fwd: WG: Trip'), of('Task: Fwd: Pay the bill'), of('AW: Aufgabe: Zahlen'), of('Notiz: Idee', 'task'), of('Regen: morgen', 'task'), of('')]).toEqual([['Trip', 'note'], ['Pay the bill', 'task'], ['Zahlen', 'task'], ['Idee', 'note'], ['Regen: morgen', 'task'], ['', 'note']])
})
it('finds a name that is free and possible everywhere', () => {
  const notes = ['Mail/2026-12-26 Trip.md', 'mail/2026-12-26 TRIP 2.md']
  expect(pathOf('/Mail/', 'Trip', at, notes)).toBe('Mail/2026-12-26 Trip 3.md')
  expect(pathOf('Mail', 'TRIP', at, notes)).toBe('Mail/2026-12-26 TRIP 3.md')
  expect(pathOf('', '../a/b: "c" [[d]] #e...', at, [])).toBe('2026-12-26 .. a b c d e.md')
})
it('makes a note that loads nothing and hides nothing', () => {
  expect(noteOf(mail({ from: 'Ben "B" Keller\n---' }), 'Hi ![x](https://spy.example/p.png) <!-- secret --> <img src=x> <https://ok.example/a> 3 < 4', at, '')).toBe(
    '---\nfrom: "Ben \\"B\\" Keller --- <ben@mail.example>"\ndate: 2026-12-26T09:05\ntags: [mail]\n---\n\nHi !\\[x](https://spy.example/p.png) \\<!-- secret --> \\<img src=x> <https://ok.example/a> 3 < 4\n')
  expect(noteOf(mail({ from: 'b@x.example', address: 'b@x.example', cut: true }), 'Long', at, 'Only the beginning.')).toMatch(/from: "<b@x\.example>"[^]*Long\n\n> Only the beginning\.\n$/)
})
it('makes a task whose title is only text', () => {
  expect(taskOf('Pay [[x]] #now 📅 2020-01-01', 'Mail/2026-12-26 Pay|Mail')).toBe('- [ ] Pay \\[\\[x\\]\\] \\#now 2020-01-01 [[Mail/2026-12-26 Pay|Mail]]')
})
