import { describe, expect, it } from 'vitest'
import { byPerson, isMe, namesText, personOf, tagFor, withoutPerson } from '../src/tasks/people.ts'
import { openTasks, participantsOf, tasksOf } from '../src/tasks/tasks.ts'
import { withMinutes } from '../src/recording/minutes.ts'
import { planReminders } from '../src/reminders/plan.ts'

const people = ['Ana Example', 'Ben Ott', 'carla.meier@example.com', 'Sam Muster']
const name = (text: string, p = people) => personOf(text, p)?.name
describe('whose task it is', () => {
  it('takes names only from those who were there', () => {
    expect(name('Ana: Ask for an offer')).toBe('Ana Example')
    expect(name('**Ben Ott:** Book a van')).toBe('Ben Ott')
    expect(name('@ana: x')).toBe('Ana Example')
    expect(name('[[Ben Ott|Ben]]: x')).toBe('Ben Ott')
    expect(name('Carla: x')).toBe('Carla')
    expect(name('Ana and Ben: x')).toBe('Ana Example, Ben Ott')
    expect(name('Ana/Ben Ott: x')).toBe('Ana Example, Ben Ott')
    for (const text of ['Maths: page 12', 'Buy bread', 'See https://ana.example', 'Ana', 'Ana and Maths: x', 'Call Ana: now', '10:30 Ana']) expect(name(text), text).toBeUndefined()
    expect(name('Ana: x', [])).toBeUndefined()
    // Two of the same name: nobody knows which one.
    expect(name('Ana: x', ['Ana Example', 'Ana Muster'])).toBe('Ana')
  })
  it('knows the tag in both languages, with and without a name', () => {
    expect(personOf('Parcel #waiting', [])).toEqual({ name: '', tagged: true })
    expect(personOf('Parcel #warten/Ana-Example', [])).toEqual({ name: 'Ana Example', tagged: true })
    expect(personOf('Print shop: flyers #Waiting', [])).toEqual({ name: 'Print shop', tagged: true })
    expect(personOf('Ana: x #waiting', people)).toEqual({ name: 'Ana Example', tagged: true })
    for (const text of ['#waitingroom', 'x#waiting', '#waiting-list']) expect(personOf(text, []), text).toBeNull()
  })
  it('knows the user under every name', () => {
    expect(isMe('Sam', ['Sam Muster'])).toBe(true)
    expect(isMe('Sam Muster', ['sam'])).toBe(true)
    expect(isMe('Ana Example, Sam Muster', ['Sam'])).toBe(true)
    expect(isMe('Ich', [])).toBe(true)
    expect(isMe('Samuel', ['Sam'])).toBe(false)
    expect(isMe('', ['Sam'])).toBe(false)
  })
  it('puts one person together', () => {
    const who = (n: string) => ({ who: { name: n, tagged: false } })
    expect(byPerson([who(''), who('Ben'), who('Ana'), who('Ana Example'), who('ben')]).map(p => [p.name, p.tasks.length])).toEqual([['Ana Example', 2], ['Ben', 2], ['', 1]])
    expect(byPerson([who('Ana'), who('Ana Example'), who('Ana Muster')]).length).toBe(3)
    expect(namesText(['a', '', 'c', 'd'])).toBe('a, someone, c, …')
    expect(withoutPerson('**Ana:** Ask for [[Offer]] #waiting', { name: 'Ana Example', tagged: true })).toBe('Ask for Offer')
    expect(withoutPerson('Maths: x #waiting/Ana', { name: 'Ana', tagged: true })).toBe('Maths: x')
  })
})
const note = { path: 'Meetings/Team.md', text: '---\nparticipants:\n  - Ana Example\n  - Sam Muster\n---\n- [ ] Ana: offer 📅 2026-01-05\n- [ ] Sam: van 📅 2026-01-05\n- [ ] Water plants 📅 2026-01-05\n- [ ] Parcel #waiting\n- [x] Ana: old\n' }
describe('tasks of others', () => {
  const list = (me: string, o = {}) => { const g = openTasks([note], '2026-01-05', '', { me, ...o }); return [g.today, g.none, g.waiting].map(l => l.map(x => x.text)) }
  it('are only taken out once the user has said who they are', () => {
    expect(participantsOf(note.text)).toEqual(['Ana Example', 'Sam Muster'])
    expect(participantsOf('---\nparticipants: Ana, Ben\n---\n')).toEqual(['Ana', 'Ben'])
    expect(participantsOf('participants: in the text')).toEqual([])
    // Otherwise the own tasks could disappear from the list without a word.
    expect(list('')).toEqual([['Ana: offer', 'Sam: van', 'Water plants'], [], ['Parcel #waiting']])
    // "None of them is me".
    expect(list('me')[2]).toEqual(['Ana: offer', 'Sam: van', 'Parcel #waiting'])
    expect(list('Sam')).toEqual([['Sam: van', 'Water plants'], [], ['Ana: offer', 'Parcel #waiting']])
    // What one waits for often has no date.
    expect(list('Sam', { undated: false })[2]).toEqual(['Ana: offer', 'Parcel #waiting'])
    expect(tasksOf(note)[0]!.who).toEqual({ name: 'Ana Example', tagged: false })
  })
  it('come up on the day they are due', () => {
    const want = { remindTime: '07:30', remindEvening: 'off', remindCards: true, remindExams: true, remindTasks: true, remindEvents: true, remindLessons: true, reviewDay: 'off', plans: [], examStart: { day: '', fresh: {} }, ignoreTaskFolders: '', boardTasks: true, myNames: 'Sam', quietFrom: '22:00', quietTo: '06:00', quietDays: 'none', holidays: [] } as const
    const body = planReminders([note], [], null, want as never, new Date(2026, 0, 4, 9))[0]!.body
    expect(body).toBe('2 tasks due\nDue from others: Ana Example')
  })
  it('get the tag in minutes if the person was not there', () => {
    expect(tagFor('Ana', ['Ana Example'], 'Sam')).toBe('')
    expect(tagFor('Dora', ['Ana Example'], 'Sam')).toBe(' #waiting')
    expect(tagFor('Sam', ['Ana Example'], 'Sam')).toBe('')
    expect(tagFor('Dora', ['Ana Example'], '')).toBe('')
    const m = { summary: [], decisions: [], tasks: [{ text: 'Paint', who: 'Dora', due: '2026-02-01' }] }
    const next = withMinutes(note.text, m, 'Sam')
    expect(next).toContain('- [ ] Dora: Paint #waiting 📅 2026-02-01')
    expect(openTasks([{ path: 'a.md', text: next }], '2026-01-05', '', { me: 'Sam' }).waiting.map(x => x.who!.name)).toEqual(['Ana Example', 'Dora', ''])
  })
})
