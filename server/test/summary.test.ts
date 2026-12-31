import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { checkObjectives, checkPaper, parseMinutes, parseObjectives, parsePaper, parsePaperChecks, parseSummary, readPaper, writeMinutes, writeSummary } from '../src/ai.ts'
import { MockAi } from '../src/mock-ai.ts'
import { Store } from '../src/store.ts'

describe('exam summary', () => {
  let mock: MockAi
  beforeEach(async () => { mock = new MockAi(); await mock.listen() })
  afterEach(() => mock.close())
  const never = new AbortController().signal
  it('keeps only sources that exist, with every kind of AI', async () => {
    const parts = [{ heading: 'Energy', points: [{ text: 'Plants turn light, water and CO₂ into **glucose**.', sources: [1, 3] }, { text: 'Something the notes do not say.', sources: [] }] }, { heading: 'Gases', points: [{ text: 'Oxygen is released.', sources: [3] }] }]
    for (const provider of ['anthropic', 'openai'] as const) {
      const c = { provider, model: provider === 'anthropic' ? 'claude-opus-5-6' : 'mock-model', apiKey: mock.key, baseUrl: provider === 'anthropic' ? mock.origin : mock.origin + '/v1' }
      expect(await writeSummary(c as never, 'Plants', ['One', 'Two', 'Three'], never)).toEqual(parts)
    }
    const sent = JSON.stringify(mock.requests[0]!.body)
    expect(sent).toContain('<passage id=\\"3\\">\\nThree')
    expect(sent).toContain('about “Plants”')
  })
  it('makes the best of a sloppy answer', () => {
    expect(parseSummary('Sure!\n{"parts":[{"heading":"## A\\n b","points":[{"text":" x ","sources":[2,2,0,"1",1.5]},{"text":""},{"text":"y"}]},{"heading":"empty","points":[]},null]}', 2))
      .toEqual([{ heading: 'A b', points: [{ text: 'x', sources: [2] }, { text: 'y', sources: [] }] }])
    expect(() => parseSummary('no json', 2)).toThrow(/could not be used/)
  })
})

describe('minutes of a meeting', () => {
  let mock: MockAi
  beforeEach(async () => { mock = new MockAi(); await mock.listen() })
  afterEach(() => mock.close())
  it('come from the note, with every kind of AI', async () => {
    for (const provider of ['anthropic', 'openai'] as const) {
      const c = { provider, model: provider === 'anthropic' ? 'claude-opus-5-6' : 'mock-model', apiKey: mock.key, baseUrl: provider === 'anthropic' ? mock.origin : mock.origin + '/v1' }
      expect(await writeMinutes(c as never, 'Team "A" <b>', 'Monday, 2026-12-28', 'We talked.', new AbortController().signal)).toEqual({
        summary: ['The team talked about the move.', 'The old server is slow.'], decisions: ['The move is in March.'], tasks: [{ text: 'Ask for an offer', who: 'Ana', due: '2026-12-28' }, { text: 'Book a van', who: '', due: '' }],
      })
    }
    expect(JSON.stringify(mock.requests[0]!.body)).toContain('<note title=\\"Team A b\\">\\nWe talked.')
  })
  it('make the best of a sloppy answer', () => {
    expect(parseMinutes('Here:\n{"summary":["- a\\n b",3],"tasks":[{"text":"1. c","due":"next week","who":null},{"who":"x"},null,{"text":"d","due":"2027-02-01"}]}')).toEqual({ summary: ['a b'], decisions: [], tasks: [{ text: 'c', who: '', due: '' }, { text: 'd', who: '', due: '2027-02-01' }] })
    expect(() => parseMinutes('{"cards":[]}')).toThrow(/could not be used/)
  })
})

describe('learning goals', () => {
  let mock: MockAi
  beforeEach(async () => { mock = new MockAi(); await mock.listen() })
  afterEach(() => mock.close())
  it('are compared with the notes, with every kind of AI', async () => {
    for (const provider of ['anthropic', 'openai'] as const) {
      const c = { provider, model: provider === 'anthropic' ? 'claude-opus-5-6' : 'mock-model', apiKey: mock.key, baseUrl: provider === 'anthropic' ? mock.origin : mock.origin + '/v1' }
      expect(await checkObjectives(c as never, ['Explain osmosis', 'Name the phases', 'Draw a cell', 'Left out'], ['One', 'Two'], new AbortController().signal)).toEqual([
        { state: 'covered', missing: '', sources: [2] }, { state: 'partly', missing: 'Nothing about part 2.', sources: [2] }, { state: 'missing', missing: 'Nothing about part 3.', sources: [] }, null,
      ])
    }
    expect(JSON.stringify(mock.requests[0]!.body)).toContain('<learning_goal id=\\"2\\">Name the phases</learning_goal>')
  })
  it('make the best of a sloppy answer', () => {
    expect(parseObjectives('Here: {"goals":[{"goal":2,"state":"covered","sources":[1,1,9,"2"]},{"goal":2,"state":"missing"},{"goal":7,"state":"covered"},{"goal":1,"state":"perhaps"},{"goal":3,"state":"missing","missing":" a\\n b "},null]}', 3, 2))
      .toEqual([null, { state: 'covered', missing: '', sources: [1] }, { state: 'missing', missing: 'a b', sources: [] }])
    expect(() => parseObjectives('{"cards":[]}', 1, 1)).toThrow(/could not be used/)
  })
})

