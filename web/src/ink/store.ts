import { t } from '../i18n.ts'
import { folderOf, nameOf } from '../links.ts'
import { svgOf, type Drawing } from '../drawing/drawing.ts'
import { besideName, dropInk, keepDraft, keptInk, replaced } from '../drawing/save.ts'
import { markOf, MOST_TRIED, type Vault } from '../vault.ts'
import { loadInk } from './show.ts'

interface Page {
  note: string
  /** The version of the file it comes from. */
  etag: string | null
  /** Undefined until it is loaded, null if it is none of ours. */
  drawing: Drawing | null | undefined
  /** There is no file yet. */
  fresh: boolean
  dirty: boolean
  /** What was sent without an answer so far. If the file has it now, nobody else has changed it. */
  sent?: string[]
}
interface Step { path: string; before: Drawing; after: Drawing }
export interface InkHost {
  /** The folder for files of this note, or null while the settings are loading. */
  folder(note: string): string | null
  /** The link has to lead to another file, because the old one could not be changed. */
  moved(note: string, from: string, to: string): void
  /** Nothing is left on it. */
  emptied(note: string, path: string): void
  stamp(): string
}
/** How long the pen has to rest before the file is written. Until then, every stroke is only on this device. */
const REST = 3000

/** Everything that is written by hand on the pages of notes. Each line with writing has a file of its own. */
export class InkStore {
  #vault: Vault
  #dbName: string
  #pages = new Map<string, Page>()
  #listeners = new Set<() => void>()
  #past: Step[][] = []
  #future: Step[][] = []
  /** What the eraser has changed so far. It is one step. */
  #open: Map<string, Drawing> | null = null
  #timer: ReturnType<typeof setTimeout> | undefined
  #saving: Promise<void> = Promise.resolve()
  host: InkHost | null = null
  /** Something was typed after the last stroke, so that Ctrl+Z is about the text. */
  typed = false

