import { t } from './i18n.ts'
import { ApiError, type Entry, type ReadResult, type RemoteFile, type SaveRequest, type SaveResult } from './api.ts'
import { folderOf, fromHere, LinkIndex, mediaKind, pathProblem, relink } from './links.ts'
import { applyPlan, LocalDb, Uploads, type Plan, type PlanChanges } from './localDb.ts'
import { aliasesOf, connect, type Connections } from './meta.ts'
import { problemOf } from './problem.ts'

/** Images and other files of the vault, with their version. Only their names are kept on the device. */
export type FileList = Map<string, string | null>

/** What the server has of a note. `at` is its place there, if the note was moved here and the server does not know yet. */
export type Base = RemoteFile & { at?: string }

/** Never changed in place: every change makes a new object, so `===` tells whether a note was touched. */
export interface Note {
  path: string
  text: string
  /** The server version `text` descends from. Null until the note first reached the server. */
  base: Base | null
  /** Rises with every change, across windows. */
  rev: number
  /** Revision of the latest unsent edit that this version already includes. */
  seen: number
  /** What was sent to this place on the server without an answer so far. It may have arrived, and is no change by somebody else then. */
  tried?: { at: string; of: string[] }
}
/** Whether its text has to be sent. */
export const isDirty = (n: Pick<Note, 'base' | 'text' | 'tried'>) => n.base === null || n.text !== n.base.content || n.tried !== undefined
/** Whether the server does not have it like this yet, text or place. */
export const isWaiting = (n: Pick<Note, 'base' | 'text' | 'tried'>) => isDirty(n) || n.base?.at !== undefined

/**
 * Whether `next` may replace `prev` when two windows changed the same note.
 * An unsent edit only gives way to a version that includes it.
 */
export function supersedes(next: Note, prev: Note): boolean {
  if (isDirty(prev) && !isDirty(next)) return next.seen >= prev.rev
  if (isDirty(next) && !isDirty(prev)) return next.rev > prev.seen
  return next.rev >= prev.rev
}

export interface Remote {
  /** With `full`, the server looks into every folder and does not rely on the ETags of folders. */
  tree(full: boolean): Promise<Entry[]>
  read(paths: string[]): Promise<ReadResult[]>
  save(b: SaveRequest): Promise<SaveResult>
  move(from: string, to: string): Promise<unknown>
  remove(path: string, etag: string): Promise<unknown>
  removeFile(path: string, etag: string): Promise<unknown>
  /** The last text of a note that was deleted before it was saved, so that it is among the deleted ones. */
  keepDeleted?(path: string, text: string): Promise<unknown>
  createFolder(path: string): Promise<unknown>
  moveFolder(from: string, to: string): Promise<unknown>
  /** Only if it is empty. */
  removeFolder(path: string): Promise<unknown>
  /** Answers with the path, which has a number if the name was taken. */
  attach(path: string, file: Blob): Promise<{ path: string }>
}
export type SyncState =
  | { kind: 'synced' }
  | { kind: 'syncing'; done?: number; total?: number }
  | { kind: 'offline' }
  | { kind: 'error'; message: string }
export type VaultNotice = { path: string } & (
  | { kind: 'merged' | 'restored' | 'updated' | 'deleted' }
  | { kind: 'conflict'; conflictPath: string }
  | { kind: 'unreadable'; count: number }
  /** The server does not hand them out now. `path` is one of them. */
  | { kind: 'locked'; count: number }
  /** Topaz cannot use their names. `path` is one of them. */
  | { kind: 'skipped'; count: number }
  /** It changed elsewhere, so it was not deleted. */
  | { kind: 'kept' }
  /** The server does not allow the change. */
  | { kind: 'refused' }
  /** The name was taken in the meantime. */
  | { kind: 'renamed'; to: string }
)

/** Stands for a text, to recognize it later without keeping all of it. */
export function markOf(text: string): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57]
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ a >>> 16, 2246822507) ^ Math.imul(b ^ b >>> 13, 3266489909)
  b = Math.imul(b ^ b >>> 16, 2246822507) ^ Math.imul(a ^ a >>> 13, 3266489909)
  return `${text.length.toString(36)}-${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`
}
/** So many texts without an answer are remembered. */
export const MOST_TRIED = 20
/** In the plan instead of an ETag: the texts of a deleted note that may have reached the server, after its last known version. */
const SENT = 'sent '

/** An ETag no server ever hands out, so the next save is checked against the current version. */
const STALE = '"topaz-stale"'
const READ_BATCH = 40
/** So many notes that vanish at once, and with them most of the vault, look like a problem of the server. */
const MANY_GONE = 10
/** Longest break between two tries to reach the server. */
const LONGEST = 60_000
/** Without connection or login nothing else would work either. */
const hopeless = (e: unknown): boolean => !(e instanceof ApiError) || e.status === 0 || e.status === 401
const isNote = (path: string) => /\.md$/i.test(path)
const within = (folder: string) => (path: string) => path.startsWith(folder + '/')
const TYPES: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', pdf: 'application/pdf',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
})

interface Message {
  puts: Note[]; deletes: Map<string, number>; moved: [from: string, to: string][]
  folders: string[]; files: FileList; plan: PlanChanges
}

/**
 * The whole vault on this device. Edits land here first and are kept in IndexedDB,
 * so everything works offline. `sync` exchanges changes with the server.
 *
 * Moving, deleting and adding files and folders happens here at once too. What the server has to do is worked out from the
 * difference: each note knows its place there (`base.at`), and the rest is in the plan, which has these entries:
 *   gone <path there>   a note or file to delete, with the version that was seen here, or with what was sent and not answered
 *   file <path here>    a file that was moved, with its place on the server
 *   up <path here>      a file that was added, with its number in `Uploads`
 *   new <folder>, old <folder>   with "asked" if the server may have done it already
 *   went <path there>   what the server was asked to move, and where to, until it has answered
 *   sent <path there>   a file that was sent there, with its number and size, until the server has answered
 */
export class Vault {
  notes = new Map<string, Note>()
  folders: string[] = []
  files: FileList = new Map()
  /** When each note was last changed, for the search. */
  times = new Map<string, number>()
  /** How large the files are, as of the last look at the server. */
  sizes = new Map<string, number>()
  state: SyncState = { kind: 'syncing' }
  /** Goes up when notes appear, vanish or are renamed. */
  listVersion = 0
  /** Goes up with every change of a text. Listeners hear of it with a short delay. */
  textVersion = 0
  onNotice: (n: VaultNotice) => void = () => {}
  /** Notes that the server suddenly no longer has. They stay here until the user has decided. */
  missing: string[] = []
  #letGo = false
  #failures = 0

