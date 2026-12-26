import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import type { AiConfig } from '../src/ai.ts'
import { embed, pack, prefixFor } from '../src/embed.ts'
import { MockAi } from '../src/mock-ai.ts'

const mock = new MockAi()
const signal = new AbortController().signal
let own: AiConfig
beforeAll(async () => { await mock.listen(); own = { name: 'Homelab', provider: 'openai', model: 'mock-model', baseUrl: mock.origin + '/v1', apiKey: mock.key } })
afterAll(() => mock.close())
beforeEach(() => { mock.requests = []; mock.embedLimit = 5000 })

/** How close two rows are, from 0 to 1. */
function closeness(r: { dims: number; vectors: Buffer }, a: number, b: number) {
  const row = (i: number) => [...new Int8Array(r.vectors.buffer, r.vectors.byteOffset + i * r.dims, r.dims)]
  const dot = (x: number[], y: number[]) => x.reduce((s, v, i) => s + v * y[i]!, 0)
  return dot(row(a), row(b)) / Math.sqrt(dot(row(a), row(a)) * dot(row(b), row(b)))
}
it('gives one row of numbers per text, in the right order', async () => {
  const r = await embed(own, 'mock-embed', 'note', ['The server will not boot', 'Repair GRUB from a stick', 'Photosynthesis needs sunlight'], signal)
  expect(r.vectors.length).toBe(3 * r.dims)
  expect(closeness(r, 0, 1)).toBeGreaterThan(0.9)
  expect(closeness(r, 0, 2)).toBeLessThan(0.4)
  expect(mock.requests).toHaveLength(1)
})
it('cuts a text that is too long for the model, and only that one', async () => {
  mock.embedLimit = 600
  const r = await embed(own, 'mock-embed', 'note', ['Repair GRUB', 'boot '.repeat(400)], signal)
  expect(r.vectors.length).toBe(2 * r.dims)
  expect(mock.requests.at(-1)!.body.input[0]).toHaveLength(500)
  mock.embedLimit = 10
  await expect(embed(own, 'mock-embed', 'note', ['x'.repeat(4000)], signal)).rejects.toThrow('too large')
})
it('only asks servers of the user', async () => {
  for (const c of [{ ...own, name: undefined }, { ...own, provider: 'gemini' as const }, { ...own, provider: 'anthropic' as const }]) await expect(embed(c, 'mock-embed', 'note', ['x'], signal)).rejects.toThrow('server of your own')
  expect(mock.requests).toEqual([])
})
it('says what is wrong', async () => {
  await expect(embed(own, 'mock-model', 'query', ['x'], signal)).rejects.toThrow('Homelab does not know the model “mock-model”')
  await expect(embed({ ...own, baseUrl: 'http://127.0.0.1:9/v1' }, 'mock-embed', 'query', ['x'], signal)).rejects.toThrow('could not be reached')
})
it('puts the words in front that a model needs', () => {
  expect(prefixFor('nomic-embed-text:latest', 'query')).toBe('search_query: ')
  expect(prefixFor('embeddinggemma', 'note')).toBe('title: none | text: ')
  expect(prefixFor('intfloat/multilingual-e5-small', 'note')).toBe('passage: ')
  expect(prefixFor('Qwen3-Embedding-0.6B-GGUF', 'note')).toBe('')
  expect(prefixFor('bge-m3', 'query')).toBe('')
})
it('packs numbers without changing their direction', () => {
  expect([...pack([0.5, -0.25, 0])]).toEqual([127, -63, 0])
  expect([...pack([0, 0])]).toEqual([0, 0])
})
