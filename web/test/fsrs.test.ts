import { createEmptyCard, fsrs, Rating } from 'ts-fsrs'
import { describe, expect, it } from 'vitest'
import { nextFsrs, readFsrs, usesFsrs, writeFsrs } from '../src/cards/fsrs.ts'
import { parseNote, writeSchedule } from '../src/cards/parse.ts'
import { waitText, type Schedule } from '../src/cards/schedule.ts'
import { DEFAULTS } from '../src/cards/settings.ts'

const S = { ...DEFAULTS, algorithm: 'FSRS' }
const NOW = new Date('2026-12-20T10:00:00.000Z')
const SEG = 'fsrs,2023-09-06T00:10:00.000Z,0,0.4,5.5,1,1,0,1,2023-09-06T00:00:00.000Z'
const cards = (text: string) => parseNote('a.md', text, S).flatMap(q => q.cards)

describe('FSRS', () => {
  it('reads and writes the form of the plugin without changing it', () => {
    for (const seg of [SEG, 'fsrs,2027-01-05T10:00:00.000Z,16,15.69105,3.22,2,1,0,0,-']) expect(writeFsrs(readFsrs(seg, S.startOfDay) as Parameters<typeof writeFsrs>[0])).toBe(seg)
    for (const bad of ['fsrs,1,2', 'fsrs,x', SEG + ',7', SEG.replace(',1,1,0', ',9,1,0'), SEG.replace('2023-09-06T00:10', '2023-99-06T00:10')]) expect(readFsrs(bad, S.startOfDay)).toBeNull()
  })
  it('calculates like the library with the settings of the plugin', () => {
    const lib = fsrs({ request_retention: 0.9, maximum_interval: S.maximumInterval, enable_short_term: true })
    let card = createEmptyCard(NOW)
    let ours: Schedule | null = null
    let now = NOW
    for (const [name, grade] of [['good', Rating.Good], ['good', Rating.Good], ['hard', Rating.Hard], ['again', Rating.Again], ['good', Rating.Good], ['easy', Rating.Easy]] as const) {
      card = lib.next(card, now, grade).card
      // Through the note each time, as it really goes.
      ours = readFsrs(writeFsrs(nextFsrs(name, ours, S, now) as Parameters<typeof writeFsrs>[0]), S.startOfDay)
      expect(ours!.fsrs).toMatchObject({ at: card.due.toISOString(), stability: card.stability, difficulty: card.difficulty, state: card.state, reps: card.reps, lapses: card.lapses })
      expect(ours!.interval).toBe(card.scheduled_days)
      now = card.due
    }
  })
  it('brings a new card back the same day, and says when', () => {
    const next = nextFsrs('good', null, S, NOW)
    expect(next.interval).toBe(0)
    expect(waitText(next, NOW.getTime())).toBe('10 min')
    expect(nextFsrs('easy', null, S, NOW).interval).toBeGreaterThan(3)
  })
  it('goes on from an older schedule instead of starting again', () => {
    const next = nextFsrs('good', { due: '2026-12-20', interval: 30, ease: 250 }, S, NOW)
    expect(next.interval).toBeGreaterThan(30)
    expect(next.fsrs).toMatchObject({ state: 2, lapses: 0 })
    expect(nextFsrs('again', { due: '2026-12-20', interval: 30, ease: 250 }, S, NOW).fsrs!.lapses).toBe(1)
  })
  it('follows the wanted retention and the longest interval', () => {
    const old = { due: '2026-12-20', interval: 30, ease: 250 }
    expect(nextFsrs('good', old, { ...S, fsrsDesiredRetention: 0.95 }, NOW).interval).toBeLessThan(nextFsrs('good', old, S, NOW).interval)
    // The library keeps "good" one day after "hard", also at the limit. The plugin does the same.
    expect(nextFsrs('good', old, { ...S, maximumInterval: 20 }, NOW).interval).toBeLessThanOrEqual(21)
  })
  it('stands next to older schedules in one comment', () => {
    const text = `#flashcards\n\nA:::B\n<!--SR:!2026-01-01,3,250!${SEG},suspended-->\n`
    const [a, b] = cards(text)
    expect([a!.schedule!.fsrs, a!.locked, b!.schedule!.fsrs!.stability, b!.locked]).toEqual([undefined, null, 0.4, 'suspended'])
    const next = nextFsrs('good', a!.schedule, S, NOW)
    const written = writeSchedule(text, parseNote('a.md', text, S)[0]!, 0, next, S)
    expect(written).toContain(`!${SEG},suspended-->`)
    expect(cards(written)[0]!.schedule).toEqual(next)
  })
  it('is used only when chosen', () => {
    expect([usesFsrs(S), usesFsrs(DEFAULTS)]).toEqual([true, false])
  })
})
