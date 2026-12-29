import type { Notes } from '../book/book.ts'
import { fileName } from '../links.ts'
import { HIDDEN } from '../secrets.ts'
import type { Vault } from '../vault.ts'
import { findNote, ToolError } from './tools.ts'

/** A document that the AI wrote, or notes that it chose for one. It becomes a file when the user wants it. */
export interface Paper { title: string; content?: string; paths?: string[] }

/** Checks what the AI wants before the user sees it. */
export function readPaper(vault: Pick<Vault, 'notes' | 'links' | 'connections'>, input: Record<string, unknown>): Paper {
  const title = typeof input.title === 'string' ? input.title.replace(/\s+/g, ' ').trim().slice(0, 150) : ''
  if (!title) throw new ToolError('The title is missing.')
  const content = typeof input.content === 'string' ? input.content.trim() : ''
  const paths = Array.isArray(input.paths) ? input.paths.filter(p => typeof p === 'string') : []
  if (!content === !paths.length) throw new ToolError('Give either content, or the paths of notes.')
  if (content.includes(HIDDEN)) throw new ToolError(`The content must not contain “${HIDDEN}”.`)
  return content ? { title, content } : { title, paths: [...new Set(paths.map(p => findNote(vault, p)))] }
}

/** What the document is made of. A text of the AI takes part like a note, so links, pictures and formulas work in it. */
export function sourceOf(vault: Notes, paper: Paper): { vault: Notes; paths: string[] } {
  if (paper.paths) return { vault, paths: paper.paths }
  const path = `${fileName(paper.title)}.md`
  const notes: Notes['notes'] = new Map(vault.notes)
  notes.set(path, { path, text: paper.content! } as typeof notes extends Map<string, infer N> ? N : never)
  return { vault: { links: vault.links, findFile: (...a) => vault.findFile(...a), fileUrl: (...a) => vault.fileUrl(...a), notes }, paths: [path] }
}
