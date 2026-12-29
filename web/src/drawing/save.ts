import { api, ApiError } from '../api.ts'
import { nameOf } from '../links.ts'
import { savedHere } from '../offlineFiles.ts'
import { smallDb } from '../smallDb.ts'
import type { Vault } from '../vault.ts'
import type { Drawing } from './drawing.ts'

/** A drawing that is open. It is kept on this device with every stroke, in case the app is closed before it is saved. */
export interface Draft {
  /** `ink:` and the path for writing on the page of a note, see ink/store.ts. */
  id: 'open' | `ink:${string}`
  /** Null if it goes where quick notes go, because no note was open. */
  note: string | null
  /** Null for a new one. */
  path: string | null
  /** The version of the file that was opened. */
  etag: string | null
  drawing: Drawing
  /** What was sent without an answer so far, see `markOf`. */
  sent?: string[]
}
const db = (dbName: string) => smallDb<Draft>(dbName + '-drawing', 'drafts', 'id')
export const keepDraft = (dbName: string, draft: Draft | null) => db(dbName).use('readwrite', s => { if (draft) s.put(draft); else s.delete('open') }).then(() => {}, () => { /* storage is blocked */ })
const allDrafts = (dbName: string) => db(dbName).all().catch((): Draft[] => [])
export const keptDraft = async (dbName: string): Promise<Draft | null> => (await allDrafts(dbName)).find(d => d.id === 'open') ?? null
export const keptInk = async (dbName: string): Promise<Draft[]> => (await allDrafts(dbName)).filter(d => d.id !== 'open')
export const dropInk = (dbName: string, path: string) => db(dbName).use('readwrite', s => { s.delete('ink:' + path) }).then(() => {}, () => { /* storage is blocked */ })

type Files = Pick<Vault, 'files' | 'placeOf' | 'fileSaved' | 'fileUrl' | 'sync'>
/**
 * Puts a new version in place of the one that was opened. False if that is not possible, because there is no connection or somebody
 * else has changed the file. Then it has to become a file of its own.
 */
export async function replaced(vault: Files, { path, etag }: Pick<Draft, 'path' | 'etag'>, file: Blob): Promise<boolean> {
  if (!path) return false
  // It was added a moment ago, and is on its way.
  if (!vault.placeOf(path) && vault.files.has(path)) await vault.sync(true, true).catch(() => false)
  const there = vault.placeOf(path)
  const now = vault.files.get(path)
  if (!there || !now || (etag && etag !== now)) return false
  try {
    const r = await api.replaceFile(there, now, file)
    await savedHere(vault.fileUrl(path, now), vault.fileUrl(path, r.etag), new Uint8Array(await file.arrayBuffer()))
    vault.fileSaved(path, r.etag, file.size)
    return true
  } catch (e) {
    if (e instanceof ApiError) return false
    throw e
  }
}
/** The name for a version of its own. */
export const besideName = (path: string, stamp: string) => `${nameOf(path).replace(/\.svg$/i, '').replace(/ \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d$/, '')} ${stamp}.svg`
