import { checkPath, PathError } from './paths.ts'
import { DavError, PreconditionFailed, type WebDav } from './webdav.ts'

const TYPES: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', svg: 'image/svg+xml',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
})
/** Null for files that are only offered as a download. */
export const mediaType = (path: string): string | null => {
  const ext = /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase()
  return ext ? TYPES[ext] ?? null : null
}

export function checkAttachmentPath(path: unknown): string {
  const p = checkPath(path)
  if (/\.md$/i.test(p)) throw new PathError('Notes are not attachments')
  return p
}

/**
 * Stores a file without ever overwriting another one. If the name is taken by a different file,
 * a number is added; if it is taken by the same file, that one is used. Returns the path.
 */
export async function addAttachment(dav: WebDav, path: string, data: Buffer): Promise<string> {
  let retried = false
  for (let n = 1; n < 100; n++) {
    const at = n === 1 ? path : path.replace(/(\.[^./]*)?$/, ext => ` ${n}${ext}`)
    try {
      await dav.write(at, data, null)
      return at
    } catch (e) {
      if (!(e instanceof PreconditionFailed)) throw e
      let res: Response
      try { res = await dav.stream(at) } catch (r) {
        if (r instanceof DavError && r.status === 404 && !retried) { retried = true; n--; continue }
        throw r
      }
      const len = res.headers.get('content-length')
      if (len && !res.headers.get('content-encoding') && Number(len) !== data.length) { await res.body?.cancel(); continue }
      if (Buffer.from(await res.arrayBuffer()).equals(data)) return at
    }
  }
  throw new PathError('There are too many files with this name')
}
