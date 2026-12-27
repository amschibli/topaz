/** Asks servers that the user has connected: for grammar, issues, mail and own tools. */
import { serverUrl } from './calendarAccounts.ts'

/** The text is shown to the user. */
export class OutsideError extends Error {}

export interface Limits { timeout?: number; max?: number; /** Ends it early, for example when the user stops. */ signal?: AbortSignal }
/** The start of an answer, and its text piece by piece. Whoever stops reading closes the connection. */
export async function open(name: string, url: string, init: RequestInit = {}, { timeout = 15_000, max = 8_000_000, signal }: Limits = {}): Promise<{ status: number; headers: Headers; pieces: AsyncGenerator<string> }> {
  const late = AbortSignal.timeout(timeout)
  const failed = () => new OutsideError(late.aborted ? `${name} took too long to answer` : `${name} could not be reached`)
  let res: Response
  try {
    // A redirect could take the token to another server.
    res = await fetch(url, { ...init, redirect: 'manual', signal: signal ? AbortSignal.any([late, signal]) : late })
  } catch { throw failed() }
  if (res.status >= 300 && res.status < 400) { await res.body?.cancel(); throw new OutsideError(`${name} is at another address`) }
  async function* pieces() {
    let size = 0
    const text = new TextDecoder()
    try {
      // Leaving this loop, also by an error, cancels the rest.
      for await (const part of res.body ?? []) {
        size += part.length
        if (size > max) throw new OutsideError(`${name} sent too much`)
        yield text.decode(part, { stream: true })
      }
    } catch (e) { throw e instanceof OutsideError ? e : failed() }
    yield text.decode()
  }
  return { status: res.status, headers: res.headers, pieces: pieces() }
}
/** Closes an answer that nobody wants to read. */
export async function drop(pieces: AsyncGenerator<string>) { try { for await (const _ of pieces) break } catch { /* it is closed already */ } }
/** `name` is what the user calls it, such as "The grammar server". */
export async function ask(name: string, url: string, init: RequestInit = {}, limits: Limits = {}): Promise<{ status: number; headers: Headers; text: string }> {
  const { status, headers, pieces } = await open(name, url, init, limits)
  let text = ''
  for await (const p of pieces) text += p
  return { status, headers, text }
}
export function parsed(name: string, text: string): unknown { try { return JSON.parse(text) } catch { throw new OutsideError(`${name} did not answer as expected. Check the address`) } }

/** `only` are the servers that are allowed while developing. */
export function outsideUrl(typed: string, only: string[] | undefined): URL {
  const u = serverUrl(typed)
  if (only && !only.includes(u.origin)) throw new OutsideError('Development mode only uses made-up servers')
  return u
}
