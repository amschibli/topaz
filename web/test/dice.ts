import { it } from 'vitest'

/** Always the same numbers for the same seed, so that a failure can be looked at again. */
export function dice(seed: number) {
  let a = seed * 0x9e3779b9 | 0
  const next = () => { a = a + 0x6d2b79f5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 2 ** 32 }
  return { chance: (p: number) => next() < p, below: (n: number) => Math.floor(next() * n), of: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]! }
}
export type Dice = ReturnType<typeof dice>

/** Ends the test, with what is needed to understand it. */
export const bad = (what: string, data: unknown): never => { throw new Error(`${what}\n${typeof data === 'string' ? data : JSON.stringify(data, null, 1)}`) }

/** Many small tests with random content. RUNS=5000 looks for longer, SEED=12 repeats a single one. */
export const random = (name: string, runs: number, fn: (d: Dice, seed: number) => void | Promise<void>) => it(name, { timeout: 600_000 }, async () => {
  const only = Number(process.env.SEED ?? 0)
  const last = only || Number(process.env.RUNS ?? runs)
  for (let seed = only || 1; seed <= last; seed++) {
    try { await fn(dice(seed), seed) } catch (e) { throw new Error(`Seed ${seed}: ${(e as Error).message}`, { cause: e }) }
  }
})
