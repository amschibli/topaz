import { afterEach, expect, it, vi } from 'vitest'

const native = { copyNew: async () => ({ id: 1, place: 'here' }), copySize: vi.fn(), copyDelete: vi.fn(async () => {}) }
vi.mock('../src/files.ts', () => ({ native, pour: async () => 10 }))
const { copies } = await import('../src/copies.ts')
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks() })

it.each([[10, true], [0, true], [-1, true], [7, false]])('a copy of 10 bytes in a place that reports %i is kept: %s', async (size, kept) => {
  vi.stubGlobal('fetch', async () => new Response('x'))
  native.copySize.mockResolvedValue({ size })
  const r = copies.write('a.zip', () => {})
  if (kept) await expect(r).resolves.toEqual({ place: 'here', bytes: 10 })
  else await expect(r).rejects.toThrow('not complete')
  expect(native.copyDelete).toHaveBeenCalledTimes(kept ? 0 : 1)
})
