import { expect, it } from 'vitest'
import { questionsOf } from '../src/cards/deck.ts'
import { DEFAULTS as CARDS } from '../src/cards/settings.ts'
import { planReminders, type Wanted } from '../src/reminders/plan.ts'
import { afterQuiet, isHoliday, isNight, isQuietDay, type Quiet } from '../src/reminders/quiet.ts'

const want: Wanted = { remindTime: '07:30', remindEvening: 'off', remindCards: true, remindExams: true, remindTasks: true, remindEvents: true, remindLessons: true, reviewDay: 'off', plans: [], examStart: { day: '', fresh: {} }, ignoreTaskFolders: '', boardTasks: true, myNames: '', quietFrom: '22:00', quietTo: '06:00', quietDays: 'none', holidays: [] }
const plan = (list: Record<string, string>, w: Partial<Wanted> = {}, now = new Date(2026, 11, 25, 6, 0)) => {
  const notes = Object.entries(list).map(([path, text]) => ({ path, text }))
  const questions = questionsOf({ notes: new Map(notes.map(n => [n.path, n])) } as never, CARDS)
  return planReminders(notes, questions, CARDS, { ...want, ...w }, now, 'Templates')
}
const cards = { 'a.md': '#flashcards/net\nQ::A\n<!--SR:!2026-12-20,3,250-->\nR::A\n<!--SR:!2026-12-27,3,250-->\nNew::A\n' }

it('stays quiet when there is nothing to do', () => {
  expect(plan({ 'a.md': '#flashcards\nNew::A\n- [ ] no date' })).toEqual([])
})
it('tells what adds up day by day, for two weeks', () => {
  const list = plan({ ...cards, 'b.md': '- [ ] Old 📅 2026-12-01\n- [ ] Later 📅 2026-12-26\n- [x] Done 📅 2026-12-01', 'c.md': '---\nsr-due: 2026-12-26\n---\n#review' })
  expect(list.length).toBe(14)
  expect(list.slice(0, 3).map(r => r.body)).toEqual(['1 card to repeat\n1 task due', '1 card to repeat\n1 note to read again\n2 tasks due', '2 cards to repeat\n1 note to read again\n2 tasks due'])
  expect(list[0]).toMatchObject({ at: new Date(2026, 11, 25, 7, 30).getTime(), tag: 'daily', url: '#learn' })
  expect(list[13]!.at).toBe(new Date(2027, 0, 7, 7, 30).getTime())
})
it('leaves out what is past or not wanted', () => {
  expect(plan(cards, {}, new Date(2026, 11, 25, 7, 30))[0]!.at).toBe(new Date(2026, 11, 26, 7, 30).getTime())
  expect(plan(cards, { remindCards: false })).toEqual([])
  expect(plan(cards, { remindTime: 'off' })).toEqual([])
  expect(plan({ 'b.md': '- [ ] Old 📅 2026-12-01' })[0]!.url).toBe('#tasks')
})
it('asks once more in the evening while cards are due', () => {
  const list = plan(cards, { remindTime: 'off', remindEvening: '19:00' })
  expect(list[0]).toMatchObject({ tag: 'evening', url: '#review/', body: 'One flashcard is still due today.' })
  expect(list[2]!.body).toBe('2 flashcards are still due today.')
})
it('counts down to exams', () => {
  const plans = [{ name: 'Nets', date: '2026-12-28', deck: 'flashcards/net' }, { name: 'Far', date: '2027-03-01', deck: 'none' }]
  expect(plan(cards, { plans, remindCards: false }).map(r => r.body)).toEqual(['Nets: exam in 3 days, 1 card to learn', 'Nets: exam in 2 days, 1 card to learn', 'Nets: exam tomorrow, 1 card to learn', 'Nets: exam today. Good luck!'])
})

const quiet = (q: Partial<Quiet> = {}): Quiet => ({ quietFrom: '22:00', quietTo: '06:00', quietDays: 'none', holidays: [], ...q })
it('knows nights, weekends and holidays', () => {
  expect(['21:59', '22:00', '00:00', '05:59', '06:00'].map(x => isNight(x, quiet()))).toEqual([false, true, true, true, false])
  expect(isNight('23:00', quiet({ quietFrom: 'off' }))).toBe(false)
  // 2026-12-26 is a Saturday.
  const days = ['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28']
  expect(days.map(d => isQuietDay(d, quiet({ quietDays: 'weekend' })))).toEqual([false, true, true, false])
  expect(days.map(d => isQuietDay(d, quiet({ quietDays: 'sunday' })))).toEqual([false, false, true, false])
  expect(days.map(d => isQuietDay(d, quiet({ holidays: [{ name: 'x', from: '2026-12-25', to: '2026-12-26' }] })))).toEqual([true, true, false, false])
  expect([{ name: '', from: '2026-12-25', to: '2026-12-25' }, { name: '', from: '2026-12-26', to: '2026-12-25' }, { name: '', from: 'x', to: 'y' }].map(isHoliday)).toEqual([true, false, false])
})
it('is silent on quiet days, and puts off or drops what falls into the night', () => {
  const at = (w: Partial<Wanted>) => plan(cards, w).map(r => new Date(r.at)).map(d => `${d.getDate()} ${d.getHours()}:${d.getMinutes()}`)
  expect(at({ quietDays: 'weekend' }).slice(0, 3)).toEqual(['25 7:30', '28 7:30', '29 7:30'])
  expect(at({ holidays: [{ name: '', from: '2026-12-25', to: '2027-01-06' }] })).toEqual(['7 7:30'])
  expect(at({ remindTime: '05:00' })[0]).toBe('26 6:0')
  expect(at({ remindTime: 'off', remindEvening: '22:30' })).toEqual([])
  expect(at({ remindTime: 'off', remindEvening: '22:30', quietFrom: 'off' })[0]).toBe('25 22:30')
})
it('finds the end of a quiet time', () => {
  const d = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m).getTime()
  expect(afterQuiet(d(24, 12), quiet())).toBe(d(24, 12))
  expect(afterQuiet(d(24, 3), quiet())).toBe(d(24, 6))
  expect(afterQuiet(d(24, 23), quiet())).toBe(d(25, 6))
  expect(afterQuiet(d(25, 23), quiet({ quietDays: 'weekend' }))).toBe(d(28, 6))
  expect(afterQuiet(d(26, 12), quiet({ quietFrom: 'off', quietDays: 'weekend' }))).toBe(d(28, 6))
  expect(afterQuiet(d(24, 13), quiet({ quietFrom: '12:00', quietTo: '14:00' }))).toBe(d(24, 14))
})
