/** Of streams, the server only needs that something comes piece by piece. */
type Pieces = AsyncIterable<unknown> | Iterable<unknown>

/** Not every WebView can go through a ReadableStream with "for await". */
export async function* piecesOf(s: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array> {
  const reader = s.getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return
      yield value
    }
  } finally { await reader.cancel().catch(() => {}) }
}
export class Readable {
  #from: Pieces
  constructor(from: Pieces) { this.#from = from }
  static from(from: Pieces, _options?: object) { return new Readable(typeof from === 'string' || from instanceof Uint8Array ? [from] : from) }
  static fromWeb(s: ReadableStream<Uint8Array>) { return new Readable(piecesOf(s)) }
  static toWeb(from: AsyncIterable<Uint8Array>): ReadableStream<Uint8Array> {
    const it = from[Symbol.asyncIterator]()
    return new ReadableStream({
      async pull(c) { const { done, value } = await it.next(); if (done) c.close(); else c.enqueue(value) },
      async cancel() { await it.return?.() },
    })
  }
  async* [Symbol.asyncIterator]() { yield* this.#from }
}
export const pipeline = async () => { throw new Error('Backups are not possible here') }
