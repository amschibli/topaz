import { describe, expect, it } from 'vitest'
import { goalsIn, objectivesText, resultsOf } from '../src/learn/objectives.ts'
import { hash } from 'node:crypto'
import { missingLessons } from '../src/learn/missing.ts'
import type { Occurrence } from '../src/calendar/events.ts'

describe('learning goals', () => {
  it('are read from lists of every kind', () => {
    expect(goalsIn('Lernziele Biologie:\n\n- Ich kann Osmose erklären.\n* [ ] Ich kenne die *Phasen* der [[Mitose]]\n• Zellen zeichnen\n1. Eins\n2) Zwei\n3.1 Drei\na) Vier\no Fünf\n')).toEqual(['Ich kann Osmose erklären.', 'Ich kenne die *Phasen* der Mitose', 'Zellen zeichnen', 'Eins', 'Zwei', 'Drei', 'Vier', 'Fünf'])
    expect(goalsIn('Explain osmosis\n\nName the phases\nof mitosis\n')).toEqual(['Explain osmosis', 'Name the phases of mitosis'])
    expect(goalsIn('# Goals\nThe exam is on Friday\n- One\n- One\n- 12\n\n')).toEqual(['One'])
    expect(goalsIn('  \n')).toEqual([])
  })
  it('come together again after a PDF file has broken their lines', () => {
    expect(goalsIn('Du kannst\n• erklären, wie die Zell-\natmung funktioniert und wo\nsie stattfindet\n• die Zelle zeichnen\n\nViel Erfolg!')).toEqual(['erklären, wie die Zellatmung funktioniert und wo sie stattfindet', 'die Zelle zeichnen'])
  })
  it('keep what is above them', () => {
    expect(goalsIn('- Cells:\n  - structure\n  - function\n    - of the core\n- Energy')).toEqual(['Cells: structure', 'Cells: function', 'Cells: of the core', 'Energy'])
  })
  const source = (n: number) => ({ path: `N${n}.md`, text: `N${n}\nText`, link: `[[N${n}]]` })
  const results = resultsOf(['Alpha', 'Beta *xy*', 'Gamma', 'Delta', 'Eta'], [{ state: 'covered', missing: 'no', sources: [1, 2] }, { state: 'partly', missing: 'half\nof it', sources: [2, 2] }, { state: 'missing', missing: 'all', sources: [1] }, null, { state: 'covered', missing: '', sources: [] }], [source(1), source(2)])
  it('only count as covered with a place in the notes', () => {
    expect(results.map(r => [r.goal, r.state, r.sources.length])).toEqual([['Alpha', 'covered', 2], ['Beta *xy*', 'partly', 2], ['Gamma', 'missing', 0], ['Delta', 'unknown', 0], ['Eta', 'partly', 0]])
    expect(results[4]!.missing).toMatch(/does not say where/)
  })
  it('become a note that can be compared again', () => {
    const text = objectivesText('Learning goals X', results, { about: 'About', tasks: true })
    expect(text).toBe('# Learning goals X\n\n*About*\n\n## Missing\n\n- [ ] **Gamma** – all\n\n## Partly there\n\n- [ ] **Beta xy** ([[N2]]) – half of it\n- [ ] **Eta** – The AI does not say where it is in your notes.\n\n## Not checked\n\n- **Delta**\n\n## Covered\n\n- **Alpha** ([[N1]], [[N2]])\n')
    expect(goalsIn(text)).toEqual(['Gamma', 'Beta xy', 'Eta', 'Delta', 'Alpha'])
    expect(objectivesText('T', results, { about: 'x', tasks: false })).not.toContain('[ ]')
  })
})

describe('lessons without notes', () => {
  const now = new Date(2026, 11, 26, 18).getTime()
  const at = (title: string, day: number, more: Partial<Occurrence> = {}, calendar = 'school') => ({
    key: hash('md5', title + day), title, file: { calendar, id: 'x', etag: '', ics: '' }, start: new Date(2026, 11, day, 8), end: new Date(2026, 11, day, 9), firstDay: `2026-12-${day}`, lastDay: `2026-12-${day}`, allDay: false, cancelled: false, guests: false, uid: 'u', ...more,
  }) as Occurrence
  const notes = new Map(Object.entries({
    '2026-12-01 Maths.md': '---\nsubject: Maths\n---\n\nSomething about fractions, and how to shorten them.',
    '2026-12-14 Maths.md': '---\nsubject: Maths\n---\n\nSomething about fractions, and how to shorten them.',
    '2026-12-15 Maths.md': '---\nsubject: Maths\n---\n\nLast time: [[2026-12-14 Maths]]\n\n',
    '2026-12-16 Maths.md': '---\nsubject: Maths\n---\n\n![[board.jpg]]\n',
    '2026-12-02 Team.md': '---\nsubject: Team\nparticipants:\n  - Ana\n---\n',
  }).map(([p, text]) => [p, { path: p, text }]))
  const run = (events: Occurrence[], o = {}) => missingLessons(events, notes, { kinds: {}, now, never: '', done: [], find: e => { const p = `${e.firstDay} ${e.title}.md`; return notes.has(p) ? p : null }, ...o }).map(m => m.key + (m.empty ? ' (empty)' : ''))
  it('are those of known subjects, or all in a calendar for lessons', () => {
    const events = [at('Maths', 14), at('Maths', 15), at('Maths', 16), at('Maths', 17), at('Dentist', 17), at('Team', 17), at('Biology', 18)]
    expect(run(events)).toEqual(['2026-12-17 Maths', '2026-12-15 Maths (empty)'])
    expect(run(events, { kinds: { school: 'lesson' } })).toEqual(['2026-12-18 Biology', '2026-12-17 Maths', '2026-12-17 Dentist', '2026-12-17 Team', '2026-12-15 Maths (empty)'])
    expect(run(events, { kinds: { school: 'meeting' } })).toEqual([])
  })
  it('leave out what is no lesson, not over, or needs no notes', () => {
    const lesson = { kinds: { school: 'lesson' } }
    expect(run([at('A', 17, { cancelled: true }), at('B', 17, { allDay: true }), at('C', 17, { uid: 'topaz-study-1' }), at('D', 17, { uid: 'topaz-task-00-1' }), at('E', 27)], lesson)).toEqual([])
    expect(run([at('Sport', 17), at('sport', 18), at('Music', 17), at('Music', 17)], { ...lesson, never: 'Lunch, SPORT ', done: ['2026-12-16 Music'] })).toEqual(['2026-12-17 Music'])
    expect(run([at('Music', 17)], { ...lesson, done: ['2026-12-17 music'] })).toEqual([])
  })
})