  #name: string
  #remote: Remote
  #db: LocalDb
  #listeners = new Set<() => void>()
  #watchers = new Set<(path: string, text: string) => void>()
  #channel: BroadcastChannel
  #unwritten = new Set<string>()
  /** Paths where a note was, with the last revision known here. */
  #left = new Map<string, number>()
  #plan: Plan = new Map()
  #planChanges: PlanChanges = new Map()
  #moved: [from: string, to: string][] = []
  /** The note that is being saved. The path follows if it is moved meanwhile, and is null if it is deleted. */
  #sending: { path: string | null } | null = null
  #uploads: Uploads
  /** What the server did not delete because it has another version. Or because it is gone already, which the next look at it tells. */
  #refusedDeletes = new Set<string>()
  /** Addresses of files that are only on this device, by their number in `Uploads`. */
  #blobs = new Map<string, string>()
  #writeTimer: ReturnType<typeof setTimeout> | undefined
  #writing: Promise<void> = Promise.resolve()
  #writeFailed = false
  #syncTimer: ReturnType<typeof setTimeout> | undefined
  #running: Promise<boolean> | null = null
  #pullWanted = false
  #fullWanted = false
  #unreadable = new Map<string, string | null>()
  /** Asked for again each time, but the user is told only once. */
  #locked = new Set<string>()
  /** The user was told that these are missing. */
  #skipped = new Set<string>()
  #links: { version: number; text: number; names: string; index: LinkIndex; files: LinkIndex } | null = null
  #connections: { version: string; value: Connections } | null = null
  #textTimer: ReturnType<typeof setTimeout> | undefined
  #closed = false
  #delay: number

  static async open(name: string, remote: Remote, delay = 1000): Promise<Vault> {
    return new Vault(name, remote, delay, await LocalDb.open(name), await Uploads.open(name)).#load()
  }
  private constructor(name: string, remote: Remote, delay: number, db: LocalDb, uploads: Uploads) {
    this.#uploads = uploads
    this.#name = name
    this.#remote = remote
    this.#delay = delay
    this.#db = db
    this.#channel = new BroadcastChannel(name)
    this.#channel.onmessage = e => void this.#fromOtherWindow(e.data as Message)
  }
  async #load() {
    const { notes, folders, files, times, plan } = await this.#db.load()
    this.#plan = plan
    if (this.#planned('up').length) for (const [id, file] of await this.#uploads.all()) this.#showBlob(id, file)
    this.files = files
    this.times = times
    // The browser reads a text and what the server has of it as two copies. One takes half the memory, and is compared at once.
    for (const n of notes) this.notes.set(n.path, n.base && n.base.content === n.text ? { ...n, text: n.base.content } : n)
    this.folders = folders
    return this
  }

