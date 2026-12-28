/** What is written in pictures, PDF, Word and PowerPoint files, so that it can be searched. Every file is read only once, and all devices share the text. */
import { api, ApiError, type FileText } from './api.ts'
import { t } from './i18n.ts'
import { findWikilinks, isDocument, isOffice } from './links.ts'
import { smallDb, type SmallDb } from './smallDb.ts'
import type { Vault } from './vault.ts'

type Files = Pick<Vault, 'notes' | 'files' | 'sizes' | 'fileUrl' | 'findFile' | 'subscribe' | 'listVersion'>
export interface ReadOptions { /** Which AI reads pictures. Empty for none. */ ai: string; model: string; /** Also without being asked. */ auto: boolean; pdfs: boolean }
export interface ReadState { reading: boolean; done: number; total: number; problem: string | null }
/** A file as the search sees it. `starts` says where each page begins in the text. */
export interface FileDoc { path: string; text: string; starts: number[] }

export const isPicture = (path: string) => /\.(jpe?g|png|webp|gif|avif|bmp|hei[cf]|svg)$/i.test(path)
const isVector = (path: string) => /\.svg$/i.test(path)
/** Smaller ones are icons and the like. Reading them is still possible one by one. */
const TINY = 8_000
const [LARGEST_PICTURE, LARGEST_PDF] = [40_000_000, 100_000_000]
/** Pixels on the longer side. Enough for the small print of a worksheet. */
const SHARP = 2000
const DAY = 86_400_000

// ---- Which text belongs to which file ----

/** Finds the text of each file, also if the file was moved elsewhere since. `gone` are texts whose file is nowhere. */
export function matchTexts(texts: Iterable<FileText>, files: ReadonlyMap<string, string | null>, sizes: ReadonlyMap<string, number>): { of: Map<string, FileText>; moved: [from: FileText, to: string][]; gone: FileText[] } {
  const of = new Map<string, FileText>()
  const lost: FileText[] = []
  for (const x of texts) {
    if (!files.has(x.path)) { lost.push(x); continue }
    const [etag, size] = [files.get(x.path), sizes.get(x.path)]
    // Some servers give a file another version although nothing changed in it.
    if (etag === null || etag === x.etag || size === x.size) of.set(x.path, x)
  }
  const moved: [FileText, string][] = []
  const gone: FileText[] = []
  const base = (p: string) => p.slice(p.lastIndexOf('/') + 1).toLowerCase()
  const free = lost.length ? [...files].filter(([p]) => !of.has(p) && (isPicture(p) || isDocument(p))) : []
  for (const x of lost) {
    const to = (free.find(([p, etag]) => etag === x.etag && x.etag !== '' && !of.has(p)) ?? free.find(([p]) => base(p) === base(x.path) && sizes.get(p) === x.size && !of.has(p)))?.[0]
    if (to === undefined) { gone.push(x); continue }
    of.set(to, x)
    moved.push([x, to])
  }
  return { of, moved, gone }
}
export function docOf(path: string, pages: FileText['pages']): FileDoc {
  let text = ''
  const starts = pages.map(p => { const at = text.length; text += (p ?? '') + '\n\n'; return at })
  return { path, text: text.trimEnd(), starts }
}
/** The page of a place in the text, counted from 1. */
export const pageOf = (d: FileDoc, at: number) => Math.max(1, d.starts.findLastIndex(s => s <= at) + 1)

/** Where notes show or link to a file. */
export function usesOf(notes: Iterable<{ path: string; text: string }>, file: string, findFile: (target: string, source: string) => string | null): { path: string; from: number; to: number }[] {
  const name = file.slice(file.lastIndexOf('/') + 1).replace(/\.[^.]*$/, '').toLowerCase()
  return [...notes].flatMap(({ path, text }) => {
    const low = text.normalize('NFC').toLowerCase()
    if (!low.includes(name.normalize('NFC')) && !low.includes(encodeURIComponent(name).toLowerCase()) && !low.includes(name.replaceAll(' ', '%20'))) return []
    const wiki = findWikilinks(text).filter(l => findFile(l.target, path) === file)
    if (wiki[0]) return [{ path, from: wiki[0].from, to: wiki[0].to }]
    for (const m of text.matchAll(/\]\(<?([^)<>\n]{1,500}?)>?(?:\s+"[^"\n]*")?\)/g)) {
      let target = m[1]!
      try { target = decodeURIComponent(target) } catch { /* as it is */ }
      if (findFile(target, path) === file) return [{ path, from: m.index, to: m.index + m[0].length }]
    }
    return []
  })
}

