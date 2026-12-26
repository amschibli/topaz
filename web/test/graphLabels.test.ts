import { expect, it } from 'vitest'
import { placeLabels, wrapLabel, type Dot, type Wish } from '../src/graphLabels.ts'

const measure = (s: string) => [...s].length * 10
it('breaks long names into lines instead of squeezing them', () => {
  expect(wrapLabel('Short', 100, 2, measure)).toEqual({ lines: ['Short'], width: 50 })
  expect(wrapLabel('Restore the backup', 120, 2, measure)).toEqual({ lines: ['Restore the', 'backup'], width: 110 })
  expect(wrapLabel('Restore the backup of the web server', 120, 2, measure).lines).toEqual(['Restore the', 'backup of t…'])
  expect(wrapLabel('Donaudampfschifffahrt', 100, 2, measure).lines).toEqual(['Donaudamp…'])
  expect(wrapLabel('👩‍🔬', 5, 2, measure).lines).toHaveLength(1)
  expect(wrapLabel('', 100, 2, measure)).toEqual({ lines: [''], width: 0 })
})

const dot = (x: number, y: number): Dot => ({ x, y, r: 5 })
const wish = (d: Dot, o: Partial<Wish> = {}): Wish => ({ dot: d, gap: 4, width: 60, height: 16, was: null, must: false, ...o })
it('gives the first ones a place, and the next ones what is left', () => {
  const [a, b, c] = [dot(100, 100), dot(120, 100), dot(130, 100)]
  // Above "b" there is room, but not for a third one.
  expect(placeLabels([wish(a), wish(b), wish(c)], [], 500, 500)).toEqual(['below', 'above', null])
  expect(placeLabels([wish(a), wish(dot(300, 100))], [], 500, 500)).toEqual(['below', 'below'])
  expect(placeLabels([wish(dot(-200, 100))], [], 500, 500)).toEqual([null])
})
it('covers no other dot', () => {
  const a = dot(100, 100)
  expect(placeLabels([wish(a)], [a, dot(110, 118)], 500, 500)).toEqual(['above'])
  expect(placeLabels([wish(a)], [a, dot(110, 118), dot(90, 82)], 500, 500)).toEqual([null])
  // The one that is pointed at always has its name.
  expect(placeLabels([wish(a, { must: true })], [a, dot(110, 118)], 500, 500)).toEqual(['below'])
})
it('does not flicker while the notes move', () => {
  const [a, b] = [dot(100, 100), dot(163, 100)]
  // Three pixels apart: too close for a new one, but reason enough to stay.
  expect(placeLabels([wish(a), wish(b)], [], 500, 500)).toEqual(['below', 'above'])
  expect(placeLabels([wish(a, { was: 'below' }), wish(b, { was: 'below' })], [], 500, 500)).toEqual(['below', 'below'])
  expect(placeLabels([wish(a), wish(b, { was: 'above' })], [], 500, 500)).toEqual(['below', 'above'])
})
