import { findWikilinks, folderOf, isAttachment, isDocument, mediaKind, nameOf } from './links.ts'
import { metaOf } from './meta.ts'
import { secretsOf } from './secrets.ts'
import { splitFrontmatter } from './properties.ts'
import type { Vault } from './vault.ts'

export interface Place { path: string; from: number; to: number }
export interface Findings {
  /** Links that lead nowhere. */
  broken: { target: string; file: boolean; places: Place[] }[]
  /** Notes without a link in or out. */
  alone: string[]
  empty: string[]
  /** Notes that seem to contain a password, key or token, with the first place. */
  secrets: (Place & { count: number })[]
  conflicts: string[]
  /** Pictures and similar files that no note mentions. */
  unused: string[]
  /** Such files may be used in a canvas, which is only read when it is opened. */
  canvas: boolean
}

const under = (path: string, folder: string) => folder !== '' && path.toLowerCase().startsWith(folder.toLowerCase() + '/')
export function inspect(vault: Pick<Vault, 'notes' | 'files' | 'links' | 'connections' | 'findFile'>, templates = 'Templates', daily = '', scratch = ''): Findings {
  const { out, back } = vault.connections
  const index = vault.links
  const broken = new Map<string, Findings['broken'][number]>()
  const alone: string[] = []
  const empty: string[] = []
  const secrets: Findings['secrets'] = []
  const conflicts: string[] = []
  const texts: string[] = []
  const add = (target: string, file: boolean, place: Place) => {
    const key = target.toLowerCase()
    const b = broken.get(key)
    if (b) b.places.push(place)
    else broken.set(key, { target, file, places: [place] })
  }
  for (const n of vault.notes.values()) {
    const { path, text } = n
    if (/\.\w{2,5}/.test(text)) texts.push(text.normalize('NFC').toLowerCase())
    if (/ \(conflict \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d(?: \d+)?\)\.md$/.test(path)) conflicts.push(path)
    const found = secretsOf(n)
    if (found.length) secrets.push({ path, ...found[0]!, count: found.length })
    // Templates are full of placeholders. The scratchpad is meant to be empty again and again.
    if (under(path, templates) || path.toLowerCase() === scratch.toLowerCase()) continue
    for (const l of metaOf(n).links) if (l.target && !index.resolve(l.target, path)) add(l.target, false, { path, from: l.from, to: l.to })
    for (const l of findWikilinks(text)) if (isAttachment(l.target) && !vault.findFile(l.target, path)) add(l.target, true, { path, from: l.from, to: l.to })
    if (!splitFrontmatter(text).body.trim()) empty.push(path)
    else if (!out.get(path)?.size && !back.has(path) && !(daily ? under(path, daily) : /^\d{4}-\d\d-\d\d/.test(nameOf(path)))) alone.push(path)
  }
  const files = [...vault.files.keys()]
  // Any mention of the name counts, so that nothing in use shows up here.
  const unused = files.filter(p => {
    if (!mediaKind(p) && !isDocument(p)) return false
    const name = p.split('/').at(-1)!.normalize('NFC')
    const forms = [...new Set([name, encodeURIComponent(name), encodeURI(name), name.replaceAll(' ', '%20')])].map(s => s.toLowerCase())
    return !texts.some(t => forms.some(f => t.includes(f)))
  })
  const sort = (list: string[]) => list.sort((a, b) => folderOf(a).localeCompare(folderOf(b)) || nameOf(a).localeCompare(nameOf(b), undefined, { numeric: true }))
  return {
    broken: [...broken.values()].sort((a, b) => b.places.length - a.places.length || a.target.localeCompare(b.target)),
    secrets: secrets.sort((a, b) => a.path.localeCompare(b.path)), alone: sort(alone), empty: sort(empty), conflicts: sort(conflicts), unused: sort(unused), canvas: files.some(p => /\.canvas$/i.test(p)),
  }
}
