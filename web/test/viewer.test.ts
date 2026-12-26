import { expect, it } from 'vitest'
import { fitScale, held, zoomed } from '../src/viewer.ts'

it('shows all of a picture, and enlarges small ones only so far', () => {
  expect(fitScale({ w: 2000, h: 1000 }, { w: 1000, h: 1000 })).toBe(0.5)
  expect(fitScale({ w: 100, h: 100 }, { w: 1000, h: 800 })).toBe(3)
  expect(fitScale({ w: 100, h: 100 }, { w: 1000, h: 800 }, Infinity)).toBe(8)
})
it('keeps the point under the mouse in its place while zooming', () => {
  const at = { x: 300, y: 120 }
  const before = { scale: 0.5, x: 40, y: -10 }
  const after = zoomed(before, 2, at)
  const inPicture = (p: typeof before) => [(at.x - p.x) / p.scale, (at.y - p.y) / p.scale]
  expect(inPicture(after)).toEqual(inPicture(before))
})
it('never leaves a gap beside a large picture, and centers a small one', () => {
  const room = { w: 1000, h: 800 }
  expect(held({ scale: 2, x: 50, y: -5000 }, { w: 1000, h: 1000 }, room)).toEqual({ scale: 2, x: 0, y: -1200 })
  expect(held({ scale: 1, x: 900, y: 0 }, { w: 200, h: 100 }, room)).toEqual({ scale: 1, x: 400, y: 350 })
})
