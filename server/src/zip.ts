import { Zip, ZipDeflate, ZipPassThrough } from 'fflate'
import { DavError, type Entry, type WebDav } from './webdav.ts'

/** Why the vault does not fit into a plain zip file, or null. */
export function zipProblem(files: Entry[]): string | null {
  if (files.length > 65_000) return 'This vault has too many files for one ZIP file'
  return files.reduce((n, f) => n + f.size, 0) > 3.9 * 2 ** 30 ? 'This vault is too large for one ZIP file (4 GB)' : null
}

/** All files as a zip, one after the other, so that a large vault never has to fit into memory. */
export async function* zipVault(dav: Pick<WebDav, 'stream'>, files: Entry[], onFile: (path: string) => void = () => {}, onSkip?: (path: string, e: DavError) => void): AsyncGenerator<Uint8Array> {
  let ready: Uint8Array[] = []
  let failed: Error | null = null
  const zip = new Zip((e, chunk) => { if (e) failed = e; else ready.push(chunk) })
  const take = () => { if (failed) throw failed; const out = ready; ready = []; return out }
  for (const f of files) {
    let res: Response
    try { res = await dav.stream(f.path) } catch (e) {
      // Deleted since the list was made.
      if (e instanceof DavError && e.status === 404) continue
      // Locked, or nobody may read it. Whoever wants to go on without it has to say so.
      if (onSkip && e instanceof DavError && (e.status === 403 || e.status === 423)) { onSkip(f.path, e); continue }
      throw e
    }
    const entry = /\.(md|txt|svg|json|csv|canvas|base)$/i.test(f.path) ? new ZipDeflate(f.path, { level: 6 }) : new ZipPassThrough(f.path)
    zip.add(entry)
    onFile(f.path)
    if (res.body) for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) { entry.push(chunk); yield* take() }
    entry.push(new Uint8Array(0), true)
    yield* take()
  }
  zip.end()
  yield* take()
}
