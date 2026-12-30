import { diff3Merge } from 'node-diff3'
import { conflictPath } from './paths.ts'
import { DavError, PreconditionFailed, type RemoteFile, type WebDav } from './webdav.ts'

/** Three-way line merge. Returns null when both sides changed the same place. */
export function merge(base: string, mine: string, theirs: string): string | null {
  const regions = diff3Merge(mine.split('\n'), base.split('\n'), theirs.split('\n'), { excludeFalseConflicts: true })
  const out: string[] = []
  for (const r of regions) {
    const lines = r.ok ?? (r.conflict && (mergeLines(r.conflict.a, r.conflict.o, r.conflict.b) ?? mergeAdded(r.conflict.a, r.conflict.o, r.conflict.b)))
    if (!lines) return null
    for (const line of lines) out.push(line)
  }
  return out.join('\n')
}

/** Second try for a conflict: line by line, which also settles flashcards reviewed on both sides. */
function mergeLines(mine: string[], base: string[], theirs: string[]): string[] | null {
  if (mine.length !== theirs.length) return null
  const sameLength = base.length === mine.length
  const out: string[] = []
  for (let i = 0; i < mine.length; i++) {
    const [m, t] = [mine[i]!, theirs[i]!]
    const b = sameLength ? base[i]! : undefined
    const line = m === t ? m : m === b ? t : t === b ? m : mergeSchedules(m, b, t)
    if (line === null) return null
    out.push(line)
  }
  return out
}

/**
 * Both sides added items to a list at the same place, such as quick notes in the daily note. Both are kept.
 * If an item is the beginning of another, it may be the same one, half typed: that is left to the user.
 * Empty lines that were there before do not matter, such as those at the end of a note.
 */
function mergeAdded(mine: string[], base: string[], theirs: string[]): string[] | null {
  if (base.some(l => l.trim())) return null
  let start = 0
  while (start < mine.length && start < theirs.length && mine[start] === theirs[start]) start++
  let end = 0
  while (end < mine.length - start && end < theirs.length - start && mine.at(-1 - end) === theirs.at(-1 - end)) end++
  const [m, t] = [mine.slice(start, mine.length - end), theirs.slice(start, theirs.length - end)]
  // One side has all of the other and more. That happens if an answer got lost after the server had saved the text.
  if (!m.length) return theirs
  if (!t.length) return mine
  const items = (list: string[]) => /^[-*+] /.test(list[0] ?? '') && list.every(l => /^(?:[-*+] |\t| {2,})\s*\S/.test(l))
  if (!items(m) || !items(t)) return null
  if (m.some(a => t.some(b => a.trim().startsWith(b.trim()) || b.trim().startsWith(a.trim())))) return null
  return [...mine.slice(0, start), ...t, ...m, ...mine.slice(mine.length - end)]
}

const SCHEDULE = /<!--SR:(.+?)-->/

/**
 * Both sides reviewed cards of the same question. Each card keeps the side that changed it.
 * If both did, the earlier due date wins: at worst the card comes up once too often.
 */
function mergeSchedules(mine: string, base: string | undefined, theirs: string): string | null {
  const [m, t] = [SCHEDULE.exec(mine), SCHEDULE.exec(theirs)]
  if (!m || !t || mine.replace(SCHEDULE, '') !== theirs.replace(SCHEDULE, '')) return null
  const split = (s: string | undefined) => (s ?? '').split('!').filter(Boolean)
  const [ms, bs, ts] = [split(m[1]), split(base && SCHEDULE.exec(base)?.[1]), split(t[1])]
  // FSRS writes the exact time.
  const due = (s: string) => (/^(\d{4}-\d\d-\d\d),[\d.]+,\d+$/.exec(s) ?? /^fsrs,(\d{4}-\d\d-\d\dT[\d:.]+Z)(?:,[\d.e-]+){7},(?:[\dT:.-]+Z|-)$/.exec(s))?.[1]
  const out: string[] = []
  for (let i = 0; i < Math.max(ms.length, ts.length); i++) {
    const [a, b, c] = [ms[i], bs[i], ts[i]]
    if (a === undefined || c === undefined) { out.push((a ?? c)!); continue }
    if (a === c || c === b) { out.push(a); continue }
    if (a === b) { out.push(c); continue }
    const [da, dc] = [due(a), due(c)]
    if (!da || !dc) return null
    // 2000-01-01 marks a card that was never reviewed.
    out.push(da === '2000-01-01' ? c : dc === '2000-01-01' ? a : da <= dc ? a : c)
  }
  return mine.replace(SCHEDULE, () => `<!--SR:${out.map(s => '!' + s).join('')}-->`)
}

