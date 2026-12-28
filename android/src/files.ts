import { registerPlugin } from '@capacitor/core'
import { NOTES } from './messages.ts'
import { DiskError, PIECE, type Disk, type Stat } from './node/disk.ts'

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
  /** The folder for copies. Without a name if there is none, or if the user changed their mind. */
  folder(): Promise<{ name?: string; ok?: boolean }>
  chooseFolder(): Promise<{ name?: string; ok?: boolean }>
  forgetFolder(): Promise<void>
  /** A new file in that folder, to be filled with saveMore and saveEnd. */
  copyNew(o: { name: string }): Promise<{ id: number; place: string }>
  /** -1 if nobody knows. */
  copySize(o: { place: string }): Promise<{ size: number }>
  copyDelete(o: { place: string }): Promise<void>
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

/** Writes everything into an open file and closes it. Half a file goes away again, because it must not look like a whole one. Answers with its size. */
export async function pour(from: ReadableStream<Uint8Array>, id: number): Promise<number> {
  let bytes = 0
  try {
    const reader = from.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      for (let at = 0; at < value.length; at += PIECE) await native.saveMore({ id, data: toText(value.subarray(at, at + PIECE)) })
      bytes += value.length
    }
  } catch (e) { await native.saveEnd({ id, ok: false }).catch(() => {}); throw e }
  await native.saveEnd({ id, ok: true })
  return bytes
}
