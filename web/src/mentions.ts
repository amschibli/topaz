import { CODE_AND_LINKS, nameOf } from './links.ts'
import { TAG } from './meta.ts'
import { splitFrontmatter } from './properties.ts'

export interface Mention { path: string; from: number; to: number; line: string }
interface NoteText { path: string; text: string }

const HIDDEN = '\u0000'
const hide = (s: string) => s.replace(/[^\n]/g, HIDDEN)
/** The text with everything that must not become a link blanked out. Positions stay the same. */
function linkable(text: string): string {
  const { head, body } = splitFrontmatter(text)
  return hide(head) + body.replace(CODE_AND_LINKS, hide)
    .replace(/<!--[\s\S]*?-->|\$\$[\s\S]*?\$\$|\$[^\s$](?:[^$\n]*[^\s$])?\$(?!\d)|!?\[[^\]\n]*\]\([^)\n]*\)|<[^>\n]+>|\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, hide)
    .replace(TAG, hide)
}

/** Names worth looking for. Very short ones and dates would be found everywhere. */
const useful = (name: string) => name.length >= 3 && /\p{L}/u.test(name)
const cache = new WeakMap<NoteText, { names: string; found: Mention[] }>()

/** Places in other notes that name this note without linking to it. */
export function mentionsOf(path: string, aliases: string[], notes: Iterable<NoteText>): Mention[] {
  const names = [...new Set([nameOf(path), ...aliases].filter(useful))].sort((a, b) => b.length - a.length)
  if (!names.length) return []
  const id = names.join('\n')
  const any = names.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  const re = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${any})(?![\\p{L}\\p{N}_])`, 'giu')
  const out: Mention[] = []
  for (const n of notes) {
    if (n.path === path) continue
    let hit = cache.get(n)
    if (hit?.names !== id) {
      hit = { names: id, found: [] }
      if (n.text.search(re) >= 0) {
        for (const m of linkable(n.text).matchAll(re)) {
          const [from, to] = [m.index, m.index + m[0].length]
          const start = n.text.lastIndexOf('\n', from - 1) + 1
          const end = n.text.indexOf('\n', to)
          hit.found.push({ path: n.path, from, to, line: n.text.slice(Math.max(start, from - 80), Math.min(end < 0 ? n.text.length : end, to + 80)).trim() })
        }
      }
      cache.set(n, hit)
    }
    out.push(...hit.found)
  }
  return out
}

/** Turns a mention into a link, and keeps its wording. Unchanged if the text there is a different one by now. */
export function linkMention(text: string, m: Mention, was: string, link: string): string {
  if (text.slice(m.from, m.to) !== was) return text
  const line = text.slice(text.lastIndexOf('\n', m.from - 1) + 1, m.from)
  const inside = was.toLowerCase() === link.toLowerCase() ? was : `${link}${/^\s*\|/.test(line) ? '\\|' : '|'}${was}`
  return `${text.slice(0, m.from)}[[${inside}]]${text.slice(m.to)}`
}
