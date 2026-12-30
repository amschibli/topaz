import { getDocument, GlobalWorkerOptions, PasswordResponses, version, VerbosityLevel, type PDFDocumentLoadingTask, type PDFDocumentProxy } from 'pdfjs-dist'
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { onForget } from '../forget.ts'
import { t } from '../i18n.ts'

GlobalWorkerOptions.workerSrc = workerSrc
/** Fonts, letters of other scripts and decoders for scans, which only some files need. vite.config.ts puts them there. */
export const EXTRAS = `/assets/pdf-${version}/`

export interface Opened {
  doc: PDFDocumentProxy
  /** The height of each page that is one wide. */
  shapes: number[]
}
export type AskPassword = (answer: (password: string) => void, wrong: boolean) => void
interface Entry { task: PDFDocumentLoadingTask | null; opened: Promise<Opened>; users: number; ready: boolean }
/** The files opened last, so that changing between tabs does not load them again. */
const files = new Map<string, Entry>()
const KEEP = 3
/** Beyond this, pages are measured when they are shown. */
const MEASURE = 600

/** The file that was saved last, so that it need not come back from the server when it is opened again. */
let written: { url: string; bytes: Uint8Array<ArrayBuffer> } | null = null
export function remember(url: string, bytes: Uint8Array<ArrayBuffer>) { written = bytes.length < 60_000_000 ? { url, bytes } : null }
onForget(() => { for (const key of [...files.keys()]) drop(key); written = null })

async function bytesOf(url: string): Promise<Uint8Array<ArrayBuffer>> {
  // pdf.js takes the bytes away, so it gets a copy.
  if (written?.url === url) return written.bytes.slice()
  let res: Response
  try { res = await fetch(url) } catch { throw new Error(t`This file is not on this device yet, and there is no connection.`) }
  if (!res.ok) throw new Error(res.status === 404 ? t`This file is not there anymore.` : t`This file could not be loaded.`)
  return new Uint8Array(await res.arrayBuffer())
}
async function load(url: string, entry: Entry, onPassword: AskPassword): Promise<Opened> {
  const data = await bytesOf(url)
  // The security policy of the server allows no WebAssembly. Scans are read by slower code instead.
  const task = entry.task = getDocument({ data, verbosity: VerbosityLevel.ERRORS, useWasm: false, useSystemFonts: false, wasmUrl: EXTRAS + 'wasm/', cMapUrl: EXTRAS + 'cmaps/', standardFontDataUrl: EXTRAS + 'standard_fonts/', iccUrl: EXTRAS + 'iccs/' })
  task.onPassword = (answer: (password: string) => void, reason: number) => onPassword(answer, reason === PasswordResponses.INCORRECT_PASSWORD)
  let doc: PDFDocumentProxy
  try { doc = await task.promise } catch { throw new Error(t`This file is damaged or no PDF.`) }
  const shape = async (n: number) => { const v = (await doc.getPage(n)).getViewport({ scale: 1 }); return v.height / v.width }
  const first = await shape(1)
  const measured = Math.min(doc.numPages, MEASURE)
  const shapes = await Promise.all(Array.from({ length: doc.numPages }, (_, i) => (i === 0 || i >= measured ? first : shape(i + 1).catch(() => first))))
  return { doc, shapes }
}

/** Opens a PDF. Call `done` when it is no longer shown. */
export function openPdf(url: string, onPassword: AskPassword): { opened: Promise<Opened>; done: () => void } {
  let entry = files.get(url)
  if (entry) files.delete(url)
  else {
    entry = { task: null, opened: null!, users: 0, ready: false }
    const created = entry
    created.opened = load(url, created, onPassword).then(o => { created.ready = true; return o })
    // Next time it is tried again.
    created.opened.catch(() => drop(url))
  }
  files.set(url, entry)
  entry.users++
  const mine = entry
  return {
    opened: entry.opened,
    done: () => {
      mine.users--
      // Drop unresolved entries (e.g. closed password prompt) immediately so reopening asks again instead of hanging.
      if (!mine.users && !mine.ready) drop(url)
      for (const [key, e] of files) { if (files.size <= KEEP) break; if (!e.users) drop(key) }
    },
  }
}
function drop(url: string) {
  const e = files.get(url)
  files.delete(url)
  void e?.task?.destroy()
}
