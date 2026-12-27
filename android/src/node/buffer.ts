import { Buffer as Base } from 'buffer/'

/** The package does not know "base64url", which the server uses for its secrets. */
const plain = Base.prototype.toString
Base.prototype.toString = function (this: InstanceType<typeof Base>, encoding?: string, start?: number, end?: number): string {
  if (encoding !== 'base64url') return plain.call(this, encoding as BufferEncoding, start, end)
  return plain.call(this, 'base64', start, end).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}
const from = Base.from.bind(Base) as (...args: unknown[]) => InstanceType<typeof Base>
// Reading "base64" takes both.
Base.from = ((...args: unknown[]) => from(...args.map((a, i) => (i === 1 && a === 'base64url' ? 'base64' : a)))) as typeof Base.from
export const Buffer = Base as unknown as typeof globalThis.Buffer
