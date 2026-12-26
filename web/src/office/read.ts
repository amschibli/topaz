import { isSlides } from '../links.ts'
import { Package } from './package.ts'
import { readSlides, slideText } from './slides.ts'
import { partText, readWord } from './word.ts'

export async function openOffice(path: string, file: Blob) {
  const p = new Package(new Uint8Array(await file.arrayBuffer()))
  return isSlides(path) ? { kind: 'slides' as const, p, ...readSlides(p) } : { kind: 'word' as const, p, ...readWord(p) }
}
export type Office = Awaited<ReturnType<typeof openOffice>>

/** The text of each slide or part, for the search. Empty if the file cannot be read. */
export async function officeTexts(path: string, file: Blob): Promise<string[]> {
  try { const o = await openOffice(path, file); return o.kind === 'slides' ? o.slides.map(slideText) : o.parts.map(partText) } catch { return [] }
}
