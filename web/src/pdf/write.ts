import type { PDFDocumentProxy } from 'pdfjs-dist'
import { forFile, forRemoval, type Gone, type State } from './markup.ts'

const PREFIX = 'pdfjs_internal_editor_'
/** pdf.js leaves these out when it draws a page. */
export function hide(doc: PDFDocumentProxy, g: Gone, on: boolean) { if (on) doc.annotationStorage.setValue(PREFIX + g.id, forRemoval(g)); else doc.annotationStorage.remove(PREFIX + g.id) }
export function showAll(doc: PDFDocumentProxy) { for (const [key] of [...doc.annotationStorage]) doc.annotationStorage.remove(key) }

/** Puts the marks into the file. It is always made from the file as it was opened, so it does not grow with every save. */
export async function fileWith(doc: PDFDocumentProxy, s: State): Promise<Uint8Array<ArrayBuffer>> {
  if (!s.items.length && !s.gone.length) return await doc.getData() as Uint8Array<ArrayBuffer>
  const storage = doc.annotationStorage
  const keys = s.items.map((_, i) => `${PREFIX}new${i}`)
  s.items.forEach((item, i) => storage.setValue(keys[i]!, forFile(item)))
  let made: Promise<Uint8Array>
  // pdf.js takes over what is there right away, so nothing of it is ever drawn twice.
  try { made = doc.saveDocument() } finally { for (const k of keys) storage.remove(k) }
  const bytes = await made as Uint8Array<ArrayBuffer>
  // Everything is added at the end. Something shorter would not be the whole file.
  const { length } = await doc.getDownloadInfo()
  if (bytes.length < length || String.fromCharCode(...bytes.subarray(0, 1024)).indexOf('%PDF-') < 0) throw new Error('incomplete')
  return bytes
}
