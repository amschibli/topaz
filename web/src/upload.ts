/** Files and whole folders from this device: chosen in a window of the browser, or dragged into the sidebar. */
import { fileName } from './capture.ts'

/** `path` starts with the folder that was chosen, if there was one. */
export interface Incoming { path: string; file: File }
export interface Upload { files: Incoming[]; /** Also the empty ones. */ folders: string[]; /** From a copy of a vault: the names stay as they are. */ exact?: boolean }

/** Phones and older browsers may only offer single files. */
export const canPickFolders = () => 'webkitdirectory' in HTMLInputElement.prototype

const uploadOf = (files: Iterable<File>): Upload => ({ files: [...files].map(file => ({ path: file.webkitRelativePath || file.name, file })), folders: [] })

let picker: HTMLInputElement | null = null
/** Has to be called by a click. Never answers if the window is closed without a choice in an old browser. */
export function pick(what: 'files' | 'folder'): Promise<Upload> {
  picker?.remove()
  const input = picker = document.body.appendChild(document.createElement('input'))
  input.type = 'file'
  input.multiple = true
  input.hidden = true
  if (what === 'folder') input.webkitdirectory = true
  return new Promise(resolve => {
    const done = () => { const files = uploadOf(input.files ?? []); input.remove(); resolve(files) }
    input.addEventListener('change', done, { once: true })
    input.addEventListener('cancel', done, { once: true })
    input.click()
  })
}

/** One ZIP file. Has to be called by a click. */
export function pickZip(): Promise<File | null> {
  picker?.remove()
  const input = picker = document.body.appendChild(document.createElement('input'))
  input.type = 'file'
  input.accept = '.zip,application/zip'
  input.hidden = true
  return new Promise(resolve => {
    const done = () => { const file = input.files?.[0] ?? null; input.remove(); resolve(file) }
    input.addEventListener('change', done, { once: true })
    input.addEventListener('cancel', done, { once: true })
    input.click()
  })
}

const entriesIn = async (folder: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> => {
  const reader = folder.createReader()
  const all: FileSystemEntry[] = []
  // The browser gives them in portions of about a hundred.
  for (;;) {
    const some = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no))
    if (!some.length) return all
    all.push(...some)
  }
}
/** What was dropped, with all that is in dropped folders. The browser forgets it after the event, so the first part must not wait for anything. */
export async function dropped(data: DataTransfer): Promise<Upload> {
  const tops: FileSystemDirectoryEntry[] = []
  const loose: File[] = []
  for (const item of data.items) {
    if (item.kind !== 'file') continue
    const entry = item.webkitGetAsEntry?.()
    const file = entry?.isDirectory ? null : item.getAsFile()
    if (entry?.isDirectory) tops.push(entry as FileSystemDirectoryEntry)
    else if (file) loose.push(file)
  }
  const all: Upload = { files: loose.map(file => ({ path: file.name, file })), folders: [] }
  const walk = async (folder: FileSystemDirectoryEntry, path: string) => {
    all.folders.push(path)
    for (const e of await entriesIn(folder)) {
      const to = `${path}/${e.name}`
      // Hidden folders such as .git can be huge, and are left out anyway.
      if (e.name.startsWith('.')) { if (e.isFile) all.files.push({ path: to, file: new File([], e.name) }); continue }
      if (e.isDirectory) await walk(e as FileSystemDirectoryEntry, to)
      else all.files.push({ path: to, file: await new Promise<File>((ok, no) => (e as FileSystemFileEntry).file(ok, no)) })
    }
  }
  for (const top of tops) if (!top.name.startsWith('.')) await walk(top, top.name)
  return all
}

const JUNK = /^(?:Thumbs\.db|desktop\.ini|__MACOSX)$/i
/** Files that systems hide or make for themselves. They are not notes. */
export const isHidden = (path: string) => path.split('/').some(p => p.startsWith('.') || JUNK.test(p))
/** The same path with names that a vault can have. Macs write "ä" as two signs, which would not be found by a link. */
export function cleanPath(path: string, stamp: string): string {
  const parts = path.normalize('NFC').split('/')
  // Only a loose "image.png" comes from the clipboard. In a folder, notes show it by that name.
  return parts.map(p => (parts.length > 1 && /^image\.\w+$/.test(p) ? p : fileName(p, stamp).trim() || 'file')).join('/')
}
/** The text of a note, or null if it is in an old encoding. Reading it anyway would destroy its umlauts. */
export async function noteText(file: File): Promise<string | null> {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()) } catch { return null }
}