export interface SaveInput {
  path: string
  content: string
  /** ETag and text the edit started from. A null ETag means a new note. */
  baseEtag: string | null
  baseContent: string
}
export type SaveResult = RemoteFile & (
  | { status: 'saved' | 'merged' | 'restored' }
  /** `content` is the server's version; the user's own text is in `conflictPath`. */
  | { status: 'conflict'; conflictPath: string }
)

const MAX_ATTEMPTS = 5

export async function saveNote(dav: WebDav, input: SaveInput, now = new Date(), onReplace: (old: string, next: string) => void = () => {}): Promise<SaveResult> {
  const { path, content: mine, baseContent } = input
  /** What the write is going to replace on the server. */
  let old = baseContent
  let toWrite = mine
  let ifMatch = input.baseEtag
  let status: 'saved' | 'merged' | 'restored' = 'saved'

  let madeFolders = false
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      const etag = await dav.write(path, toWrite, ifMatch)
      if (ifMatch !== null) onReplace(old, toWrite)
      if (etag) return { status, content: toWrite, etag }
      // No ETag in the answer: read it back. Text and ETag come from the same
      // response, so a write that slipped in between shows up as other text.
      const current = await dav.read(path)
      return { ...current, status: current.content === toWrite ? status : 'merged' }
    } catch (e) {
      if (ifMatch === null && !madeFolders && e instanceof DavError && [404, 409].includes(e.status) && path.includes('/')) {
        madeFolders = true
        await dav.mkdirs(path.split('/').slice(0, -1).join('/'))
        continue
      }
      if (!(e instanceof PreconditionFailed)) throw e
    }

    let theirs: RemoteFile
    try {
      theirs = await dav.read(path)
    } catch (e) {
      if (!(e instanceof DavError && e.status === 404)) throw e
      // Deleted elsewhere while edited here: keep the edit.
      toWrite = mine
      ifMatch = null
      status = 'restored'
      continue
    }
    // Same text already there, e.g. a retry after a lost response.
    if (theirs.content === mine) return { ...theirs, status: 'saved' }

    // A new note whose name is taken has no common ancestor to merge with.
    const merged = input.baseEtag === null ? (mine === '' ? theirs.content : null) : merge(baseContent, mine, theirs.content)
    if (merged === null) {
      return { ...theirs, status: 'conflict', conflictPath: await writeConflictCopy(dav, path, mine, now) }
    }
    if (merged === theirs.content) return { ...theirs, status: 'merged' }
    toWrite = merged
    old = theirs.content
    ifMatch = theirs.etag
    status = merged === mine ? 'saved' : 'merged'
  }
  throw new DavError(409, 'The file keeps changing on the server. Try again in a moment')
}

export type ReadResult = { path: string } & (RemoteFile | { error: string; status: number })

/** Reads several notes. One unreadable note does not spoil the rest. */
export async function readMany(dav: WebDav, paths: string[]): Promise<ReadResult[]> {
  const out: ReadResult[] = []
  for (let i = 0; i < paths.length; i += 8) {
    out.push(...await Promise.all(paths.slice(i, i + 8).map(async (path): Promise<ReadResult> => {
      try {
        return { path, ...(await dav.read(path)) }
      } catch (e) {
        if (e instanceof DavError && [403, 404, 415, 423].includes(e.status)) return { path, error: e.message, status: e.status }
        throw e
      }
    })))
  }
  return out
}

async function writeConflictCopy(dav: WebDav, path: string, content: string, now: Date): Promise<string> {
  for (let n = 1; n <= 20; n++) {
    const copy = conflictPath(path, now, n)
    try {
      await dav.write(copy, content, null)
      return copy
    } catch (e) {
      if (!(e instanceof PreconditionFailed)) throw e
    }
  }
  throw new DavError(409, 'Could not create a conflict copy')
}
