import { expect, it } from 'vitest'
import { withMinutes } from '../src/recording/minutes.ts'
import { decisionsIn, doneTasks, reviewText, type ReviewData } from '../src/learn/review.ts'
import { toRepeat } from '../src/learn/LessonsToday.tsx'

const m = { summary: ['The old server is slow.'], decisions: ['The move is in March.'], tasks: [{ text: 'Ask for an offer', who: 'Ana', due: '2027-01-10' }, { text: 'Book a van', who: '', due: '' }] }
it('puts minutes under the headings of the note', () => {
  const note = '---\nsubject: Team\nparticipants:\n  - Ana\n---\n\n## Agenda\n\n- \n\n## Notes\n\nTalked a lot\n\n## Decisions\n\n- \n\n## Tasks\n\n- [ ] Old one\n- [ ] \n'
  expect(withMinutes(note, m)).toBe('---\nsubject: Team\nparticipants:\n  - Ana\n---\n\n## Summary\n\n- The old server is slow.\n\n## Agenda\n\n- \n\n## Notes\n\nTalked a lot\n\n## Decisions\n\n- The move is in March.\n\n## Tasks\n\n- [ ] Old one\n- [ ] Ana: Ask for an offer 📅 2027-01-10\n- [ ] Book a van\n')
})
it('makes headings that are missing, and finds German ones', () => {
  expect(withMinutes('# Talk\n\nText\n', m)).toBe('# Talk\n\nText\n\n## Summary\n\n- The old server is slow.\n\n## Decisions\n\n- The move is in March.\n\n## Tasks\n\n- [ ] Ana: Ask for an offer 📅 2027-01-10\n- [ ] Book a van\n')
  const german = withMinutes('## Beschlüsse\r\n\r\nWir bleiben.\r\n\r\n## Pendenzen\r\n', { ...m, summary: [] })
  expect(german).toBe('## Beschlüsse\r\n\r\nWir bleiben.\r\n\r\n- The move is in March.\r\n\r\n## Pendenzen\r\n\r\n- [ ] Ana: Ask for an offer 📅 2027-01-10\r\n- [ ] Book a van\r\n')
  // A heading in code is none.
  expect(withMinutes('```\n## Decisions\n```\n', { ...m, summary: [], tasks: [] })).toBe('```\n## Decisions\n```\n\n## Decisions\n\n- The move is in March.\n')
  expect(withMinutes('Text\n', { summary: [], decisions: [], tasks: [] })).toBe('Text\n')
})

it('finds what was done and decided', () => {
  const notes = [{ path: 'a.md', text: '- [x] A ✅ 2026-12-22\n- [x] No date\n- [-] Moved ✅ 2026-12-22\n- [x] Early ✅ 2026-12-20\n- [x] B [completion:: 2026-12-21]' }, { path: 'Templates/t.md', text: '- [x] T ✅ 2026-12-22' }]
  expect(doneTasks(notes, p => p.startsWith('Templates/'), '2026-12-21', '2026-12-27').map(x => x.raw.slice(6, 7))).toEqual(['B', 'A'])
  expect(decisionsIn('# M\n- no\n## Decisions\n\n- One\n### Money\n1. Two\n- \n## Tasks\n- [ ] no\n')).toEqual(['One', 'Two'])
})
const data: ReviewData = {
  first: '2026-12-21', today: '2026-12-26', week: 52, skip: () => false, counts: { '2026-12-22': [12, 2], '2026-12-20': [99, 0] }, plans: [{ name: 'Biology', date: '2026-12-30', deck: '' }], expiries: [],
  notes: [{ path: 'Meetings/Team/2026-12-22 Team.md', text: '---\nsubject: Team\nparticipants:\n  - Ana\n---\n\n## Decisions\n\n- We move.\n' }, { path: 'To do.md', text: '- [x] Paid ✅ 2026-12-23' }],
  tasks: { overdue: [], today: [], later: [], none: [], waiting: [] },
  days: [{ day: '2026-12-21', path: 'Daily/x.md', minutes: 25, topics: [['Maths', 25]], learned: ['Lines are thin'] }, { day: '2026-12-14', path: 'Daily/y.md', minutes: 99, topics: [], learned: ['Too old'] }],
  events: [{ day: '2026-12-29', time: '14:30', title: 'Dentist' }, { day: '2026-12-26', time: '10:00', title: 'Too early' }], link: p => `[[${p.split('/').at(-1)!.replace('.md', '')}]]`,
}
it('sums up a week without tasks to tick', () => {
  const text = reviewText(data)
  expect(text).toMatch(/^# Week 52\n\n\*\S.*2026.*\*\n\n## Done\n\n- Paid – \[\[To do\]\]\n\n## Learned\n\n- Lines are thin – \[\[x\]\]\n- 12 cards answered\n- 25 min focus: Maths 25 min\n\n## Lessons and meetings\n\n- \[\[2026-12-22 Team\]\]\n\n## Decisions\n\n- We move\. – \[\[2026-12-22 Team\]\]\n\n## Still open\n\nNothing is left over\.\n\n## Next week\n\n/)
  expect(text).toMatch(/: 14:30 Dentist\n- .*: Exam: Biology\n\n## My thoughts\n/)
  expect(text).not.toMatch(/Too|- \[.\] |#learned/)
  expect(reviewText({ ...data, events: null, plans: [] })).toContain('The calendar could not be loaded.')
})
it('asks about lessons once the last one is over', () => {
  const lesson = (subject: string, until: string, written = true, kind: 'lesson' | 'meeting' = 'lesson') => ({ path: subject + '.md', subject, kind, until, written })
  const list = [lesson('Maths', '09:45'), lesson('Physics', '11:30', false), lesson('Team', '18:00', true, 'meeting')]
  expect(toRepeat(list, '11:00')).toEqual([])
  expect(toRepeat(list, '11:31').map(n => n.subject)).toEqual(['Maths'])
})
