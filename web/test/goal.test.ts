import { expect, it } from 'vitest'
import { addUp } from '../src/cards/log.ts'
import { goalOf, secondsFor } from '../src/learn/goal.ts'

const cards = { goalKind: 'cards', goalCards: '20', goalMinutes: '15' } as const
const minutes = { ...cards, goalKind: 'minutes' } as const

it('counts cards, or minutes of cards and focus together', () => {
  expect(goalOf(cards, [12, 3, 600], 25, 5)).toEqual({ kind: 'cards', done: 12, target: 20, reached: false })
  expect(goalOf(cards, [20, 3], 0, 5)!.reached).toBe(true)
  expect(goalOf(minutes, [12, 3, 305], 5, 5)).toEqual({ kind: 'minutes', done: 10, target: 15, reached: false })
  expect(goalOf(minutes, undefined, 25, 5)).toMatchObject({ done: 25, reached: true })
  expect(goalOf({ ...cards, goalKind: 'off' }, [30, 0], 0, 0)).toBeNull()
})
it('is reached when no cards are left, but minutes can always be spent', () => {
  expect(goalOf(cards, undefined, 0, 0)).toMatchObject({ done: 0, reached: true })
  expect(goalOf(minutes, undefined, 0, 0)!.reached).toBe(false)
})
it('does not count breaks as learning', () => expect([secondsFor(0, 4_600), secondsFor(0, 3_600_000), secondsFor(5000, 0)]).toEqual([5, 120, 0]))
it('adds up the time of all devices, also without one', () => {
  expect(addUp({ a: [1, 0] }, { a: [2, 1, 30], b: [1, 1] })).toEqual({ a: [3, 1, 30], b: [1, 1, 0] })
})
