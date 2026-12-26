/** Reads a PDF in the background, apart from the ones that are open. */
import { getDocument, OPS, VerbosityLevel, type PDFDocumentProxy } from 'pdfjs-dist'
import { jpegOf } from '../fileTexts.ts'
import { EXTRAS } from './open.ts'
import { whole } from './place.ts'

const PAINTS = new Set<number>([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.paintImageXObjectRepeat, OPS.paintInlineImageXObjectGroup, OPS.paintImageMaskXObjectGroup])
/** So many lines and shapes on a page without text are most likely letters. */
const DRAWN = 200

/** Null if the file is damaged or has a password. */
export async function lookInto(file: Blob, signal: AbortSignal): Promise<{ texts(): Promise<(string | null)[]>; picture(page: number, pixels: number): Promise<Blob>; close(): void } | null> {
  const task = getDocument({ data: new Uint8Array(await file.arrayBuffer()), verbosity: VerbosityLevel.ERRORS, useWasm: false, useSystemFonts: false, wasmUrl: EXTRAS + 'wasm/', cMapUrl: EXTRAS + 'cmaps/', standardFontDataUrl: EXTRAS + 'standard_fonts/' })
  // Without an answer it would wait forever.
  task.onPassword = () => void task.destroy()
  let doc: PDFDocumentProxy
  try { doc = await task.promise } catch { return null }
  const check = () => { if (signal.aborted) throw signal.reason }
  return {
    /** The text of each page. Null means that the page is a picture. */
    async texts() {
      const all: (string | null)[] = []
      for (let n = 1; n <= doc.numPages; n++) {
        check()
        const page = await doc.getPage(n)
        const text = whole((await page.getTextContent()).items.map(i => ('str' in i ? i.str + (i.hasEOL ? '\n' : '') : '')).join('')).trim()
        if (text.replace(/\s/g, '').length >= 8) all.push(text)
        else { const { fnArray } = await page.getOperatorList(); all.push(fnArray.some(f => PAINTS.has(f)) || fnArray.length > DRAWN ? null : text) }
        page.cleanup()
      }
      return all
    },
    async picture(n, pixels) {
      check()
      const page = await doc.getPage(n)
      const one = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: pixels / Math.max(one.width, one.height) })
      const canvas = Object.assign(document.createElement('canvas'), { width: Math.floor(viewport.width), height: Math.floor(viewport.height) })
      await page.render({ canvas, viewport }).promise
      page.cleanup()
      return jpegOf(canvas)
    },
    close: () => void task.destroy(),
  }
}