describe('old exams', () => {
  let mock: MockAi
  beforeEach(async () => { mock = new MockAi(); await mock.listen() })
  afterEach(() => mock.close())
  const never = new AbortController().signal
  const task = (o = {}) => ({ text: 'Explain', points: 2, solution: '', answer: 'Because', ...o })
  it('are split into tasks and assessed, with every kind of AI', async () => {
    for (const provider of ['anthropic', 'openai'] as const) {
      const c = { provider, model: provider === 'anthropic' ? 'claude-opus-5-6' : 'mock-model', apiKey: mock.key, baseUrl: provider === 'anthropic' ? mock.origin : mock.origin + '/v1' }
      const paper = await readPaper(c as never, [{ name: 'Exam "1" <b>.pdf', text: '1. Explain osmosis.' }], never)
      expect(paper).toMatchObject({ title: 'Biology: Cells', minutes: 45, tasks: [{ number: '1', points: 4 }, { number: '2a', points: 1 }, { number: '2b', points: null }] })
      expect(await checkPaper(c as never, [task({ solution: 'So' }), task(), task()], never)).toEqual([
        { points: 2, good: 'The main idea is right.', missing: '', cards: [] },
        { points: 1, good: 'The main idea is right.', missing: 'Something is missing in task 2.', cards: [{ front: 'Which gas is released?', back: 'Oxygen' }] }, null,
      ])
    }
    expect(JSON.stringify(mock.requests[0]!.body)).toContain('<file name=\\"Exam  1   b .pdf\\">\\n1. Explain osmosis.')
    expect(JSON.stringify(mock.requests[1]!.body)).toContain('<solution>\\nSo\\n</solution>')
  })
  it('make the best of sloppy tasks', () => {
    expect(parsePaper('Here: {"title":" A\\n b ","minutes":"90","tasks":[{"number":1,"text":" x ","points":-1},{"text":""},null,{"number":"2 a","text":"y","points":1.5,"solution":" z "},{"text":"free","points":0}]}'))
      .toEqual({ title: 'A b', minutes: null, tasks: [{ number: '', text: 'x', points: null, solution: '' }, { number: '2 a', text: 'y', points: 1.5, solution: 'z' }, { number: '', text: 'free', points: null, solution: '' }] })
    expect(parsePaper('{"tasks":[]}').tasks).toEqual([])
    expect(() => parsePaper('{"cards":[]}')).toThrow(/could not be used/)
  })
  it('never get more points than there are, and none without an answer', () => {
    const checks = parsePaperChecks('{"checks":[{"task":1,"points":99,"good":"a","missing":"","cards":[{"front":"q","back":""},{"front":"q","back":"a"}]},{"task":1,"points":0},{"task":2,"points":2,"good":"nice","missing":"all"},{"task":3,"points":"2"},{"task":9,"points":1},null]}', [task(), task({ answer: ' \n' }), task()])
    expect(checks).toEqual([{ points: 2, good: 'a', missing: '', cards: [{ front: 'q', back: 'a' }] }, { points: 0, good: '', missing: 'all', cards: [] }, null])
    expect(() => parsePaperChecks('{"tasks":[]}', [task()])).toThrow(/could not be used/)
  })
})

it('finds the oldest version that has a card', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  const s = new Store(dir)
  const { id } = await s.createUser('a', 'b')
  const other = await s.createUser('c', 'd')
  const t0 = 1e12
  const hour = 3_600_000
  ;['Port 1.', 'Port 1.\nPort?::1', 'Port 2.\nPort?::1 <!--SR:!2026-12-30,3,250-->', 'Port 2.\nPort?::1\n\nA\r\n?\r\nB'].forEach((x, i) => s.addVersion(id, 'v', 'N.md', x, 'now', t0 + i * hour))
  expect(s.firstVersionsWith(id, 'v', 'N.md', ['Port?::1', 'A\n?\nB', 'unknown', ''])).toEqual({ texts: ['Port 1.\nPort?::1', 'Port 2.\nPort?::1\n\nA\r\n?\r\nB'], of: [0, 1, null, null] })
  expect(s.firstVersionsWith(other.id, 'v', 'N.md', ['Port?::1'])).toEqual({ texts: [], of: [null] })
  expect(s.firstVersionsWith(id, 'w', 'N.md', ['Port?::1'])).toEqual({ texts: [], of: [null] })
  s.close()
  rmSync(dir, { recursive: true })
})
