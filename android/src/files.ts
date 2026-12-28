import { registerPlugin } from '@capacitor/core'
import { NOTES } from './messages.ts'
import { DiskError, type Disk, type Stat } from './node/disk.ts'

/** The part of the program that is written for Android (FilesPlugin.java). Paths begin in the folder of the notes. */
interface Files {
  stat(o: { path: string }): Promise<Stat>
  list(o: { path: string }): Promise<{ entries: (Stat & { name: string })[] }>
  read(o: { path: string; from: number; length: number }): Promise<{ data: string }>
  append(o: { path: string; data: string; create: boolean }): Promise<void>
  sync(o: { path: string }): Promise<void>
  rename(o: { from: string; to: string }): Promise<void>
  unlink(o: { path: string }): Promise<void>
  mkdir(o: { path: string }): Promise<void>
  rmdir(o: { path: string }): Promise<void>
  /** Asks the user where a new file goes. Without a number if they changed their mind. */
  saveAs(o: { name: string; type: string }): Promise<{ id?: number }>
  saveMore(o: { id: number; data: string }): Promise<void>
  saveEnd(o: { id: number; ok: boolean }): Promise<void>
  /** Shows a file of the notes in another app. */
  open(o: { path: string }): Promise<void>
}
export const native = registerPlugin<Files>('Files')

/** Base64, because only text goes through to the other side. */
export function toText(data: Uint8Array): string {
  let s = ''
  for (let i = 0; i < data.length; i += 0x8000) s += String.fromCharCode(...data.subarray(i, i + 0x8000))
  return btoa(s)
}
export const fromText = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0))

const below = (path: string) => {
  if (path !== NOTES && !path.startsWith(NOTES + '/')) throw new DiskError('EACCES', path)
  return path.slice(NOTES.length + 1)
}
export const deviceDisk: Disk = {
  stat: path => native.stat({ path: below(path) }),
  list: async path => (await native.list({ path: below(path) })).entries,
  read: async (path, from, length) => fromText((await native.read({ path: below(path), from, length })).data),
  append: (path, data, create) => native.append({ path: below(path), data: toText(data), create }),
  sync: path => native.sync({ path: below(path) }),
  rename: (from, to) => native.rename({ from: below(from), to: below(to) }),
  unlink: path => native.unlink({ path: below(path) }),
  mkdir: path => native.mkdir({ path: below(path) }),
  rmdir: path => native.rmdir({ path: below(path) }),
}
