import { isInside } from '../files.ts'
import { folderOf, nameOf } from '../links.ts'

const order = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
/** The notes of a folder as the sidebar shows them: first the folders in it, then its own notes. */
export function notesIn(paths: Iterable<string>, folder: string): string[] {
  const below = [...paths].filter(p => isInside(p, folder))
  const own = below.filter(p => folderOf(p) === folder).sort((a, b) => order.compare(nameOf(a), nameOf(b)))
  const cut = folder ? folder.length + 1 : 0
  const inside = [...new Set(below.filter(p => folderOf(p) !== folder).map(p => p.slice(0, p.indexOf('/', cut))))].sort(order.compare)
  return [...inside.flatMap(f => notesIn(below, f)), ...own]
}