// ---- Pictures as the AI gets them ----

export const jpegOf = (canvas: HTMLCanvasElement) => new Promise<Blob>((done, fail) => canvas.toBlob(b => {
  // Frees the memory at once. A phone does not have much of it.
  canvas.width = canvas.height = 0
  if (b) done(b); else fail(new Error(t`This picture cannot be read on this device.`))
}, 'image/jpeg', 0.86))
async function smaller(file: Blob): Promise<Blob> {
  let picture: ImageBitmap
  try { picture = await createImageBitmap(file) } catch { throw new Error(t`This picture cannot be read on this device.`) }
  const by = Math.min(1, SHARP / Math.max(picture.width, picture.height))
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(picture.width * by)), height: Math.max(1, Math.round(picture.height * by)) })
  const c = canvas.getContext('2d')!
  // Drawings are often see-through, and JPEG would make that black.
  c.fillStyle = '#fff'
  c.fillRect(0, 0, canvas.width, canvas.height)
  c.imageSmoothingQuality = 'high'
  c.drawImage(picture, 0, 0, canvas.width, canvas.height)
  picture.close()
  return jpegOf(canvas)
}
/** Handwriting as one or more pictures. Null for other vector graphics, which are mostly logos, unless `any` is set. */
async function vectorPictures(file: Blob, any: boolean): Promise<Blob[] | null> {
  const { heightOf, readDrawing, sheetsOf, svgOf } = await import('./drawing/drawing.ts')
  const svg = await file.text()
  const drawing = readDrawing(svg)
  if (!drawing && !any) return null
  // Without the lines of the paper it is easier to read.
  const address = URL.createObjectURL(new Blob([drawing ? svgOf({ ...drawing, paper: 'blank' }) : svg], { type: 'image/svg+xml' }))
  try {
    const picture = new Image()
    picture.src = address
    try { await picture.decode() } catch { throw new Error(t`This picture cannot be read on this device.`) }
    const width = drawing?.width ?? (picture.naturalWidth || 1000)
    const height = drawing ? heightOf(drawing) : picture.naturalHeight || 1000
    const out: Blob[] = []
    for (const [top, bottom] of drawing ? sheetsOf(drawing) : [[0, height] as const]) {
      const by = SHARP / Math.max(width, bottom - top)
      const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(width * by), height: Math.max(1, Math.round((bottom - top) * by)) })
      const c = canvas.getContext('2d')!
      c.fillStyle = '#fff'
      c.fillRect(0, 0, canvas.width, canvas.height)
      c.drawImage(picture, 0, -top * by, width * by, height * by)
      out.push(await jpegOf(canvas))
    }
    return out
  } finally { URL.revokeObjectURL(address) }
}
/** Some models answer without having seen anything. This picture shows whether one can really read. */
export async function tryReading(ai: string, model: string, signal: AbortSignal) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: 240 })
  const c = canvas.getContext('2d')!
  c.fillStyle = '#fff'
  c.fillRect(0, 0, 640, 240)
  c.fillStyle = '#111'
  c.font = '64px sans-serif'
  c.fillText('Lapis 4096', 140, 140)
  const { text } = await api.readPicture(ai, model, await jpegOf(canvas), signal)
  if (!/lapis/i.test(text) || !text.replace(/\D/g, '').includes('4096')) throw new Error(t`This model cannot read pictures. It should have read “Lapis 4096”, but answered “${text.replace(/\s+/g, ' ').trim().slice(0, 80)}”.`)
}

// ---- Reading and keeping ----

const dbOf = (dbName: string): SmallDb<FileText> => smallDb(dbName + '-texts', 'texts', 'rev')
const GONE = 'topaz-texts-gone:'
/** Nobody wants to pay for this. */
const onMobileData = () => { const c = (navigator as { connection?: { saveData?: boolean; type?: string } }).connection; return !!c?.saveData || c?.type === 'cellular' }
const stopped = () => new DOMException('stopped', 'AbortError')

