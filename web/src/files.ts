import type { Upload } from './upload.ts'
import { folderOf } from './links.ts'
import type { Vault } from './vault.ts'

/** Where notes and files go when they are put into a folder. Those that are there already are left out. */
export const into = (paths: Iterable<string>, folder: string): Map<string, string> =>
  new Map([...paths].filter(p => folderOf(p) !== folder).map(p => [p, [folder, p.split('/').at(-1)!].filter(Boolean).join('/')]))
export const reversed = (moves: ReadonlyMap<string, string>) => new Map([...moves].map(([a, b]) => [b, a]))
export const isInside = (path: string, folder: string) => folder === '' || path.startsWith(folder + '/')

/** All folders, also those that are only known from a note in them. */
export function allFolders(vault: Pick<Vault, 'folders' | 'notes' | 'files'>): string[] {
  const all = new Set(vault.folders)
  for (const paths of [vault.notes.keys(), vault.files.keys()]) for (const path of paths) for (let f = folderOf(path); f && !all.has(f); f = folderOf(f)) all.add(f)
  return [...all]
}
/** What a path becomes when a folder is renamed. Also for the names of folders in the settings. */
export const afterRename = (path: string, from: string, to: string) => (path === from || isInside(path, from) ? to + path.slice(from.length) : path)

/** What the sidebar can do with notes, files and folders. */
export interface FileActions {
  move: (paths: string[], folder: string) => void
  moveFolder: (folder: string, into: string) => void
  /** These ask for the rest. */
  /** `done` is called if it really happened. */
  askMove: (paths: string[], done?: () => void) => void
  askMoveFolder: (folder: string) => void
  askRename: (path: string) => void
  duplicate: (path: string) => void
  askMerge: (paths: string[], done?: () => void) => void
  /** As one document. */
  askBook: (folder: string) => void
  askRenameFolder: (folder: string) => void
  askTag: (paths: string[], done?: () => void) => void
  remove: (paths: string[], done?: () => void) => void
  removeFolder: (folder: string) => void
  shareFolder: (folder: string) => void
  newNote: (folder: string) => void
  newFolder: (folder: string) => void
  /** Files and folders from outside of the app. */
  add: (upload: Upload, folder: string) => void
  /** Lets someone choose them on this device. */
  upload: (what: 'files' | 'folder', folder: string) => void
  togglePin: (path: string) => void
  isPinned: (path: string) => boolean
  toggleOffline: (folder: string) => void
  /** Null if the notes are not in Nextcloud. */
  inNextcloud: ((path: string) => void) | null
  /** Null if this browser cannot keep files for offline use. */
  isOffline: (folder: string) => boolean | null
}
