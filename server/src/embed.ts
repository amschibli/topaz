/** Turns texts into lists of numbers that are close to each other if the texts mean something similar. For the search by meaning. */
import OpenAI from 'openai'
import { AiError, explain, openai, type AiConfig } from './ai.ts'

/** All notes go through it, so only servers of the user are asked, never a service on the internet. */
export const canEmbed = (c: AiConfig) => c.provider === 'ollama' || (c.provider === 'openai' && !!c.name)

/** Some models were trained with fixed words in front, and find far less without them. From their descriptions. */
export function prefixFor(model: string, kind: 'note' | 'query'): string {
  const query = kind === 'query'
  if (/nomic-embed/i.test(model)) return query ? 'search_query: ' : 'search_document: '
  if (/embedding-?gemma/i.test(model)) return query ? 'task: search result | query: ' : 'title: none | text: '
  if (/qwen3-embedding/i.test(model)) return query ? 'Instruct: Given a search query, retrieve notes that answer or are about it\nQuery: ' : ''
  if (/(^|[-_/])e5-(small|base|large)/i.test(model)) return query ? 'query: ' : 'passage: '
  return ''
}

/** Length 1, then whole numbers from -127 to 127. That is a quarter of the size and finds the same. */
export function pack(v: number[]): Int8Array {
  const top = v.reduce((m, x) => Math.max(m, Math.abs(x)), 0)
  return Int8Array.from(v, x => (top ? Math.round((x / top) * 127) : 0))
}

/** How often a text is cut in half before giving up. */
const CUTS = 3
const tooLong = (e: unknown) => e instanceof OpenAI.APIError && e.status !== undefined && e.status >= 400 && /too (large|long|many tokens)|context (length|size|window)|batch size|maximum.*(tokens|length)|exceed/i.test(e.message)

/** One row of `dims` numbers per text, all in one piece. */
export async function embed(c: AiConfig, model: string, kind: 'note' | 'query', texts: string[], signal: AbortSignal): Promise<{ dims: number; vectors: Buffer }> {
  if (!canEmbed(c)) throw new AiError('The search by meaning only works with a server of your own')
  const prefix = prefixFor(model, kind)
  const ask = async (input: string[], cuts: number): Promise<number[][]> => {
    try {
      // Without the format the library asks for one that not every server knows. It must not repeat a refusal of a long text.
      const r = await openai(c).embeddings.create({ model, input: input.map(x => prefix + x), encoding_format: 'float' }, { signal, maxRetries: 0 })
      const rows = [...(r.data ?? [])].sort((a, b) => a.index - b.index).map(d => d.embedding)
      if (rows.length !== input.length || !rows.every(v => Array.isArray(v) && v.length > 0 && v.length === rows[0]!.length && v.every(Number.isFinite))) throw new AiError('The answer was not what a model for embeddings gives')
      return rows
    } catch (e) {
      if (!tooLong(e) || cuts === 0) throw e
      // One by one, so that only the long ones lose their end.
      if (input.length > 1) return (await input.reduce<Promise<number[][][]>>(async (all, x) => [...await all, await ask([x], cuts)], Promise.resolve([]))).flat()
      return ask([input[0]!.slice(0, Math.ceil(input[0]!.length / 2))], cuts - 1)
    }
  }
  try {
    const rows = await ask(texts, CUTS)
    return { dims: rows[0]!.length, vectors: Buffer.concat(rows.map(v => Buffer.from(pack(v).buffer))) }
  } catch (e) { throw explain(e, { ...c, model }) }
}