export class FileTexts {
  state: ReadState = { reading: false, done: 0, total: 0, problem: null }
  /** Goes up whenever a text changes. */
  version = 0
  options: ReadOptions = { ai: '', model: '', auto: false, pdfs: false }
  #vault: Files
  #dbName: string
  #db: SmallDb<FileText>
  #texts = new Map<number, FileText>()
  #matched: { key: string; m: ReturnType<typeof matchTexts> } | null = null
  #docs = new WeakMap<FileText, FileDoc>()
  #listeners = new Set<() => void>()
  #closed = new AbortController()
  #stop: AbortController | null = null
  /** Ends when what is running has ended. */
  #running: Promise<void> | null = null
  /** The app reads because it is set so, not because someone waits for it. */
  #byItself = false
  #timer: ReturnType<typeof setTimeout> | undefined
  #failures = 0
  #pulled = 0
  /** Could not be loaded or read this time. They are tried again when the app starts the next time. */
  #skip = new Set<string>()

  constructor(vault: Files, dbName: string) {
    this.#vault = vault
    this.#dbName = dbName
    this.#db = dbOf(dbName)
  }
  subscribe = (fn: () => void) => { this.#listeners.add(fn); return () => { this.#listeners.delete(fn) } }
  #tell() { for (const fn of this.#listeners) fn() }
  #set(s: Partial<ReadState>) { this.state = { ...this.state, ...s }; this.#tell() }

  async start() {
    for (const x of await this.#db.all().catch(() => [])) this.#texts.set(x.rev, x)
    if (this.#closed.signal.aborted) return
    if (this.#texts.size) { this.version++; this.#tell() }
    await this.pull().catch(() => { /* offline: what is here is good enough */ })
    this.#later(15_000)
  }
  close() { this.#closed.abort(); this.#stop?.abort(); clearTimeout(this.#timer); this.#listeners.clear() }
  /** Something about the files or settings changed. */
  touch() { if (!this.state.reading) this.#later(10_000) }
  #later(after: number) {
    clearTimeout(this.#timer)
    if (!this.#closed.signal.aborted) this.#timer = setTimeout(() => void this.#auto(), after)
  }

  /** Fetches what other devices have read. */
  async pull() {
    let since = Math.max(0, ...this.#texts.keys())
    for (let more = true; more;) {
      const r = await api.fileTexts(since)
      if (this.#closed.signal.aborted) return
      const all = new Set(r.revs)
      const old = [...this.#texts.keys()].filter(rev => !all.has(rev))
      for (const rev of old) this.#texts.delete(rev)
      for (const x of r.texts) this.#texts.set(x.rev, x)
      if (old.length || r.texts.length) {
        this.version++
        this.#tell()
        await this.#db.use('readwrite', s => { for (const rev of old) s.delete(rev); for (const x of r.texts) s.put(x) }).catch(() => {})
      }
      since = r.texts.at(-1)?.rev ?? since
      more = r.more
    }
    this.#pulled = Date.now()
  }
  #match() {
    const key = `${this.version} ${this.#vault.listVersion} ${this.#vault.sizes.size}`
    if (this.#matched?.key !== key) this.#matched = { key, m: matchTexts(this.#texts.values(), this.#vault.files, this.#vault.sizes) }
    return this.#matched.m
  }
  /** Null if nobody has read this file yet. */
  of(path: string): FileText['pages'] | null { return this.#match().of.get(path)?.pages ?? null }
  /** All files with text, for the search. */
  docs(): FileDoc[] {
    return [...this.#match().of].flatMap(([path, x]) => {
      let d = this.#docs.get(x)
      if (d?.path !== path) this.#docs.set(x, (d = docOf(path, x.pages)))
      return d.text ? [d] : []
    })
  }
  /** What nobody has read yet: documents that this device can look into, and what needs an AI. */
  missing(): { pdfs: string[]; pictures: string[]; scans: string[]; pages: number } {
    const { of } = this.#match()
    const r: ReturnType<FileTexts['missing']> = { pdfs: [], pictures: [], scans: [], pages: 0 }
    for (const path of this.#vault.files.keys()) {
      const size = this.#vault.sizes.get(path) ?? TINY
      const text = of.get(path)
      if (isPicture(path)) { if (!text && (size >= TINY || isVector(path)) && size <= LARGEST_PICTURE) r.pictures.push(path) }
      else if (!isDocument(path)) continue
      else if (!text) { if (size <= LARGEST_PDF) r.pdfs.push(path) }
      else { const n = text.pages.filter(p => p === null).length; if (n) { r.scans.push(path); r.pages += n } }
    }
    return r
  }

  async #keep(path: string, pages: FileText['pages'], size: number) {
    const x = { path, etag: this.#vault.files.get(path) ?? '', size: this.#vault.sizes.get(path) ?? size, pages }
    const old = [...this.#texts.values()].filter(o => o.path === path).map(o => o.rev)
    const fresh = { ...x, ...await api.putFileText(x) }
    for (const rev of old) this.#texts.delete(rev)
    this.#texts.set(fresh.rev, fresh)
    this.version++
    this.#tell()
    await this.#db.use('readwrite', s => { for (const rev of old) s.delete(rev); s.put(fresh) }).catch(() => {})
  }
  /** The file has a new version, but still says the same, because only marks were added. The server knows that already. */
  async sameText(path: string, before: string, now: { etag: string; size: number; text: { rev: number; at: number } | null }) {
    const old = [...this.#texts.values()].find(x => x.path === path && x.etag === before)
    if (!old || !now.text) return
    const fresh = { ...old, ...now.text, etag: now.etag, size: now.size }
    this.#texts.delete(old.rev)
    this.#texts.set(fresh.rev, fresh)
    this.version++
    this.#tell()
    await this.#db.use('readwrite', s => { s.delete(old.rev); s.put(fresh) }).catch(() => {})
  }
  async #load(path: string, signal: AbortSignal): Promise<Blob> {
    const res = await fetch(this.#vault.fileUrl(path), { signal }).catch(e => { if (signal.aborted) throw e; throw new ApiError(0, t`Topaz cannot be reached at the moment. Check your connection and try again.`) })
    if (!res.ok) throw new Error(t`This file could not be loaded.`)
    return res.blob()
  }
  #ask = async (jpeg: Blob, signal: AbortSignal) => (await api.readPicture(this.options.ai, this.options.model, jpeg, signal)).text
  /** `ai` says whether scanned pages may go to the AI, `only` is a single page. `wished` means that the user chose this file. */
  async #readFile(path: string, ai: boolean, signal: AbortSignal, only?: number, wished = false) {
    const file = await this.#load(path, signal)
    if (isVector(path)) {
      const texts: string[] = []
      for (const part of await vectorPictures(file, wished) ?? []) texts.push(await this.#ask(part, signal))
      return this.#keep(path, [texts.filter(Boolean).join('\n\n')], file.size)
    }
    if (isPicture(path)) return this.#keep(path, [await this.#ask(await smaller(file), signal)], file.size)
    if (isOffice(path)) return this.#keep(path, await (await import('./office/read.ts')).officeTexts(path, file), file.size)
    const { lookInto } = await import('./pdf/read.ts')
    const pdf = await lookInto(file, signal)
    try {
      const pages = pdf ? [...this.of(path) ?? await pdf.texts()] : []
      if (!this.of(path) || !pdf) await this.#keep(path, [...pages], file.size)
      if (!ai || !pdf) return
      let since = 0
      const wanted = [...pages.keys()].filter(i => (only === undefined ? pages[i] === null : only === i + 1))
      this.#set({ total: this.state.total + wanted.length })
      for (const i of wanted) {
        pages[i] = await this.#ask(await pdf.picture(i + 1, SHARP), signal)
        this.#set({ done: this.state.done + 1 })
        // Kept from time to time, so that a long document does not begin anew if something goes wrong.
        if (++since % 5 === 0) await this.#keep(path, [...pages], file.size)
      }
      if (since % 5) await this.#keep(path, [...pages], file.size)
    } finally { pdf?.close() }
  }

  async #run(paths: string[], ai: boolean, page?: number, byItself = false, wished = false) {
    if (this.#byItself && !byItself) { this.#stop?.abort(); await this.#running }
    if (this.state.reading) throw new Error(t`Other files are being read at the moment. Wait for them, or stop it in the settings.`)
    let ended = () => {}
    this.#running = new Promise(r => { ended = r })
    this.#byItself = byItself
    const stop = this.#stop = new AbortController()
    clearTimeout(this.#timer)
    this.#set({ reading: true, done: 0, total: paths.length, problem: null })
    try {
      for (const path of paths) {
        try { await this.#readFile(path, ai, stop.signal, page, wished) } catch (e) {
          if (stop.signal.aborted) throw stopped()
          // A damaged file must not hold up the others. If the server or the AI does not answer, it makes no sense to go on.
          if (e instanceof ApiError || paths.length === 1) throw e
          this.#skip.add(path)
        }
        if (stop.signal.aborted) throw stopped()
        this.#set({ done: this.state.done + 1 })
      }
      this.#failures = 0
    } catch (e) {
      if (!stop.signal.aborted) this.#set({ problem: e instanceof Error ? e.message : String(e) })
      throw e
    } finally {
      this.#stop = null
      this.#byItself = false
      if (!this.#closed.signal.aborted) this.#set({ reading: false })
      ended()
      if (!byItself) this.#later(10_000)
    }
  }
  /** Reads one file now, or one page of it, even if there is a text already. */
  async read(path: string, page?: number) { await this.#run([path], true, page, false, true) }
  /** Everything that is missing. */
  async readAll() {
    await this.pull()
    // PDF files first, because only then it is known which pages are scanned.
    if (this.options.pdfs) await this.#run(this.missing().pdfs.filter(p => !this.#skip.has(p)), false)
    const { pictures, scans } = this.missing()
    await this.#run([...pictures, ...scans].filter(p => !this.#skip.has(p)), true)
  }
  stop() { this.#stop?.abort() }
  async forgetAll() {
    this.stop()
    await api.forgetFileTexts()
    await this.pull()
  }

  async #auto() {
    if (this.state.reading || onMobileData() || !this.#vault.sizes.size) return this.#vault.sizes.size ? undefined : this.#later(30_000)
    try {
      if (Date.now() - this.#pulled > 60_000) await this.pull()
      await this.#tidy()
      const next = () => {
        const m = this.missing()
        const list = [...this.options.pdfs ? m.pdfs : [], ...this.options.auto && this.options.ai ? [...m.pictures, ...m.scans] : []]
        return list.filter(p => !this.#skip.has(p) && this.#vault.files.get(p) !== null)
      }
      for (let list = next(); list.length; list = next()) {
        const path = list[0]!
        const local = this.missing().pdfs.includes(path)
        await this.#run([path], !local, undefined, true).catch(e => { if (e instanceof ApiError || (e as Error).name === 'AbortError') throw e; this.#skip.add(path) })
        // If the same is still missing afterwards, trying again would never end.
        const m = this.missing()
        if ((local ? m.pdfs : [...m.pictures, ...m.scans]).includes(path)) this.#skip.add(path)
        await new Promise(r => setTimeout(r, 500))
      }
    } catch (e) { if (!this.#closed.signal.aborted && (e as Error).name !== 'AbortError') this.#later(Math.min(60, 2 ** this.#failures++) * 60_000) }
  }
  /** Texts follow their files, and go away when the file has been gone for a week. */
  async #tidy() {
    const { moved, gone } = this.#match()
    for (const [x, to] of moved) { await this.#keep(to, x.pages, x.size); await api.forgetFileTexts([x.path]) }
    let since: Record<string, number> = {}
    try { since = JSON.parse(localStorage.getItem(GONE + this.#dbName) ?? '{}') as typeof since } catch { /* from the start */ }
    const now = Date.now()
    const next = Object.fromEntries(gone.map(x => [x.path, since[x.path] ?? now]))
    const old = gone.filter(x => now - next[x.path]! > 7 * DAY).map(x => x.path)
    if (old.length) await api.forgetFileTexts(old)
    if (moved.length || old.length) await this.pull()
    try { localStorage.setItem(GONE + this.#dbName, JSON.stringify(next)) } catch { /* no space */ }
  }
}
