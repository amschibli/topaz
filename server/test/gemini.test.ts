import { expect, it } from 'vitest'
import { chat, draftCards, listModels, openai, readStyle, type AiConfig } from '../src/ai.ts'
import { MockAi } from '../src/mock-ai.ts'

it('talks to Gemini', async () => {
  const mock = new MockAi()
  await mock.listen()
  const c: AiConfig = { provider: 'gemini', model: 'gemini-mock', baseUrl: mock.origin + '/gemini/v1', apiKey: mock.key }
  const signal = new AbortController().signal
  expect(await listModels(c)).toEqual(['gemini-mock'])
  let text = ''
  for await (const t of chat(c, 'Rules', [{ role: 'user', content: 'Why?' }], signal, readStyle({ effort: 'low', spoken: true }))) text += t
  expect(text).toContain('Why?')
  expect(mock.requests.at(-1)!.body).toMatchObject({ reasoning_effort: 'low', stream: true })
  expect(mock.requests.at(-1)!.body.messages[0].content).toContain('by voice')
  expect(await draftCards(c, 'Note', [], signal)).toHaveLength(2)
  await expect(listModels({ ...c, apiKey: 'wrong' })).rejects.toThrow('Gemini did not accept the API key')
  expect(openai({ ...c, baseUrl: '' }).baseURL).toBe('https://generativelanguage.googleapis.com/v1beta/openai')
  await mock.close()
})
