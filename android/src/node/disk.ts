/**
 * The files of the device. The program for Android has a small part of its own for them (FilesPlugin.java), because a page cannot reach them.
 * It only does one simple thing at a time. What makes saving safe is in server/src/localVault.ts, as on every other system.
 */
export interface Stat { dir: boolean; file: boolean; ino: number; mtimeMs: number; size: number }
export interface Disk {
  stat(path: string): Promise<Stat>
  list(path: string): Promise<(Stat & { name: string })[]>
  read(path: string, from: number, length: number): Promise<Uint8Array>
  /** Adds to the end of the file. With `create`, it must not be there yet. */
  append(path: string, data: Uint8Array, create: boolean): Promise<void>
  /** Waits until the file is really on the disk. */
  sync(path: string): Promise<void>
  /** Takes the place of what has this name, in one step. */
  rename(from: string, to: string): Promise<void>
  unlink(path: string): Promise<void>
  mkdir(path: string): Promise<void>
  rmdir(path: string): Promise<void>
}
/** Has the codes of Node, such as ENOENT. */
export class DiskError extends Error {
  code: string
  constructor(code: string, message = code) { super(`${code}: ${message}`); this.code = code }
}
let disk: Disk | null = null
export const useDisk = (d: Disk) => { disk = d }
export const theDisk = (): Disk => { if (!disk) throw new Error('There is no disk yet'); return disk }
/** As much as goes through at once. */
export const PIECE = 768 * 1024
