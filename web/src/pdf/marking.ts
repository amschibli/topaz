import type { PDFDocumentProxy } from 'pdfjs-dist'
import { api, ApiError } from '../api.ts'
import type { FileTexts } from '../fileTexts.ts'
import { t } from '../i18n.ts'
import { savedHere } from '../offlineFiles.ts'
import type { Vault } from '../vault.ts'
import { applied, changed, existingOf, NOTHING, opsOf, removed, type Existing, type Item, type Ops, type Raw, type State } from './markup.ts'
import { openPdf, remember } from './open.ts'
import { pending } from './pending.ts'
import { fileWith, hide, showAll } from './write.ts'

export type SaveState = 'saved' | 'waiting' | 'saving' | 'offline' | 'failed'
/** Every save sends the whole file, so a large one waits until there was a longer break. */
const pause = (bytes: number) => (bytes > 20_000_000 ? 12_000 : bytes > 4_000_000 ? 6000 : 2500)
const MAX_STEPS = 200
/** As pdf.js counts them: changing the content, or adding notes. */
const ALLOWED = [0x08, 0x20]
type Files = Pick<Vault, 'files' | 'sizes' | 'placeOf' | 'fileSaved' | 'fileUrl' | 'sync'>
type Texts = Pick<FileTexts, 'sameText'>

/** The marks of an open PDF: every step, and how far they are saved. */
export class Marking {
  readonly path: string
  readonly doc: PDFDocumentProxy
  state: State = NOTHING
  save: SaveState = 'saved'
  problem = ''
  /** Goes up with every change. */
  version = 0
  /** Null if marks may be made, or else why not. */
  readonly locked: string | null
  /** Somebody has signed this file. */
  readonly signed: boolean
  #vault: Files
  #texts: Texts | null
  #saved: State = NOTHING
  #past: State[] = []
  #future: State[] = []
  /** Versions of the file that hold nothing new, because they were opened or written here. */
  #known = new Set<string>()
  #etag: string
  #size: number
  #existing = new Map<number, readonly Existing[]>()
  #listeners = new Set<() => void>()
  #timer: ReturnType<typeof setTimeout> | undefined
  #running: Promise<void> | null = null

