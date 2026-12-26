import { expect, it } from 'vitest'
import { findLesson, lessonBefore, lessonPath, lessonText } from '../src/calendar/lessons.ts'
import { LinkIndex } from '../src/links.ts'

const event = { title: ' Maths: 3b ', firstDay: '2026-12-22', allDay: false, start: new Date(2026, 11, 22, 8, 0), end: new Date(2026, 11, 22, 9, 35), location: 'B12', description: '' }
const formats = { dateFormat: 'DD.MM.YYYY', timeFormat: 'HH:mm' }

it('puts each subject into its own folder, with names that every system allows', () => {
  expect(lessonPath('/School/Lessons/', event)).toBe('School/Lessons/Maths- 3b/2026-12-22 Maths- 3b.md')
  expect(lessonPath('', { ...event, title: '' })).toBe('Untitled/2026-12-22 Untitled.md')
})
it('finds the note of this day anywhere, and the one before', () => {
  const paths = ['Lessons/Maths/2026-12-08 Maths.md', 'Old/2026-12-15 maths.md', 'Lessons/Maths/2026-12-22 Maths.md', 'Lessons/Maths/2027-01-05 Maths.md', 'Lessons/Art/2026-12-21 Art.md', '2026-12-20 Maths test.md']
  const maths = { ...event, title: 'Maths' }
  expect(lessonBefore(paths, maths)).toBe('Old/2026-12-15 maths.md')
  expect(lessonBefore(paths, { ...maths, firstDay: '2026-12-08' })).toBeNull()
  expect(findLesson({ notes: new Map(), links: new LinkIndex(paths) }, maths)).toBe('Lessons/Maths/2026-12-22 Maths.md')
  expect(findLesson({ notes: new Map(), links: new LinkIndex(paths) }, { ...maths, firstDay: '2026-12-23' })).toBeNull()
})
it('fills in what the calendar knows', () => {
  expect(lessonText({ ...event, title: 'Maths', description: 'Bring the <b>book</b><br>Page 12' }, 'x.md', '2026-12-15 Maths', null, formats))
    .toBe('---\nsubject: Maths\ndate: 2026-12-22\ntime: 08:00 – 09:35\nplace: B12\n---\n\nLast time: [[2026-12-15 Maths]]\n\n> Bring the book\n> Page 12\n\n')
  expect(lessonText({ ...event, title: 'Trip', allDay: true, location: '' }, 'x.md', null, null, formats)).toBe('---\nsubject: Trip\ndate: 2026-12-22\n---\n\n')
})
it('follows a template, with the day of the lesson', () => {
  const text = lessonText({ ...event, title: 'Maths' }, 'L/2026-12-22 Maths.md', null, '---\nsubject: "{{subject}}"\ntags: lesson\n---\n# {{title}}, {{date}}\n{{previous}}\n## Homework\n', formats)
  expect(text).toMatch(/^---\nsubject: "Maths"\ntags: lesson\ndate: 2026-12-22\ntime: 08:00 – 09:35\nplace: B12\n---\n# 2026-12-22 Maths, 22\.12\.2026\n\n## Homework\n$/)
})
