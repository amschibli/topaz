import { readProperties, setProperty, splitFrontmatter } from './properties.ts'
import type { VaultSettings } from './vaultSettings.ts'

export { dailyPath, fillTemplate } from '../../shared/daily.ts'

/** Inserts a filled template at `pos`. Its properties are added to those of the note, which win. */
export function insertTemplate(text: string, pos: number, template: string): { text: string; pos: number } {
  if (!text.trim()) return { text: template, pos: template.length }
  const { head, body } = splitFrontmatter(template)
  const props = head ? readProperties(template) : []
  // Properties that cannot be merged are inserted as they are, so nothing gets lost.
  const insert = (props === null ? template : body).replace(/\r?\n/g, text.includes('\r\n') ? '\r\n' : '\n')
  const old = splitFrontmatter(text)
  const at = Math.max(pos, old.head.length) - old.head.length
  let next = text
  const mine = new Set(readProperties(text)?.map(p => p.key))
  for (const p of props ?? []) if (p.kind !== 'complex' && !mine.has(p.key)) next = setProperty(next, p.key, p.value)
  const start = splitFrontmatter(next).head.length + at
  return { text: next.slice(0, start) + insert + next.slice(start), pos: start + insert.length }
}

const inFolder = (path: string, folder: string) => path.toLowerCase().startsWith(folder.toLowerCase() + '/')
/** Notes in the template folder set in Obsidian, or in a folder called "Templates". */
export function listTemplates(paths: Iterable<string>, s: VaultSettings['templates']): string[] {
  const folder = s.folder || 'Templates'
  return [...paths].filter(p => inFolder(p, folder)).sort((a, b) => a.localeCompare(b))
}