  constructor(vault: Vault, dbName: string) { this.#vault = vault; this.#dbName = dbName }

  subscribe = (run: () => void) => { this.#listeners.add(run); return () => { this.#listeners.delete(run) } }
  #tell() { this.version++; for (const run of [...this.#listeners]) run() }
  version = 0

  /** Strokes that were not in their files yet when the app was closed. */
  async recover() {
    for (const d of await keptInk(this.#dbName)) {
      const { path, note } = d
      if (!path || note === null || this.#pages.get(path)?.dirty) continue
      this.#pages.set(path, { note, etag: d.etag, drawing: d.drawing, fresh: !this.#vault.files.has(path), dirty: true, sent: d.sent })
    }
    if (this.#pages.size) { this.#tell(); await this.save() }
  }

  /** The file for the link in a line of a note. */
  find(target: string, note: string): string | null {
    for (const [path, p] of this.#pages) if (p.fresh && p.note === note && (path === target || nameOf(path) === nameOf(target))) return path
    return this.#vault.findFile(target, note)
  }
  drawing(path: string, note: string): Drawing | null | undefined {
    const etag = this.#vault.files.get(path) ?? null
    let p = this.#pages.get(path)
    if (!p) this.#pages.set(path, (p = { note, etag: null, drawing: undefined, fresh: false, dirty: false }))
    else if (p.dirty || p.fresh || p.drawing === undefined || p.etag === etag) return p.drawing
    // Our own file has got to the server.
    else if (p.etag === null && p.drawing) { p.etag = etag; return p.drawing }
    p.etag = etag
    const page = p
    loadInk(this.#vault.fileUrl(path)).then(d => (d?.page ? d : null), () => null).then(d => {
      if (page.dirty || page.etag !== etag) return
      page.drawing = d
      this.#tell()
    })
    return p.drawing
  }

  /** Notes or files were moved or renamed. What waits here has to go along, or it would end in a file that no note knows. */
  renamed(moves: ReadonlyMap<string, string>) {
    const now = (path: string) => moves.get(path) ?? path
    const before = [...this.#pages]
    this.#pages = new Map(before.map(([path, p]) => { p.note = now(p.note); return [now(path), p] }))
    for (const s of [...this.#past, ...this.#future].flat()) s.path = now(s.path)
    if (this.#open) this.#open = new Map([...this.#open].map(([path, d]) => [now(path), d]))
    // All leave first, so that two can change places.
    for (const [path] of before) if (moves.has(path)) void dropInk(this.#dbName, path)
    for (const [path, p] of this.#pages) if (p.dirty && p.drawing) this.#keep(path, p)
    this.#tell()
  }
  #placeOf(p: Page) { for (const [path, x] of this.#pages) if (x === p) return path; return null }

  /** A name for a new file. The link and the first stroke come right after. */
  create(note: string): { path: string; link: string } | null {
    const folder = this.host?.folder(note)
    if (folder == null) return null
    const stamp = this.host!.stamp()
    for (let n = 1; ; n++) {
      const link = `${t`Handwriting`} ${stamp}${n > 1 ? ` ${n}` : ''}.svg`
      const path = [folder, link].filter(Boolean).join('/')
      if (this.#pages.has(path) || this.#vault.findFile(link, note)) continue
      this.#pages.set(path, { note, etag: null, drawing: undefined, fresh: true, dirty: true })
      return { path, link }
    }
  }
  /** `first` is what was there before a new page has its first stroke. */
  change(path: string, after: Drawing, first?: Drawing) {
    const p = this.#pages.get(path)!
    const before = p.drawing ?? first!
    if (before === after) return
    p.drawing = after
    p.dirty = true
    if (this.#open) { if (!this.#open.has(path)) this.#open.set(path, before) } else this.#step([{ path, before, after }])
    this.#keep(path, p)
    this.#tell()
  }
  /** From here to `end`, all changes are one step. */
  begin() { this.#open = new Map() }
  end() {
    const all = this.#open
    this.#open = null
    if (all?.size) this.#step([...all].map(([path, before]) => ({ path, before, after: this.#pages.get(path)!.drawing! })))
  }
  #step(s: Step[]) { this.#past = [...this.#past, s].slice(-200); this.#future = []; this.typed = false }
  #keep(path: string, p: Page) {
    void this.#store(path, p)
    clearTimeout(this.#timer)
    // Without a connection it waits, or each time would make another file.
    this.#timer = setTimeout(() => void this.save(), REST)
  }

  #store(path: string, p: Page) { return keepDraft(this.#dbName, { id: `ink:${path}`, note: p.note, path, etag: p.etag, drawing: p.drawing!, ...(p.sent && { sent: p.sent }) }) }

  get canUndo() { return this.#past.length > 0 }
  get canRedo() { return this.#future.length > 0 }
  undo() { this.#travel(this.#past, this.#future, 'before') }
  redo() { this.#travel(this.#future, this.#past, 'after') }
  #travel(from: Step[][], to: Step[][], side: 'before' | 'after') {
    const steps = from.pop()
    if (!steps) return
    to.push(steps)
    for (const s of steps) {
      const p = this.#pages.get(s.path)
      if (!p) continue
      p.drawing = s[side]
      p.dirty = true
      this.#keep(s.path, p)
    }
    this.#tell()
  }

  /** The end of writing: everything goes into its file, and pages without a stroke leave the note. */
  async finish() {
    this.#past = []
    this.#future = []
    for (const [path, p] of this.#pages) {
      if (!p.dirty || !p.drawing || p.drawing.strokes.length) continue
      // The file stays as it was, so that undoing the change in the note brings it back.
      this.#pages.delete(path)
      void dropInk(this.#dbName, path)
      this.host?.emptied(p.note, path)
    }
    this.#tell()
    await this.save()
  }
  /** Saves are one after the other. */
  save(): Promise<void> {
    clearTimeout(this.#timer)
    return (this.#saving = this.#saving.then(async () => {
      for (const p of [...this.#pages.values()]) if (p.dirty && p.drawing?.strokes.length) await this.#saveOne(p).catch(() => { /* it is kept on this device, for the next time */ })
    }))
  }
  async #saveOne(p: Page) {
    const path = this.#placeOf(p)
    if (path === null) return
    /** It got another name while this was waiting for an answer. `renamed` has seen to it that it is saved again. */
    const moved = () => this.#placeOf(p) !== path
    const vault = this.#vault
    const saved = p.drawing!
    const text = svgOf(saved)
    const file = new File([text], nameOf(path), { type: 'image/svg+xml' })
    const done = (at: string) => {
      if (at === path && moved()) return
      p.dirty = p.drawing !== saved
      p.fresh = false
      p.sent = undefined
      p.etag = vault.files.get(at) ?? null
      if (p.dirty) this.#keep(at, p); else void dropInk(this.#dbName, at)
    }
    if (p.fresh && !vault.files.has(path)) {
      const at = await vault.addFile(path, file)
      if (moved()) return
      if (at !== path) this.#rename(p, path, at)
      return done(at)
    }
    p.fresh = false
    // Before the answer, because the app may be closed until then.
    p.sent = [...(p.sent ?? []).filter(x => x !== markOf(text)), markOf(text)].slice(-MOST_TRIED)
    await this.#store(path, p)
    if (moved()) return
    if (await replaced(vault, { path, etag: p.etag }, file)) return done(path)
    // Without a connection it waits here. Only if somebody else has changed the file, this has to become one of its own.
    if (!await vault.sync(true, true).catch(() => false) || moved()) return
    if (vault.files.has(path) && (!p.etag || vault.files.get(path) === p.etag)) return
    // It had arrived already, only the answer got lost.
    const there = vault.files.has(path) && await loadInk(vault.fileUrl(path)).catch(() => null)
    if (moved()) return
    if (there && svgOf(there) === text) return done(path)
    // The same with an earlier version, after which more was written.
    if (there && p.sent.includes(markOf(svgOf(there)))) {
      p.etag = vault.files.get(path) ?? null
      if (await replaced(vault, { path, etag: p.etag }, file)) return done(path)
      return
    }
    if (moved()) return
    const at = await vault.addFile([folderOf(path), besideName(path, this.host?.stamp() ?? String(Date.now()))].filter(Boolean).join('/'), file)
    this.#rename(p, path, at)
    done(at)
  }
  #rename(p: Page, from: string, to: string) {
    this.#pages.delete(from)
    this.#pages.set(to, p)
    void dropInk(this.#dbName, from)
    for (const s of [...this.#past, ...this.#future].flat()) if (s.path === from) s.path = to
    this.host?.moved(p.note, from, to)
    this.#tell()
  }
  /** For tests and for closing the app. */
  get waiting() { return [...this.#pages.values()].some(p => p.dirty && p.drawing?.strokes.length) }
  close() { clearTimeout(this.#timer); this.#timer = undefined }
}
