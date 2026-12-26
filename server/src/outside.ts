/** Asks servers that the user has connected: for grammar, issues and mail. */
import { serverUrl } from './calendarAccounts.ts'

/** The text is shown to the user. */
export class OutsideError extends Error {}

/** `name` is what the user calls it, such as "The grammar server". */
export async function ask(name: string, url: string, init: RequestInit = {}, { timeout = 15_000, max = 8_000_000 } = {}): Promise<{ status: number; headers: Headers; text: string }> {
  let res: Response
  try {
    // A redirect could take the token to another server.
    res = await fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(timeout) })
  } catch { throw new OutsideError(`${name} could not be reached`) }
  if (res.status >= 300 && res.status < 400) { await res.body?.cancel(); throw new OutsideError(`${name} is at another address`) }
  let size = 0
  const parts: Buffer[] = []
  try {
    for await (const part of res.body ?? []) {
      size += part.length
      if (size > max) { await res.body?.cancel().catch(() => {}); throw new OutsideError(`${name} sent too much`) }
      parts.push(Buffer.from(part))
    }
  } catch (e) { throw e instanceof OutsideError ? e : new OutsideError(`${name} could not be reached`) }
  return { status: res.status, headers: res.headers, text: Buffer.concat(parts).toString('utf8') }
}
export function parsed(name: string, text: string): unknown { try { return JSON.parse(text) } catch { throw new OutsideError(`${name} did not answer as expected. Check the address`) } }

/** `only` are the servers that are allowed while developing. */
export function outsideUrl(typed: string, only: string[] | undefined): URL {
  const u = serverUrl(typed)
  if (only && !only.includes(u.origin)) throw new OutsideError('Development mode only uses made-up servers')
  return u
}
