import { metaOf } from './meta.ts'

export const COLORINGS = ['folder', 'tag', 'none'] as const
export type Coloring = (typeof COLORINGS)[number]
/** As many colors as can be told apart. What is left stays gray. */
export const COLORS = 8

export interface Groups {
  /** The place in the list is the number of the color. */
  names: string[]
  /** The color of a note, or -1 for gray. */
  of: (path: string) => number
}
interface NoteText { path: string; text: string }

/** Which color each note gets. It looks at all notes, so a note keeps its color when only a part of the graph is shown. */
export function groupNotes(notes: Iterable<NoteText>, by: Coloring): Groups {
  const all = [...notes]
  const keys = new Map<string, string[]>()
  if (by === 'folder') {
    const folders = all.map(n => [n.path, n.path.split('/').slice(0, -1)] as const).filter(([, f]) => f.length)
    // If everything is in one folder, the folders in there say more.
    let depth = 0
    while (folders.length > 1 && folders.every(([, f]) => f.length > depth && f[depth] === folders[0]![1][depth]) && folders.some(([, f]) => f.length > depth + 1)) depth++
    for (const [path, f] of folders) if (f.length > depth) keys.set(path, [f[depth]!])
  } else if (by === 'tag') {
    for (const n of all) keys.set(n.path, [...new Set(metaOf(n).tags.map(tag => tag.split('/')[0]!.toLowerCase()))])
  }
  const counts = new Map<string, number>()
  for (const list of keys.values()) for (const k of list) counts.set(k, (counts.get(k) ?? 0) + 1)
  for (;;) {
    // The largest groups, but in the order of the alphabet, so that a few more notes don't change all the colors.
    const names = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, COLORS).map(([k]) => k).sort((a, b) => a.localeCompare(b))
    const index = new Map(names.map((n, i) => [n, i]))
    const of = (path: string) => { for (const k of keys.get(path) ?? []) { const i = index.get(k); if (i !== undefined) return i } return -1 }
    // A tag whose notes all have the color of another one makes room for the next.
    const used = new Set([...keys.keys()].map(of))
    const idle = names.filter((_, i) => !used.has(i))
    if (!idle.length) return { names, of }
    for (const k of idle) counts.delete(k)
  }
}