  subscribe = (fn: () => void) => { this.#listeners.add(fn); return () => { this.#listeners.delete(fn) } }
  #changed() { for (const fn of this.#listeners) fn() }
  /** Tells when the text of a note was replaced from outside of its editor. */
  watchTexts(fn: (path: string, text: string) => void) { this.#watchers.add(fn); return () => { this.#watchers.delete(fn) } }
  #replaced(path: string, text: string) { for (const fn of this.#watchers) fn(path, text) }
  #setState(s: SyncState) { this.state = s; this.#changed() }

  #index() {
    const old = this.#links
    if (old?.version === this.listVersion && old.text === this.textVersion) return old
    const aliases = [...this.notes.values()].flatMap(n => aliasesOf(n).map((a): [string, string] => [a, n.path]))
    const names = aliases.join('\n')
    if (old?.version === this.listVersion && old.names === names) { old.text = this.textVersion; return old }
    return (this.#links = { version: this.listVersion, text: this.textVersion, names, index: new LinkIndex(this.notes.keys(), aliases), files: new LinkIndex(this.files.keys()) })
  }
  get links(): LinkIndex { return this.#index().index }
  /** Which notes link to which. */
  get connections(): Connections {
    const version = `${this.listVersion} ${this.textVersion}`
    if (this.#connections?.version !== version) this.#connections = { version, value: connect(this.notes, this.links) }
    return this.#connections!.value
  }
  /** Finds an image or other file as Obsidian does: by name, by path, or relative to the note. */
  findFile(target: string, source: string): string | null {
    const exact = fromHere(target, source)
    if (exact !== null && this.files.has(exact)) return exact
    const t = target.replace(/^(\.\.?\/)+/, '')
    return t ? this.#index().files.resolve(t, source) : null
  }
  /** Address of a file on the server. It contains the version, so the browser can keep the file. */
  fileUrl(path: string, etag = this.files.get(path) ?? ''): string {
    const here = this.#blobs.get(this.#plan.get('up ' + path) ?? '')
    return here ?? `/api/attachment?path=${encodeURIComponent(this.#plan.get('file ' + path) ?? path)}&v=${encodeURIComponent(etag)}`
  }
  /** Files that were just added on the server. */
  addFiles(paths: string[]) {
    for (const p of paths) if (!this.files.has(p)) this.files.set(p, null)
    this.#listChanged()
    this.#schedule(0, true)
  }
  /** Where the server has this file, which may be elsewhere until a move has arrived there. Null if it does not have it yet. */
  placeOf(path: string): string | null { return !this.files.get(path) || this.#plan.has('up ' + path) ? null : this.#plan.get('file ' + path) ?? path }
  /** The server has a new version of this file, which was made here. */
  fileSaved(path: string, etag: string, size: number) {
    // It may have been moved or deleted here in the meantime.
    if (!this.files.has(path)) return
    this.files = new Map(this.files).set(path, etag)
    this.sizes.set(path, size)
    this.#touch(null)
    this.#listChanged()
    this.#storeNow()
  }
  /** Adds a file at once, also offline. Answers with its path, which has a number if the name is taken. */
  async addFile(path: string, file: Blob): Promise<string> {
    const problem = pathProblem(path)
    if (problem) throw new Error(problem)
    const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('')
    await this.#uploads.put(id, file)
    const to = this.#taken(path) ? this.#freeName(path) : path
    this.#showBlob(id, file)
    this.files.set(to, null)
    this.#note('up', to, id)
    this.#listChanged()
    this.#storeNow()
    this.#schedule(0)
    return to
  }
  #showBlob(id: string, file: Blob) {
    // Of anything else the browser only offers a download, so that a page in the vault cannot run in here.
    if (!this.#blobs.has(id)) this.#blobs.set(id, URL.createObjectURL(file.slice(0, file.size, this.#typeOf(id, file))))
  }
  #typeOf(id: string, file: Blob): string {
    const path = this.#planned('up').find(([, i]) => i === id)?.[0] ?? (file as File).name ?? ''
    const ext = /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase()
    if (ext && TYPES[ext]) return TYPES[ext]!
    const kind = mediaKind(path)
    if (kind === 'audio' || kind === 'video') {
      const clean = file.type.split(';')[0]!.trim().toLowerCase()
      return clean.startsWith(kind + '/') && /^[a-z]+\/[a-z0-9.+-]+$/.test(clean) ? clean : `${kind}/${ext ?? 'octet-stream'}`
    }
    return 'application/octet-stream'
  }
  /** Notes and other changes that are only on this device. */
  get waiting(): number {
    // A deleted note and its last text are one change.
    let n = this.#plan.size - this.#planned('last').filter(([path]) => this.#plan.has('gone ' + path)).length - this.#planned('went').length - this.#planned('sent').length + this.#leftBehind().length
    for (const note of this.notes.values()) if (isWaiting(note)) n++
    return n
  }
  /** Closing the page now would lose text. */
  get atRisk() { return this.#unwritten.size > 0 || this.#planChanges.size > 0 || (this.#writeFailed && this.waiting > 0) }
  /** The last try to store something on this device did not work. It is tried again every few seconds. */
  get storeFailed() { return this.#writeFailed }
  /** Notes whose text is neither stored on this device nor on the server. */
  get unstored(): Note[] { return [...this.#unwritten].flatMap(p => { const n = this.notes.get(p); return n && isWaiting(n) ? [n] : [] }) }

  // ---- Changes made on this device ----

  edit(path: string, text: string) {
    const n = this.notes.get(path)
    if (!n || n.text === text) return
    const was = isDirty(n)
    this.times.set(path, Date.now())
    this.#set({ ...n, text })
    if (isDirty(this.notes.get(path)!) !== was) this.#changed()
    this.#schedule(this.#delay)
  }

  /** Changes a note from outside the editor, e.g. after a flashcard review. */
  update(path: string, change: (text: string) => string) {
    const n = this.notes.get(path)
    if (!n) return
    const text = change(n.text)
    if (text === n.text) return
    this.edit(path, text)
    this.#storeNow()
    this.#replaced(path, text)
    this.#changed()
  }

  /** Creates a note at once, also offline. */
  create(path: string, text = '') {
    this.#checkNew(path)
    // It is back, so nothing of it was deleted.
    if (this.#plan.has('last ' + path)) this.#note('last', path, null)
    this.times.set(path, Date.now())
    this.#set({ path, text, base: null })
    this.#listChanged()
    this.#storeNow()
    this.#schedule(0)
  }

  rename(from: string, to: string) { this.move(new Map([[from, to]])) }

  /** Moves notes and files at once, also offline, and changes the links to them. Nothing happens if one of them cannot be moved. */
  move(moves: ReadonlyMap<string, string>) {
    const real = new Map([...moves].filter(([from, to]) => from !== to))
    const names = new Set<string>()
    for (const [from, to] of real) {
      if (!this.notes.has(from) && !this.files.has(from)) throw new Error(t`This note no longer exists`)
      if (isNote(from) !== isNote(to)) throw new Error(t`The end of a file name has to stay the same`)
      this.#checkNew(to, real)
      if (names.has(to.toLowerCase())) throw new Error(t`There is more than one “${to.split('/').at(-1)!}”`)
      names.add(to.toLowerCase())
    }
    if (!real.size) return
    this.#move(real)
    this.#storeNow()
    this.#schedule(0)
  }
  #move(moves: ReadonlyMap<string, string>) {
    const texts = relink(this.notes.values(), moves, this.files.keys())
    const notes = [...moves].flatMap(([from, to]) => { const note = this.notes.get(from); return note ? [{ note, from, to, time: this.times.get(from) }] : [] })
    const files = [...moves].flatMap(([from, to]) => (this.files.has(from) ? [{ from, to, etag: this.files.get(from)!, there: this.#plan.get('file ' + from), up: this.#plan.get('up ' + from) }] : []))
    // First they all leave, so that two can change places.
    for (const { from } of notes) this.#delete(from)
    for (const { from, there, up } of files) {
      this.files.delete(from)
      if (there !== undefined) this.#note('file', from, null)
      if (up !== undefined) this.#note('up', from, null)
    }
    for (const { note, from, to, time } of notes) {
      this.times.set(to, time ?? Date.now())
      this.#set({ path: to, text: note.text, tried: note.tried, base: note.base && this.#baseAt(note.base, note.base.at ?? from, to) })
    }
    for (const { from, to, etag, there = from, up } of files) {
      this.files.set(to, etag)
      if (up !== undefined) this.#note('up', to, up)
      else if (there !== to) this.#note('file', to, there)
    }
    const sending = this.#sending?.path
    if (sending && moves.has(sending)) this.#sending!.path = moves.get(sending)!
    this.#moved.push(...moves)
    this.#listChanged()
    for (const [path, text] of texts) {
      this.edit(path, text)
      this.#replaced(path, text)
    }
  }
  #baseAt({ content, etag }: Base, there: string, here: string): Base { return there === here ? { content, etag } : { content, etag, at: there } }

  /** Moves or renames a folder with all that is in it. */
  moveFolder(from: string, to: string) {
    if (from === to) return
    const problem = pathProblem(to)
    if (problem) throw new Error(problem)
    if (within(from)(to)) throw new Error(t`A folder cannot be moved into itself`)
    if (to.toLowerCase() !== from.toLowerCase() && this.#hasFolder(to)) throw new Error(t`A folder with this name already exists`)
    const inside = within(from)
    const next = (path: string) => to + path.slice(from.length)
    const moves = new Map([...this.notes.keys(), ...this.files.keys()].filter(inside).map(p => [p, next(p)]))
    for (const to of moves.values()) this.#checkNew(to, moves)
    const folders = this.#foldersIn(from)
    for (const f of folders) this.#forgetFolder(f)
    for (const f of folders) this.#newFolder(next(f))
    this.#move(moves)
    this.#listChanged()
    this.#storeNow()
    this.#schedule(0)
  }

  /** Deletes notes and files at once, also offline. The server only deletes the version that was seen here. */
  remove(paths: string | Iterable<string>) {
    const list = typeof paths === 'string' ? [paths] : [...paths]
    if (list.some(p => this.files.get(p) === null && !this.#plan.has('up ' + p))) throw new Error(t`This file is not ready yet. Try again in a moment`)
    for (const path of list) {
      const note = this.notes.get(path)
      const base = note?.base
      if (note) {
        if (isDirty(note) && note.text.trim()) this.#note('last', path, note.text)
        // Without a known version, the text tells whether it is the one that was seen here.
        const place = base ? base.at ?? path : note.tried?.at
        if (place !== undefined && (note.tried || base?.etag === STALE)) this.#note('gone', place, SENT + [base?.etag ?? '', ...(base ? [markOf(base.content)] : []), ...(note.tried?.of ?? [])].join('\n'))
        else if (base) this.#note('gone', base.at ?? path, base.etag)
        if (this.#sending?.path === path) this.#sending.path = null
        this.#delete(path)
      } else if (this.files.has(path)) {
        const up = this.#plan.get('up ' + path)
        if (up !== undefined) { this.#note('up', path, null); this.#dropBlob(up) }
        else this.#note('gone', this.#plan.get('file ' + path) ?? path, this.files.get(path)!)
        if (this.#plan.has('file ' + path)) this.#note('file', path, null)
        this.files.delete(path)
      }
    }
    this.#listChanged()
    this.#storeNow()
    this.#schedule(0)
  }
  /** Deletes a folder with all that is in it. If something else turns up in it on the server, it stays there. */
  removeFolder(path: string) {
    const folders = this.#foldersIn(path)
    this.remove([...this.notes.keys(), ...this.files.keys()].filter(within(path)))
    for (const f of folders) this.#forgetFolder(f)
    this.#listChanged()
    this.#storeNow()
  }
  /** Creates a folder at once, also offline. */
  createFolder(path: string) {
    const problem = pathProblem(path)
    if (problem) throw new Error(problem)
    this.#newFolder(path)
    this.#listChanged()
    this.#storeNow()
    this.#schedule(0)
  }
  #hasFolder(path: string) {
    const same = path.toLowerCase()
    return this.folders.some(f => f.toLowerCase() === same) || [...this.notes.keys(), ...this.files.keys()].some(p => within(same)(p.toLowerCase()))
  }
  #newFolder(path: string) {
    for (let f = path; f && !this.folders.includes(f); f = folderOf(f)) {
      this.folders.push(f)
      const old = this.#plan.get('old ' + f)
      if (old !== undefined) this.#note('old', f, null)
      if (old !== '') this.#note('new', f, old ?? '')
    }
    this.folders.sort()
  }
  #forgetFolder(path: string) {
    // One that is only there because of a note may not be on the server yet.
    const made = this.#plan.get('new ' + path) ?? (this.folders.includes(path) ? undefined : this.#plan.get('old ' + path) ?? 'asked')
    this.folders = this.folders.filter(f => f !== path)
    if (this.#plan.has('new ' + path)) this.#note('new', path, null)
    if (made !== '') this.#note('old', path, made ?? '')
  }
  /** A folder and those in it, also if they are only there because of a note or file. */
  #foldersIn(path: string): string[] {
    const inside = within(path)
    const all = new Set(this.folders.filter(f => f === path || inside(f)))
    for (const p of [...this.notes.keys(), ...this.files.keys()]) for (let f = folderOf(p); f === path || inside(f); f = folderOf(f)) all.add(f)
    return [...all]
  }

  #note(kind: 'gone' | 'last' | 'file' | 'up' | 'new' | 'old' | 'went' | 'sent', path: string, value: string | null) {
    const key = kind + ' ' + path
    applyPlan(this.#plan, new Map([[key, value]]))
    this.#planChanges.set(key, value)
    this.#touch(null)
  }
  #planned(kind: 'gone' | 'last' | 'file' | 'up' | 'new' | 'old' | 'went' | 'sent'): [path: string, value: string][] {
    return [...this.#plan].filter(([k]) => k.startsWith(kind + ' ')).map(([k, v]) => [k.slice(kind.length + 1), v])
  }

  #checkNew(path: string, leaving: ReadonlyMap<string, string> = new Map()) {
    const problem = pathProblem(path)
    if (problem) throw new Error(problem)
    if (this.#taken(path, leaving)) throw new Error(isNote(path) ? t`A note with this name already exists` : t`A file with this name already exists`)
  }
  /** Phones and Windows treat "note" and "Note" as the same file. */
  #taken(path: string, leaving: ReadonlyMap<string, string> = new Map()) {
    const same = path.toLowerCase()
    for (const p of isNote(path) ? this.notes.keys() : this.files.keys()) if (p.toLowerCase() === same && !leaving.has(p)) return true
    return false
  }
  #freeName(path: string, tried: ReadonlySet<string> = new Set()): string {
    const [, stem, end] = /^(.*?)(\.[^./]*)?$/.exec(path)!
    for (let n = 2; ; n++) { const p = `${stem} ${n}${end ?? ''}`; if (!this.#taken(p) && !tried.has(p)) return p }
  }

  // ---- Sync ----

  /** Sends local changes and, with `pull`, fetches what is new. Resolves to false if the server could not be reached. */
  sync(pull = true, full = false): Promise<boolean> {
    clearTimeout(this.#syncTimer)
    this.#pullWanted ||= pull
    this.#fullWanted ||= full
    this.#running ??= this.#exclusive(() => this.#syncAll()).finally(() => { this.#running = null })
      // Asked for while the list was already on its way, which may be older than what somebody is waiting for.
      .then(ok => (ok && this.#pullWanted ? this.sync(false) : ok))
    return this.#running
  }

  #schedule(ms: number, pull = false) {
    if (this.#closed) return
    this.#pullWanted ||= pull
    clearTimeout(this.#syncTimer)
    this.#syncTimer = setTimeout(() => void this.sync(false), ms)
  }

  /** One window at a time. Browsers offer locks only over HTTPS; without them the ETag checks still protect the data. */
  #exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.#tail.then(() => (globalThis.navigator?.locks ? navigator.locks.request(this.#name, fn) as Promise<T> : fn()))
    this.#tail = run.catch(() => {})
    return run
  }
  #tail: Promise<unknown> = Promise.resolve()

  async #syncAll(): Promise<boolean> {
    if (this.#closed) return false
    try {
      this.#setState({ kind: 'syncing' })
      await this.#settle()
      let failure = await this.#arrange()
      for (let round = 0; round < 5; round++) {
        // One whose place on the server is not free yet has to wait.
        const held = this.#held()
        const dirty = [...this.notes.values()].filter(n => isDirty(n) && !n.base?.at && !held.has(n.path))
        if (!dirty.length) break
        for (const n of dirty) {
          try {
            await this.#push(n.path)
          } catch (e) {
            // A problem with one note must not hold up the others.
            if (!(e instanceof ApiError) || [0, 401, 502].includes(e.status)) throw e
            failure = e
          }
        }
        if (failure) break
      }
      if (this.#pullWanted) {
        this.#pullWanted = false
        try { await this.#pull() } catch (e) { this.#pullWanted = true; throw e }
      }
      if (failure) throw failure
      this.#failures = 0
      this.#setState({ kind: 'synced' })
      if (this.waiting) this.#schedule(this.#delay)
      return true
    } catch (e) {
      const offline = e instanceof ApiError && e.status === 0
      this.#setState(offline ? { kind: 'offline' } : { kind: 'error', message: problemOf(e) })
      // The longer it fails, the longer the breaks, or a phone on the road would only empty its battery.
      this.#schedule(Math.min(this.#delay * 5 * 2 ** this.#failures++, Math.max(LONGEST, this.#delay * 5)))
      return false
    }
  }

  /** Files that were deleted here after they had been sent. They may be on the server. */
  #leftBehind() {
    const ids = new Set(this.#planned('up').map(([, id]) => id))
    return this.#planned('sent').filter(([, sent]) => !ids.has(sent.split(' ')[0]!))
  }
  /** Finds out whether what was sent without an answer has arrived. Otherwise it would look like a change by somebody else. */
  async #settle() {
    if (this.#planned('went').length || this.#leftBehind().length) {
      const there = new Map((await this.#remote.tree(false)).map(e => [e.path, e]))
      for (const [from, to] of this.#planned('went')) {
        if (!there.has(from) && there.has(to)) this.#allPlaced(from, to)
        this.#note('went', from, null)
      }
      for (const [path, sent] of this.#leftBehind()) {
        const e = there.get(path)
        if (e?.type === 'file' && e.etag && e.size === Number(sent.split(' ')[1]) && !this.#plan.has('gone ' + path)) this.#note('gone', path, e.etag)
        this.#note('sent', path, null)
      }
    }
    /** Where it can be. It may have been moved there without an answer, too. */
    const placesOf = (n: Note) => [...new Set([n.tried!.at, ...(n.base?.at ? [n.base.at, n.path] : [])])]
    const unsure = [...this.notes.values()].filter(n => n.tried)
    const paths = [...new Set(unsure.flatMap(placesOf))]
    for (let i = 0; i < paths.length; i += READ_BATCH) {
      const there = new Map((await this.#remote.read(paths.slice(i, i + READ_BATCH))).map(r => [r.path, r]))
      // As they are now, because they may have changed during the question.
      for (const n of [...this.notes.values()]) {
        if (!n.tried) continue
        for (const at of placesOf(n)) {
          const r = there.get(at)
          if (!r || 'error' in r || !n.tried.of.includes(markOf(r.content))) continue
          this.#set({ ...n, tried: undefined, base: this.#baseAt({ content: r.content, etag: r.etag }, at, n.path) })
          this.#foldersFor(at)
          break
        }
      }
    }
  }
  /** Deletes a note there. If its last text was sent without an answer, both versions are the ones that were seen here. */
  async #removeThere(path: string, etag: string) {
    if (!etag.startsWith(SENT)) return this.#remote.remove(path, etag)
    const [known, ...marks] = etag.slice(SENT.length).split('\n')
    const [there] = await this.#remote.read([path])
    if (!there || 'error' in there) throw new ApiError(there?.status ?? 404, there?.error ?? '')
    if (there.etag !== known && !marks.includes(markOf(there.content))) throw new ApiError(409, '')
    return this.#remote.remove(path, there.etag)
  }

  /** Paths on the server where something is that has yet to be moved away or deleted. */
  #held(): Set<string> {
    const held = new Set([...this.#planned('gone').map(([path]) => path), ...this.#leftBehind().map(([path]) => path), ...this.#planned('file').map(([, there]) => there)])
    for (const n of this.notes.values()) if (n.base?.at) held.add(n.base.at)
    return held
  }
  #pendingMoves(): { from: string; to: string }[] {
    return [...[...this.notes.values()].flatMap(n => (n.base?.at ? [{ from: n.base.at, to: n.path }] : [])), ...this.#planned('file').map(([to, from]) => ({ from, to }))]
  }
  /** Something on the server is now at `to`, or nobody knows where if that is null. */
  #placed(from: string, to: string | null) {
    // Without another place, it was taken back here to where the server no longer has it.
    const n = [...this.notes.values()].find(n => n.base?.at === from) ?? [this.notes.get(from)].find(n => n?.base && !n.base.at)
    if (n) return this.#set({ ...n, base: to === null ? { content: n.base!.content, etag: STALE } : this.#baseAt(n.base!, to, n.path) })
    const file = this.#planned('file').find(([, there]) => there === from)?.[0] ?? (this.files.has(from) && !this.#plan.has('file ' + from) && !this.#plan.has('up ' + from) ? from : undefined)
    if (file !== undefined) return this.#note('file', file, to === file ? null : to)
    // Deleted here while the server was moving it.
    const etag = this.#plan.get('gone ' + from)
    if (etag === undefined || to === null) return
    this.#note('gone', from, null)
    this.#note('gone', to, etag)
  }

  /** The server has something at this path, and so all folders above it. Those that nobody has here any more are deleted if they are empty. */
  #foldersFor(path: string) {
    for (let f = folderOf(path); f && !this.folders.includes(f); f = folderOf(f)) {
      if (this.#plan.has('old ' + f)) continue
      if (this.#hasFolder(f)) { this.folders = [...this.folders, f].sort(); this.#note('new', f, null) } else this.#note('old', f, '')
    }
  }
  /** Files that may have arrived in a folder have moved with it. */
  #sentMoved(from: string, to: string) {
    for (const [path, sent] of this.#planned('sent').filter(([path]) => within(from)(path))) { this.#note('sent', path, null); this.#note('sent', to + path.slice(from.length), sent) }
  }
  /** The same for a folder with all that is in it. */
  #allPlaced(from: string, to: string) {
    const there = [
      ...[...this.notes.values()].flatMap(n => (n.base ? [n.base.at ?? n.path] : [])), ...this.#planned('gone').map(([path]) => path),
      ...[...this.files.keys()].flatMap(path => (this.#plan.has('up ' + path) ? [] : [this.#plan.get('file ' + path) ?? path])),
    ]
    const folders = [...new Set([...this.folders.filter(f => !this.#plan.has('new ' + f)), ...this.#planned('old').map(([f]) => f)])].filter(f => f === from || within(from)(f))
    for (const path of new Set(there)) if (path === from || within(from)(path)) this.#placed(path, to + path.slice(from.length))
    for (const f of folders) { this.#folderGone(f); this.#folderMade(to + f.slice(from.length)) }
    this.#sentMoved(from, to)
    this.#foldersFor(to)
  }

  /** The server has this folder now. If it was deleted here in the meantime, that comes next. */
  #folderMade(path: string) {
    if (this.#plan.has('new ' + path)) this.#note('new', path, null)
    else if (!this.folders.includes(path)) this.#note('old', path, '')
  }
  /** The server no longer has this folder. If it was made again here in the meantime, that comes next. */
  #folderGone(path: string) {
    if (this.#plan.has('old ' + path)) this.#note('old', path, null)
    else if (this.folders.includes(path)) this.#note('new', path, '')
  }

  /**
   * Does on the server what was done to files and folders here. A step whose answer got lost is simply done again.
   * Answers with a problem that may be gone the next time. The texts are sent all the same.
   */
  async #arrange(): Promise<ApiError | null> {
    if (!this.#plan.size && ![...this.notes.values()].some(n => n.base?.at)) return null
    this.#pullWanted = true
    let failure: ApiError | null = null
    /** Whether the step is settled, be it that the server refuses it for good. `refused` may decide about that. */
    const step = async (path: string, run: () => Promise<unknown>, refused: (status: number) => boolean | undefined = () => undefined): Promise<boolean> => {
      // A window that is closed cannot remember the answer.
      if (this.#closed) throw new ApiError(0, '')
      try { await run(); return true } catch (e) {
        if (hopeless(e)) throw e
        const { status } = e as ApiError
        const settled = refused(status)
        if (settled) return true
        if (settled === undefined && status === 403) { this.onNotice({ kind: 'refused', path }); return true }
        failure = e as ApiError
        return false
      }
    }

    for (const [path, etag] of this.#planned('gone')) {
      let done = true
      const settled = await step(path, () => (isNote(path) ? this.#removeThere(path, etag) : this.#remote.removeFile(path, etag)), status => {
        done = false
        if (status === 409) this.#refusedDeletes.add(path)
        return status === 409 || status === 404 || undefined
      })
      if (settled && this.#plan.get('gone ' + path) === etag) { this.#note('gone', path, null); if (done) this.#foldersFor(path) }
    }

    // After the deletion, so that this is the newest text. A server that does not want it must not hold up the rest.
    for (const [path, text] of this.#planned('last')) {
      const settled = await step(path, async () => this.#remote.keepDeleted?.(path, text), status => (status < 500 && status !== 429) || undefined)
      if (settled && this.#plan.get('last ' + path) === text) this.#note('last', path, null)
    }

    // A whole folder moves in one step if nothing of it stays behind. If the server does not want that, its files go one by one.
    for (const [from] of this.#planned('old').sort(([a], [b]) => a.length - b.length)) {
      const moves = this.#pendingMoves().filter(m => within(from)(m.from))
      const first = moves[0]
      if (!this.#plan.has('old ' + from) || !first) continue
      const to = first.to.slice(0, from.length - first.from.length)
      if (!this.#plan.has('new ' + to) || moves.some(m => m.to !== to + m.from.slice(from.length))) continue
      if ([...this.notes.values()].some(n => n.base && !n.base.at && within(from)(n.path)) || this.#planned('gone').some(([p]) => within(from)(p))) continue
      if ([...this.files.keys()].some(p => within(from)(p) && !this.#plan.has('file ' + p) && !this.#plan.has('up ' + p))) continue
      const folders = this.#planned('old').map(([f]) => f).filter(f => f === from || within(from)(f))
      if (this.#closed) throw new ApiError(0, '')
      this.#note('went', from, to)
      this.#storeNow()
      try { await this.#remote.moveFolder(from, to) } catch (e) {
        if (hopeless(e)) throw e
        if ((e as ApiError).status < 500) this.#note('went', from, null)
        continue
      }
      this.#note('went', from, null)
      // As it was before, because some of it may have been deleted or moved on here since then.
      for (const m of moves) this.#placed(m.from, to + m.from.slice(from.length))
      for (const f of folders) { this.#folderGone(f); this.#folderMade(to + f.slice(from.length)) }
      this.#sentMoved(from, to)
      this.#foldersFor(to)
    }
    for (const [path] of this.#planned('new').sort(([a], [b]) => a.length - b.length)) {
      if (await step(path, () => { if (this.#plan.has('new ' + path)) this.#note('new', path, 'asked'); this.#storeNow(); return this.#remote.createFolder(path) })) this.#folderMade(path)
    }

    const stuck = new Set<string>()
    const tried = new Set<string>()
    for (;;) {
      const moves = this.#pendingMoves()
      const sources = new Set(moves.map(m => m.from))
      const open = moves.filter(m => !stuck.has(m.from))
      // One whose new place is still taken by another waits for that one. If they all wait for each other, one steps aside.
      const next = open.find(m => !sources.has(m.to)) ?? open.find(m => !stuck.has(m.to))
      if (!next) break
      const aside = sources.has(next.to)
      const to = aside ? next.to.replace(/(\.[^./]*)?$/, end => ` (moving ${Date.now().toString(36)})${end}`) : next.to
      let there: string | null = to
      this.#note('went', next.from, to)
      this.#storeNow()
      const settled = await step(next.to, async () => { await this.#remote.move(next.from, to); this.#note('went', next.from, null) }, status => {
        if (status < 500) this.#note('went', next.from, null)
        // Either the answer got lost, or it was moved or deleted elsewhere. The next look at the server will tell.
        if (status === 404) { there = null; return true }
        const here = this.#pendingMoves().find(m => m.from === next.from)?.to
        there = next.from
        // Deleted here in the meantime.
        if (here === undefined) return true
        if (status === 403 && !this.#taken(next.from)) {
          this.#move(new Map([[here, next.from]]))
          this.onNotice({ kind: 'refused', path: next.from })
          return true
        }
        if (status !== 409 || aside || tried.size > 20) return false
        // Someone else took the name in the meantime.
        tried.add(next.to)
        if (here !== next.to) return true
        const free = this.#freeName(here, tried)
        this.#move(new Map([[here, free]]))
        this.onNotice({ kind: 'renamed', path: here, to: free })
        return true
      })
      if (!settled) stuck.add(next.from)
      else if (there !== next.from) { this.#placed(next.from, there); if (there) this.#foldersFor(there) }
      if (this.#pendingMoves().some(m => m.from === next.from && m.to === next.to)) stuck.add(next.from)
    }
    for (const [path] of this.#planned('old').sort(([a], [b]) => b.length - a.length)) {
      // What is still in it goes first, in the next round.
      if ([...this.#held()].some(within(path))) continue
      // If there is something else in it, it stays, and the next look at the server brings it back here.
      if (await step(path, () => { this.#note('old', path, 'asked'); this.#storeNow(); return this.#remote.removeFolder(path) }, status => status === 404 || status === 409 || undefined)) this.#folderGone(path)
    }

    for (const [path, id] of this.#planned('up')) {
      const file = await this.#uploads.get(id)
      // Without an answer it goes to the same place again, even if it has another name by now. The server knows it then.
      const at = this.#planned('sent').find(([, sent]) => sent.startsWith(id + ' '))?.[0] ?? path
      // Another file is still there, or may be, and moves away in the next round.
      const other = this.#plan.get('sent ' + at)
      if (this.#held().has(at) || (other && !other.startsWith(id + ' '))) continue
      let there = at
      if (file) {
        this.#note('sent', at, `${id} ${file.size}`)
        this.#storeNow()
        if (!await step(path, async () => { there = (await this.#remote.attach(at, file)).path }, status => { if (status < 500) this.#note('sent', at, null); return false })) continue
        this.#note('sent', at, null)
        // Deleted here meanwhile. The next look at the server tells which version it has.
        if (!this.#planned('up').some(([, i]) => i === id)) this.#note('sent', there, `${id} ${file.size}`)
      }
      const now = this.#planned('up').find(([, i]) => i === id)?.[0]
      this.#dropBlob(id)
      this.#foldersFor(at)
      if (now === undefined) continue
      this.#note('up', now, null)
      if (now === there) continue
      this.#note('file', now, there)
      // The server gave it a number. A name that was chosen here meanwhile stays.
      if (now === at && !this.#taken(there)) this.#move(new Map([[now, there]]))
    }
    return failure
  }
  #dropBlob(id: string) {
    const url = this.#blobs.get(id)
    this.#blobs.delete(id)
    // It may still be on the screen.
    if (url) setTimeout(() => URL.revokeObjectURL(url), 60_000)
    void this.#uploads.delete(id).catch(() => { /* it is only left over */ })
  }

  async #push(path: string) {
    const sent = this.notes.get(path)
    if (!sent || !isDirty(sent)) return
    if (this.#closed) throw new ApiError(0, '')
    // Before the answer, because the app may be closed until then. It is the same edit, so the revision stays.
    const before = sent.tried?.at === path ? sent.tried.of : []
    this.notes.set(path, { ...sent, tried: { at: path, of: [...before.filter(x => x !== markOf(sent.text)), markOf(sent.text)].slice(-MOST_TRIED) } })
    this.#touch(path)
    this.#storeNow()
    const sending = (this.#sending = { path } as { path: string | null })
    let r: SaveResult
    try {
      r = await this.#remote.save({ path, content: sent.text, baseEtag: sent.base?.etag ?? null, baseContent: sent.base?.content ?? '' })
    } finally { this.#sending = null }
    this.#foldersFor(path)
    if (sending.path === null) {
      // Deleted here meanwhile. What came from elsewhere in that moment was not meant, so it stays.
      if (r.content === sent.text) return this.#note('gone', path, r.etag)
      this.#pullWanted = true
      if (this.#plan.has('gone ' + path)) this.#note('gone', path, null)
      return this.onNotice({ kind: 'kept', path })
    }
    const found = this.notes.get(sending.path)
    if (!found) return
    const now = { ...found, tried: undefined }
    const server = this.#baseAt(r, path, now.path)
    if (now.text !== sent.text && (found.base?.etag !== sent.base?.etag || found.base?.content !== sent.base?.content)) {
      // Without locks, another window may have replaced the note meanwhile. Its text does not descend
      // from what was sent here, so it keeps the base it came with.
      this.#set(now)
      this.#pullWanted = true
    } else if (r.content === sent.text) {
      this.#set({ ...now, base: server })
    } else if (now.text === sent.text) {
      this.#set({ ...now, text: r.content, base: server })
      this.#replaced(now.path, r.content)
    } else {
      // Typed on while saving, and the server has a different text now. The text here descends
      // from what was sent, so that becomes the base, and the next save merges properly.
      this.#set({ ...now, base: this.#baseAt({ content: sent.text, etag: STALE }, path, now.path) })
    }
    // Otherwise it would be sent again as new after a reload, and come back if it was deleted elsewhere in the meantime.
    this.#storeNow()
    if (r.status === 'conflict') {
      this.#pullWanted = true
      this.onNotice({ kind: 'conflict', path, conflictPath: r.conflictPath })
    } else if (r.status !== 'saved') this.onNotice({ kind: r.status, path })
  }

  async #pull() {
    const before = new Map(this.notes)
    const beforeFiles = new Map(this.files)
    const full = this.#fullWanted
    const all = await this.#remote.tree(full)
    const tree = all.filter(e => e.type !== 'skipped')
    const skipped = all.filter(e => e.type === 'skipped' && !this.#skipped.has(e.path)).map(e => e.path)
    if (full) this.#fullWanted = false
    for (const path of this.#refusedDeletes) if (tree.some(e => e.path === path)) this.onNotice({ kind: 'kept', path })
    this.#refusedDeletes.clear()
    const held = this.#held()
    const there = tree.filter(e => e.type === 'file' && !held.has(e.path))
    const remote = new Map(there.filter(e => isNote(e.path)).map(e => [e.path, e.etag]))
    const folders = [...new Set([...tree.filter(e => e.type === 'folder' && !this.#plan.has('old ' + e.path)).map(e => e.path), ...this.#planned('new').map(([f]) => f)])].sort()
    let listChanged = folders.join('\n') !== this.folders.join('\n')
    this.folders = folders
    const etags = new Map(tree.map(e => [e.path, e.etag]))
    const files: FileList = new Map(there.filter(e => !isNote(e.path)).map(e => [e.path, e.etag]))
    for (const [path, at] of this.#planned('file')) if (etags.has(at)) files.set(path, etags.get(at)!); else this.#note('file', path, null)
    for (const [path] of this.#planned('up')) files.set(path, null)
    const sizes = new Map(tree.filter(e => e.type === 'file').map(e => [e.path, e.size]))
    // Keep file ETags updated locally via fileSaved() while tree() was in flight.
    for (const [p, cur] of this.files) {
      if (cur && cur !== beforeFiles.get(p) && files.get(p) === beforeFiles.get(p)) {
        files.set(p, cur)
        if (this.sizes.has(p)) sizes.set(p, this.sizes.get(p)!)
      }
    }
    this.sizes = sizes
    if (files.size !== this.files.size || [...files].some(([p, etag]) => this.files.get(p) !== etag)) listChanged = true
    this.files = files

    const gone = [...before].filter(([path, n]) => !remote.has(path) && !isWaiting(n) && this.notes.get(path) === n).map(([path]) => path)
    // An empty folder on the server, for example after a wrong restore or a disk that is not there, must not empty the devices, too.
    // Renaming a large folder elsewhere is no such case, because the server then has as many notes as before.
    const suspicious = !this.#letGo && gone.length >= MANY_GONE && remote.size < before.size / 2
    this.#letGo = false
    this.missing = suspicious ? gone : []
    if (!suspicious) for (const path of gone) {
      this.#delete(path)
      listChanged = true
      this.onNotice({ kind: 'deleted', path })
    }

    const wanted = [...remote].filter(([path, etag]) => {
      const n = before.get(path)
      if (!n) return !this.#unreadable.has(path) || this.#unreadable.get(path) !== etag
      return !isWaiting(n) && n.base!.etag !== etag
    }).map(([path]) => path)
    let unreadable = 0
    const locked: string[] = []
    for (let i = 0; i < wanted.length; i += READ_BATCH) {
      if (wanted.length > READ_BATCH) this.#setState({ kind: 'syncing', done: i, total: wanted.length })
      for (const r of await this.#remote.read(wanted.slice(i, i + READ_BATCH))) {
        if ('error' in r) {
          if (r.status === 415) { this.#unreadable.set(r.path, remote.get(r.path)!); unreadable++ }
          else if (r.status !== 404 && !this.#locked.has(r.path)) { this.#locked.add(r.path); locked.push(r.path) }
          continue
        }
        this.#locked.delete(r.path)
        const now = this.notes.get(r.path)
        if (now !== before.get(r.path)) continue // edited meanwhile, the next save sorts it out
        this.#set({ path: r.path, text: r.content, base: { content: r.content, etag: r.etag } })
        if (!now) listChanged = true
        else if (now.text !== r.content) {
          this.#replaced(r.path, r.content)
          this.onNotice({ kind: 'updated', path: r.path })
        }
      }
      if (listChanged) { this.#listChanged(); listChanged = false }
    }
    if (listChanged) this.#listChanged()
    let moved = false
    for (const { path, modified } of tree) {
      const n = this.notes.get(path)
      if (modified && n && !isWaiting(n) && this.times.get(path) !== modified) { this.times.set(path, modified); moved = true }
    }
    if (moved) this.#touch(null)
    if (unreadable) this.onNotice({ kind: 'unreadable', path: '', count: unreadable })
    if (locked.length) this.onNotice({ kind: 'locked', path: locked[0]!, count: locked.length })
    for (const path of skipped) this.#skipped.add(path)
    if (skipped.length) this.onNotice({ kind: 'skipped', path: skipped[0]!, count: skipped.length })
  }

  /** The notes in `missing` were deleted on purpose, so they go here as well. */
  dropMissing(): Promise<boolean> {
    this.missing = []
    this.#letGo = true
    this.#changed()
    return this.sync()
  }
  /** The server gets the notes in `missing` again. */
  sendMissing(): Promise<boolean> {
    for (const path of this.missing) {
      const n = this.notes.get(path)
      if (n && !isWaiting(n)) this.#set({ ...n, base: null })
    }
    this.missing = []
    this.#listChanged()
    this.#storeNow()
    return this.sync()
  }

  // ---- Storage on this device ----

  #set(n: Pick<Note, 'path' | 'text' | 'base' | 'tried'>) {
    const old = this.notes.get(n.path)
    const left = this.#left.get(n.path) ?? 0
    // Only an edit makes it newer. If an unsent text just gets another base, it would otherwise win over what was typed in another window a moment before.
    const same = old && old.text === n.text && isDirty(old) && isDirty(n)
    this.notes.set(n.path, {
      path: n.path, text: n.text, base: n.base,
      rev: same ? old.rev : Math.max(Date.now(), (old?.rev ?? left) + 1),
      seen: old ? (isDirty(old) ? old.rev : old.seen) : left,
      ...(n.tried && { tried: n.tried }),
    })
    if (old?.text !== n.text) this.#textChanged()
    this.#touch(n.path)
  }
  #delete(path: string) {
    const old = this.notes.get(path)
    if (old) this.#left.set(path, old.rev)
    this.notes.delete(path)
    this.times.delete(path)
    this.#touch(path)
  }
  #textChanged() {
    this.textVersion++
    this.#textTimer ??= setTimeout(() => { this.#textTimer = undefined; this.#changed() }, 250)
  }
  #listChanged() { this.listVersion++; this.#touch(null); this.#changed() }
  #touch(path: string | null) {
    if (path !== null) this.#unwritten.add(path)
    if (this.#closed) return
    this.#writeTimer ??= setTimeout(() => void this.persist(), 200)
  }

  /** For what is finished and not typed any further, so that closing the page right after it loses nothing. */
  #storeNow() {
    if (this.#closed) return
    clearTimeout(this.#writeTimer)
    this.#writeTimer = setTimeout(() => void this.persist(), 0)
  }

  /** Writes changes to IndexedDB and tells other windows. */
  persist(): Promise<void> {
    clearTimeout(this.#writeTimer)
    this.#writeTimer = undefined
    this.#writing = this.#writing.then(async () => {
      const paths = [...this.#unwritten]
      const puts = paths.flatMap(p => this.notes.get(p) ?? [])
      const deletes = new Map(paths.filter(p => !this.notes.has(p)).map(p => [p, this.#left.get(p) ?? 0]))
      const [plan, moved] = [new Map(this.#planChanges), this.#moved]
      this.#moved = []
      const { folders, files, times } = this
      const failed = this.#writeFailed
      try {
        await this.#db.write({ puts, deletes, folders, files, times, plan })
        const putByPath = new Map(puts.map(n => [n.path, n]))
        for (const p of paths) {
          const cur = this.notes.get(p)
          if (cur ? cur === putByPath.get(p) : !putByPath.has(p) && (this.#left.get(p) ?? 0) === deletes.get(p)) this.#unwritten.delete(p)
        }
        for (const [key, value] of plan) if (this.#planChanges.get(key) === value) this.#planChanges.delete(key)
        this.#writeFailed = false
        if (!this.#closed) this.#channel.postMessage({ puts, deletes, moved, folders: this.folders, files: this.files, plan } satisfies Message)
      } catch {
        this.#writeFailed = true
        this.#moved = [...moved, ...this.#moved]
      }
      if (this.#writeFailed !== failed && !this.#closed) this.#changed()
      if ((this.#unwritten.size || this.#planChanges.size) && !this.#closed) this.#writeTimer ??= setTimeout(() => void this.persist(), this.#writeFailed ? 5000 : 200)
    })
    return this.#writing
  }

  async #fromOtherWindow(m: Message) {
    const oldUps = new Map(this.#planned('up'))
    applyPlan(this.#plan, m.plan)
    // Shown further down as soon as they are known.
    const added = [...m.plan].filter(([key, id]) => id !== null && key.startsWith('up ') && !this.#blobs.has(id))
    const activeIds = new Set(this.#planned('up').map(([, id]) => id))
    for (const [key, id] of m.plan) {
      if (id === null && key.startsWith('up ')) {
        const oldId = oldUps.get(key.slice(3))
        if (oldId && !activeIds.has(oldId)) {
          const url = this.#blobs.get(oldId)
          this.#blobs.delete(oldId)
          if (url) setTimeout(() => URL.revokeObjectURL(url), 60_000)
        }
      }
    }
    const sending = this.#sending?.path
    if (sending) this.#sending!.path = new Map(m.moved).get(sending) ?? (m.deletes.has(sending) && (this.notes.get(sending)?.rev ?? 0) <= m.deletes.get(sending)! ? null : sending)
    let list = m.folders.join('\n') !== this.folders.join('\n') || m.files.size !== this.files.size || [...m.files].some(([p, etag]) => this.files.get(p) !== etag)
    this.folders = m.folders
    this.files = m.files
    for (const n of m.puts) {
      const old = this.notes.get(n.path)
      if (old && !supersedes(n, old)) { this.#touch(n.path); continue }
      // It was moved away or deleted here in the meantime.
      if (!old && (this.#left.get(n.path) ?? -1) >= n.rev) continue
      this.notes.set(n.path, n)
      if (old?.text !== n.text) this.times.set(n.path, n.rev)
      this.textVersion++
      if (!old) list = true
      else if (old.text !== n.text) this.#replaced(n.path, n.text)
    }
    for (const [p, rev] of m.deletes) {
      const old = this.notes.get(p)
      this.#left.set(p, Math.max(rev, this.#left.get(p) ?? 0))
      if (old && old.rev > rev) this.#touch(p)
      else list = this.notes.delete(p) || list
    }
    if (list) this.listVersion++
    this.#changed()
    if (!added.length) return
    for (const [, id] of added) { const file = await this.#uploads.get(id!).catch(() => undefined); if (file && !this.#closed) this.#showBlob(id!, file) }
    this.#listChanged()
  }

  async close() {
    clearTimeout(this.#syncTimer)
    clearTimeout(this.#textTimer)
    this.#closed = true
    await this.persist()
    this.#channel.close()
    this.#db.close()
    this.#uploads.close()
    for (const url of this.#blobs.values()) URL.revokeObjectURL(url)
  }
  /** Removes the vault from this device. The server keeps everything. */
  async erase() {
    await this.close()
    await LocalDb.remove(this.#name)
    await Uploads.remove(this.#name)
  }
}
