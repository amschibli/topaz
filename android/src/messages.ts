import type { Disk } from './node/disk.ts'

/** Between the page and the server, which runs in a thread of its own. */
export type ToServer =
  | { type: 'ask'; id: number; method: string; url: string; headers: Record<string, string>; body: Uint8Array | null }
  | { type: 'stop'; id: number }
  | { type: 'disk'; id: number; value?: unknown; error?: { code: string; message: string } }
export type ToPage =
  | { type: 'ready' }
  | { type: 'failed'; message: string }
  | { type: 'head'; id: number; status: number; headers: Record<string, string> }
  | { type: 'piece'; id: number; data: Uint8Array }
  | { type: 'end'; id: number; error?: string }
  | { type: 'disk'; id: number; op: keyof Disk; args: unknown[] }
/** Where the server finds the notes. FilesPlugin.java knows the real place. */
export const NOTES = '/notes'
