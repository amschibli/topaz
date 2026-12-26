import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { chat, draftCards, improveCard, listModels, parseCards, transcribe, type AiConfig } from '../src/ai.ts'
import { MockAi } from '../src/mock-ai.ts'

let mock: MockAi
const never = new AbortController().signal
beforeEach(async () => { mock = new MockAi(); await mock.listen() })
afterEach(() => mock.close())

const configs = (): AiConfig[] => [
  { provider: 'anthropic', model: 'claude-opus-5-6', baseUrl: mock.origin, apiKey: mock.key },
  { provider: 'openai', model: 'mock-model', baseUrl: mock.origin + '/v1', apiKey: mock.key },
]
const all = async (c: AiConfig, signal = never) => {
  let out = ''
  for await (const t of chat(c, 'SYSTEM', [{ role: 'user', content: 'Why?' }], signal)) out += t
  return out
}

describe.each([0, 1])('provider %i', i => {
  it('streams answers, lists models and drafts cards', async () => {
    const c = configs()[i]!
    expect(await all(c)).toContain('Why?')
    expect(await listModels(c)).toEqual(['mock-model'])
    expect(await draftCards(c, 'text', ['Old question'], never)).toEqual(mock.cards)
    expect(JSON.stringify(mock.requests.at(-1)!.body.messages)).toContain('Old question')
  })
  it('explains errors without showing the key', async () => {
    const c = { ...configs()[i]!, apiKey: 'sk-secret' }
    await expect(all(c)).rejects.toThrow(/did not accept the API key/)
    await expect(all({ ...configs()[i]!, model: 'nope' })).rejects.toThrow(/does not know the model/)
    await expect(all({ ...configs()[i]!, baseUrl: 'http://127.0.0.1:1' })).rejects.toThrow(/could not be reached/)
  }, 20_000)
  it('reports refused and cut-off answers', async () => {
    mock.stopReason = i ? 'content_filter' : 'refusal'
    await expect(all(configs()[i]!)).rejects.toThrow(/declined/)
    mock.stopReason = i ? 'length' : 'max_tokens'
    await expect(draftCards(configs()[i]!, 'x', [], never)).rejects.toThrow(/cut off/)
  })
  it('ends quietly when the reader leaves', async () => {
    mock.delay = 50
    const stop = new AbortController()
    setTimeout(() => stop.abort(), 60)
    await all(configs()[i]!, stop.signal)
  })
})

it('sends Claude a request that current models accept', async () => {
  await all(configs()[0]!)
  const { body } = mock.requests[0]!
  expect(body).toMatchObject({ fallbacks: 'default', output_config: { effort: 'medium' }, stream: true })
  for (const removed of ['temperature', 'top_p', 'thinking', 'tool_choice']) expect(body).not.toHaveProperty(removed)
  await all({ ...configs()[0]!, model: 'claude-haiku-4-5' })
  expect(mock.requests[1]!.body).not.toHaveProperty('output_config')
  expect(mock.requests[1]!.body).not.toHaveProperty('fallbacks')
})
it('falls back when a service does not know schemas', async () => {
  mock.rejectSchema = true
  expect(await draftCards(configs()[1]!, 'x', [], never)).toEqual(mock.cards)
})
it('reads only complete cards', () => {
  expect(parseCards('Here:\n```json\n{"cards":[{"front":" a ","back":"b"},{"front":"x"},{"front":"","back":"y"}]}\n```')).toEqual([{ front: 'a', back: 'b' }])
  expect(() => parseCards('sorry')).toThrow()
})
it('drafts cards from passages, and says which one each rests on', async () => {
  const c = configs()[0]!
  expect(await draftCards(c, ['Page one', 'Page two', 'Page three'], [], never)).toEqual(mock.cards.map((x, i) => ({ ...x, source: i + 1 })))
  const { body } = mock.requests.at(-1)!
  expect(JSON.stringify(body.messages)).toContain('<passage id=\\"2\\">\\nPage two')
  expect(body.output_config.format.schema.properties.cards.items.required).toContain('source')
  // A number that does not exist is worse than none. With a single passage there is only one answer.
  const card = (source: unknown) => JSON.stringify({ cards: [{ front: 'a', back: 'b', source }] })
  expect([parseCards(card(9), 3), parseCards(card('2'), 3), parseCards(card(2), 3), parseCards(card(9), 1)].map(l => l[0]!.source)).toEqual([null, null, 2, 1])
  expect(parseCards(card(1))[0]).toEqual({ front: 'a', back: 'b' })
})

it('gets along with an agent that reports about its own tools, such as Hermes', async () => {
  mock.hermes = true
  const c: AiConfig = { ...configs()[1]!, name: 'Hermes' }
  expect(await all(c)).toContain('Why?')
  expect(await draftCards(c, 'text', [], never)).toEqual(mock.cards)
})
it('says that the address is wrong when nothing is there', async () => {
  await expect(listModels({ ...configs()[1]!, baseUrl: mock.origin + '/wrong' })).rejects.toThrow('There is no AI at this address')
})
it('turns speech into text where the service can', async () => {
  const sound = Buffer.from('RIFF....WAVE')
  const c: AiConfig = { ...configs()[1]!, name: 'Homelab' }
  expect(await transcribe(c, 'Whisper-Tiny', sound, 'de', never)).toBe('Made-up text of a recording, model Whisper-Tiny.')
  expect(mock.requests.at(-1)).toMatchObject({ path: '/v1/audio/transcriptions', body: { model: 'Whisper-Tiny', language: 'de' } })
  await expect(transcribe(configs()[0]!, '', sound, '', never)).rejects.toThrow('cannot turn speech into text')
  await transcribe({ provider: 'gemini', model: 'gemini-mock', baseUrl: mock.origin + '/gemini/v1', apiKey: mock.key }, '', sound, '', never)
  expect(mock.requests.at(-1)!.body.messages[0].content[1]).toEqual({ type: 'input_audio', input_audio: { data: sound.toString('base64'), format: 'wav' } })
})

it('suggests clearer cards and says what was wrong with the old one', async () => {
  const card = { front: 'What does DNS do, and on which port?', back: 'Names to addresses, 53', others: [{ front: 'Port 53', back: 'DNS' }], note: 'DNS uses port 53.', title: 'Networks "1"' }
  for (const c of configs()) {
    expect(await improveCard(c, card, never)).toEqual({ reason: 'It asks for two things at once.', cards: mock.cards })
    const sent = JSON.stringify(mock.requests.at(-1)!.body)
    for (const part of ['on which port', 'Port 53', 'DNS uses port 53', '<note title=\\"Networks 1\\">']) expect(sent).toContain(part)
  }
  mock.cards = []
  await expect(improveCard(configs()[0]!, card, never)).rejects.toThrow(/could not be used/)
})
