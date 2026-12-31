// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const DAY = '2026-12-25'
const KEY = 'topaz-reviews:v'
/** Each tab has its own copy of the program, but they share what is stored on the device. */
async function tab() {
  vi.resetModules()
  const { api } = await import('../src/api.ts')
  return { ...(await import('../src/cards/log.ts')), api }
}
const own = () => JSON.parse(localStorage.getItem(KEY)!).own[DAY]
beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

it('adds up what two tabs count, under one device', async () => {
  const [a, b] = [await tab(), await tab()]
  a.countReview('v', DAY, false, 1, 5)
  const { device } = JSON.parse(localStorage.getItem(KEY)!)
  b.countReview('v', DAY, true, 1, 5)
  a.countReview('v', DAY, false, 1, 5)
  b.countReview('v', DAY, false, 1, 5)
  expect(own()).toEqual([4, 1, 20])
  a.countReview('v', DAY, false, -1)
  expect(own()).toEqual([3, 1, 20])
  expect(JSON.parse(localStorage.getItem(KEY)!).device).toBe(device)
})
it('sends again what another tab counted while it was sending', async () => {
  const [a, b] = [await tab(), await tab()]
  a.countReview('v', DAY, false)
  const send = vi.spyOn(a.api, 'reviews').mockImplementationOnce(async () => { b.countReview('v', DAY, false); return { [DAY]: [7, 0] } }).mockResolvedValue({ [DAY]: [7, 0] })
  await a.syncReviews('v')
  expect(own()).toEqual([2, 0, 0])
  await a.syncReviews('v')
  expect(send.mock.lastCall![1]).toEqual({ [DAY]: [2, 0, 0] })
  await a.syncReviews('v')
  expect(send.mock.lastCall![1]).toEqual({})
})
it('goes on counting when nothing can be stored', async () => {
  const a = await tab()
  a.countReview('v', DAY, false)
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError') })
  a.countReview('v', DAY, false)
  a.countReview('v', DAY, false)
  full.mockRestore()
  a.countReview('v', DAY, false)
  expect(own()).toEqual([4, 0, 0])
})
