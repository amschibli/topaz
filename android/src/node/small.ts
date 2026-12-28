/**
 * Small files of the server itself, which it reads and writes without waiting: its key, and what it needs for a moment.
 * Those that have to stay are kept in the database of the device (sqlite.ts).
 */
export const files = new Map<string, Uint8Array>()
export const folders = new Set<string>(['/', '/tmp'])
let keep: ((path: string, data: Uint8Array | null) => void) | null = null
/** Everything below this folder stays. */
let kept = '/data/'
export function keepIn(folder: string, saved: Iterable<[string, Uint8Array]>, save: NonNullable<typeof keep>) {
  kept = folder.replace(/\/?$/, '/')
  for (const [path, data] of saved) files.set(path, data)
  keep = save
}
/** Told about each new folder. The tests make it on the disk, too, as Node would have done. In the app, the folder with the notes is there before the server starts. */
export const onFolder: { also: ((path: string) => void) | null } = { also: null }
export const staysAt = (path: string) => !!keep && path.startsWith(kept)
export const put = (path: string, data: Uint8Array) => { if (staysAt(path)) keep!(path, data); files.set(path, data) }
export const drop = (path: string) => { if (staysAt(path)) keep!(path, null); files.delete(path) }