  private constructor(vault: Files, texts: Texts | null, path: string, doc: PDFDocumentProxy, locked: string | null, signed: boolean) {
    this.#vault = vault
    this.#texts = texts
    this.path = path
    this.doc = doc
    this.locked = locked
    this.signed = signed
    this.#etag = vault.files.get(path) ?? ''
    this.#size = vault.sizes.get(path) ?? 0
    if (this.#etag) this.#known.add(this.#etag)
  }
  /** Use `markingOf`, so that two views of a file share their marks. */
  static async open(vault: Files, texts: Texts | null, path: string, doc: PDFDocumentProxy): Promise<Marking> {
    const etag = vault.files.get(path)
    const [permissions, signatures] = await Promise.all([doc.getPermissions().catch(() => null), doc.getSignatures().catch(() => null)])
    const m = new Marking(vault, texts, path, doc, permissions && !ALLOWED.some(p => permissions.has(p)) ? t`Whoever made this file does not allow marks in it.` : null, !!signatures?.length)
    m.#etag = etag ?? ''
    showAll(doc)
    const ops = m.locked ? null : await pending.of(path)
    if (ops) await m.#take(ops)
    return m
  }
  subscribe = (fn: () => void) => { this.#listeners.add(fn); return () => { this.#listeners.delete(fn) } }
  #tell() { this.version++; for (const fn of this.#listeners) fn() }
  #status(save: SaveState, problem = '') { if (save === this.save && problem === this.problem) return; this.save = save; this.problem = problem; this.#tell() }

  /** Continues with what was not saved, here or in an earlier version of the file. */
  async #take(ops: Ops) {
    const pages = [...new Set([...ops.remove, ...ops.add].map(r => r.page))].filter(n => n <= this.doc.numPages)
    const there = (await Promise.all(pages.map(n => this.marksOn(n)))).flat()
    this.show(applied(ops, there, this.doc.numPages))
    this.#keep()
  }
  /** The marks that are in the file, also those that were removed here. */
  async marksOn(page: number): Promise<readonly Existing[]> {
    let list = this.#existing.get(page)
    if (!list) {
      const p = await this.doc.getPage(page)
      const raw = await p.getAnnotations().catch(() => []) as Raw[]
      this.#existing.set(page, (list = this.#existing.get(page) ?? existingOf(raw, page, p.rotate)))
    }
    return list
  }
  /** Whether this version of the file is nothing new. Of a file that is not on the server yet there is only one. */
  knows(etag: string | null | undefined) { return !etag ? !this.#etag : this.#known.has(etag) }

  // ---- Steps ----
  /** Without making it a step, while something is still being done. */
  show(state: State) {
    const before = this.state
    if (state === before) return
    this.state = state
    if (before.gone !== state.gone) {
      for (const g of before.gone) if (!state.gone.includes(g)) hide(this.doc, g, false)
      for (const g of state.gone) if (!before.gone.includes(g)) hide(this.doc, g, true)
    }
    this.#tell()
  }
  /** `before` is given if the change was shown already. */
  #step(state: State, before = this.state) {
    if (state === before) return
    this.#past = [...this.#past.slice(1 - MAX_STEPS), before]
    this.#future = []
    this.show(state)
    this.#keep()
    this.#tell()
  }
  add(item: Item) { this.#step({ ...this.state, items: [...this.state.items, item] }) }
  /** `same` adds to the last step, so that a word of several strokes is taken back at once. */
  change(of: Item | Existing, change: Partial<Item>, same = false): Item {
    const { state, item } = changed(this.state, of, change)
    if (same && this.#past.length) { this.#future = []; this.show(state); this.#keep() } else this.#step(state)
    return item
  }
  remove(of: Item | Existing) { this.#step(removed(this.state, of)) }
  /** Makes one step of all that was shown since `before`. */
  settle(before: State) { this.#step(this.state, before) }
  get canUndo() { return this.#past.length > 0 }
  get canRedo() { return this.#future.length > 0 }
  undo() { const s = this.#past.pop(); if (s) { this.#future.push(this.state); this.show(s); this.#keep() } }
  redo() { const s = this.#future.pop(); if (s) { this.#past.push(this.state); this.show(s); this.#keep() } }

  // ---- Saving ----
  get dirty() { const { add, remove } = opsOf(this.#saved, this.state); return add.length + remove.length > 0 }
  #keep() {
    const dirty = this.dirty
    void pending.set(this.path, dirty ? opsOf(this.#saved, this.state) : null)
    if (dirty) this.#later()
    else if (!this.#running) { clearTimeout(this.#timer); this.#status('saved') }
  }
  #later(after = pause(this.#size)) {
    clearTimeout(this.#timer)
    if (!this.#running) this.#status('waiting')
    this.#timer = setTimeout(() => void this.send(), after)
  }
  /** Sends the marks now. */
  send(): Promise<void> {
    clearTimeout(this.#timer)
    return this.#running ??= this.#send().finally(() => { this.#running = null })
  }
  async #send() {
    while (this.dirty) {
      const now = this.#vault.files.get(this.path)
      // Another version is there already. The file is opened again, and gets these marks then.
      if (now && !this.knows(now)) return this.#status('waiting')
      // Moved or deleted here, or added a moment ago and not on the server itself yet.
      const there = this.#vault.placeOf(this.path)
      if (!there || !this.#etag) return this.#status('offline')
      this.#status('saving')
      const state = this.state
      let bytes: Uint8Array<ArrayBuffer>
      try { bytes = await fileWith(this.doc, state) } catch (e) { console.error(e); return this.#status('failed', t`The marks could not be written into this file.`) }
      try {
        const before = this.#etag
        const r = await api.replaceFile(there, before, new Blob([bytes]))
        this.#etag = r.etag
        this.#size = bytes.length
        this.#known.add(r.etag)
        this.#saved = state
        await pending.set(this.path, this.dirty ? opsOf(state, this.state) : null)
        const url = this.#vault.fileUrl(this.path, r.etag)
        remember(url, bytes)
        await savedHere(this.#vault.fileUrl(this.path, before), url, bytes)
        this.#vault.fileSaved(this.path, r.etag, bytes.length)
        void this.#texts?.sameText(this.path, before, r)
      } catch (e) {
        if (!(e instanceof ApiError) || [0, 401, 502].includes(e.status)) return this.#status('offline')
        // Somebody else was faster. Once the new version is known, the file is opened again and gets these marks as well.
        if (e.status === 409) {
          await this.#vault.sync(true, true)
          const there = this.#vault.files.get(this.path)
          return there && !this.knows(there) ? this.#status('waiting') : this.#status('failed', there ? e.message : t`This file is not there anymore.`)
        }
        return this.#status('failed', e.message)
      }
    }
    this.#status('saved')
  }
  /** The connection is back. */
  again() { if (this.save === 'offline' && this.dirty) this.#later(200) }
  /** Nobody looks at it anymore. What cannot be sent now stays on the device, and is sent as soon as possible. */
  async leave() { clearTimeout(this.#timer); if (this.dirty) await this.send(); clearTimeout(this.#timer) }
}

const open = new Map<PDFDocumentProxy, { marking: Promise<Marking>; users: number }>()
/** The marks of an open file. Two views of it share them. Call `done` when it is no longer shown. It ends when everything is sent, as far as possible. */
export function markingOf(vault: Files, texts: Texts | null, path: string, doc: PDFDocumentProxy): { marking: Promise<Marking>; done: () => Promise<void> } {
  let entry = open.get(doc)
  if (!entry) {
    entry = { marking: Marking.open(vault, texts, path, doc), users: 0 }
    open.set(doc, entry)
    entry.marking.catch(() => open.delete(doc))
  }
  const mine = entry
  mine.users++
  pending.opened(path)
  return {
    marking: mine.marking,
    done: async () => {
      try {
        const m = await mine.marking
        if (mine.users === 1) await m.leave()
      } catch { /* it was never open */ } finally {
        // Somebody may have come back in the meantime.
        if (!--mine.users && open.get(doc) === mine) open.delete(doc)
        pending.closed(path)
      }
    },
  }
}

let sending: Promise<void> | null = null
/** Files that cannot be changed. The next start tries them again. */
const refused = new Set<string>()
/** Marks that were made without a connection, in files that are not open now. */
export function sendPending(vault: Files, texts: Texts): Promise<void> {
  return sending ??= (async () => {
    for (const path of pending.paths()) {
      // Of others, one more version may arrive in between.
      for (let n = 0; n < 3 && !refused.has(path) && !pending.isOpen(path) && vault.files.get(path) && await pending.of(path); n++) {
        let locked = () => {}
        // It is asked for when the file is opened.
        const password = new Promise<null>(r => { locked = () => r(null) })
        const { opened, done } = openPdf(vault.fileUrl(path), () => locked())
        try {
          const o = await Promise.race([opened, password])
          if (!o) { refused.add(path); break }
          const { marking, done } = markingOf(vault, texts, path, o.doc)
          const m = await marking.catch(() => null)
          await done()
          if (!m || m.save === 'failed' || m.locked) refused.add(path)
          if (m?.save === 'offline') return
        } catch { return } finally { done() }
      }
    }
  })().finally(() => { sending = null })
}
