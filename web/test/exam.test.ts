// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cardOf } from '../src/cards/deck.ts'
import { drawExam, examOf, examOpen, setExam, type Exam } from '../src/cards/exam.ts'
import { parseNote } from '../src/cards/parse.ts'
import { DEFAULTS } from '../src/cards/settings.ts'
import { forgetSettings } from '../src/vaultSettings.ts'

const TEXT = '#flashcards\n\nOne::1\n\nTwo::2\n\nThree::3\n\nFour::4\n\nLeft:::Right\n'
const parse = (text: string) => parseNote('N.md', text, DEFAULTS)
const fronts = (e: Exam | null) => e?.items.map(i => cardOf(i).front)
let n = 0
/** Another start of the app: what is only in memory is gone. */
const restart = async () => { vi.resetModules(); return import('../src/cards/exam.ts') }
afterEach(() => localStorage.clear())

describe('a practice exam', () => {
  it('goes on after a restart, at the same card and with the same mistakes', async () => {
    const db = `db${++n}`
    const items = drawExam(parse(TEXT), '', Infinity, false)
    expect(items).toHaveLength(6)
    setExam(db, { items, at: 3, wrong: [items[1]!] })
    const stored = localStorage.getItem('samidian-exam:' + db)!
    for (const secret of ['Three', 'Left', 'Right']) expect(stored).not.toContain(secret)
    const app = await restart()
    expect(app.examOpen(db)).toBe(true)
    // The notes were read again, so the questions are other objects.
    const e = app.examOf(db, parse(TEXT))!
    expect(fronts(e)).toEqual(items.map(i => cardOf(i).front))
    expect([e.at, e.wrong.map(i => cardOf(i).front)]).toEqual([3, [cardOf(items[1]!).front]])
    expect(e.items).toContain(e.wrong[0])
  })
  it('leaves out cards that are gone, and stays at the right place', async () => {
    const db = `db${++n}`
    const items = parse(TEXT).slice(0, 4).map(q => ({ q, index: 0 }))
    setExam(db, { items, at: 2, wrong: [items[0]!, items[1]!] })
    const changed = parse(TEXT.replace('One::1\n\n', '').replace('Three::3', 'Three, corrected::3'))
    // As long as the app is open, the round stays as it is.
    expect(fronts(examOf(db, changed))).toEqual(['One', 'Two', 'Three', 'Four'])
    const e = (await restart()).examOf(db, changed)!
    expect([fronts(e), e.at, e.wrong.map(i => cardOf(i).front)]).toEqual([['Two', 'Four'], 1, ['Two']])
  })
  it('ends when it is ended, too old, damaged or the notes are gone', async () => {
    const db = `db${++n}`
    const items = drawExam(parse(TEXT), '', Infinity, false)
    const start = () => setExam(db, { items, at: 0, wrong: [] })
    expect([examOpen(db), examOf(db, parse(TEXT))]).toEqual([false, null])
    start()
    setExam(db, null)
    expect([examOpen(db), examOf(db, parse(TEXT))]).toEqual([false, null])
    start()
    // All answered: the result is still shown, but there is nothing to continue.
    setExam(db, { items, at: items.length, wrong: [] })
    expect([examOpen(db), examOf(db, parse(TEXT))?.at]).toEqual([false, items.length])
    start()
    const app = await restart()
    expect(app.examOf(db, parse(TEXT), Date.now() + 31 * 86_400_000)).toBeNull()
    expect(app.examOf(db, [])).toBeNull()
    for (const bad of ['{', '1', '{"items":1}', '{"saved":9e15,"items":[[1]],"wrong":[7],"at":0}']) {
      localStorage.setItem('samidian-exam:' + db, bad)
      expect(app.examOf(db, parse(TEXT)), bad).toBeNull()
    }
    start()
    forgetSettings(db)
    expect((await restart()).examOpen(db)).toBe(false)
  })
})
