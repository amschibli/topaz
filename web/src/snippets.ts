/** All commands and pieces of code in the notes, so that nobody has to remember which note they are in. */
import { codeLines } from './compare.ts'
import { nameOf } from './links.ts'
import { fold, insteadOf, wordsOf } from './fuzzy.ts'

interface NoteText { path: string; text: string }
export interface Snippet {
  path: string
  text: string
  /** The word after the fence, in small letters. */
  language: string
  /** The heading it is under. */
  under: string
  /** Where it begins in the note. */
  from: number
  /** A command within a sentence. */
  inline: boolean
}
/** Blocks that show something else than code. */
const DRAWN = /^(mermaid|query|base|dataview|dataviewjs|tasks|kanban|excalidraw|math|latex|tex)$/
const cache = new WeakMap<NoteText, Snippet[]>()

export function snippetsOf(note: NoteText): Snippet[] {
  let out = cache.get(note)
  if (out) return out
  out = []
  const { blocks, lines } = codeLines(note.text)
  // Lines in blocks, and the heading above each line.
  const inside = new Set(blocks.flatMap(b => Array.from({ length: b.end - b.line + 1 }, (_, i) => b.line + i)))
  const starts: number[] = []
  const heads: string[] = []
  let at = 0
  let head = ''
  lines.forEach((line, i) => {
    starts.push(at)
    at += line.length
    const m = inside.has(i) ? null : /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line)
    if (m) head = m[1]!
    heads.push(head)
    if (!inside.has(i) && line.includes('`')) for (const c of line.matchAll(/(?<!`)(`+)(?!`)(.+?)(?<!`)\1(?!`)/g)) {
      const text = c[2]!.trim()
      // One word alone is a name and not a command.
      if (/^\S+\s+\S/.test(text) && text.length >= 6) out!.push({ path: note.path, text, language: '', under: head, from: starts[i]! + c.index, inline: true })
    }
  })
  for (const b of blocks) if (b.text.trim() && !DRAWN.test(b.language.toLowerCase()) && !b.text.startsWith('{"kanban-plugin"')) out.push({ path: note.path, text: b.text, language: b.language.toLowerCase(), under: heads[b.line]!, from: starts[b.line]!, inline: false })
  out.sort((a, b) => a.from - b.from)
  cache.set(note, out)
  return out
}

const aroundOf = (s: Snippet) => fold(`${nameOf(s.path)} ${s.under} ${s.language}`)
/**
 * Those with all the words, in the code itself first. Without words, blocks come first, and those of the newest notes before others.
 * If there are none, similar words are tried, and `loose` is set.
 */
export function findSnippets(notes: Iterable<NoteText>, query: string, times: ReadonlyMap<string, number>): { found: Snippet[]; loose: boolean } {
  const all = [...notes].flatMap(snippetsOf)
  const words = fold(query).split(/\s+/).filter(Boolean)
  const exact = withWords(all, words.map(w => [w]), times)
  if (exact.length || !words.length || !all.length) return { found: exact, loose: false }
  const texts = all.map(s => `${fold(s.text)}\n${aroundOf(s)}`)
  const known = wordsOf(texts)
  const groups = words.map(w => [w, ...insteadOf(w, known, x => texts.some(text => text.includes(x)))])
  const found = groups.some(g => g.length > 1) ? withWords(all, groups, times) : []
  return { found, loose: found.length > 0 }
}
/** Each group is one word, or others in its place. */
function withWords(all: Snippet[], words: string[][], times: ReadonlyMap<string, number>): Snippet[] {
  const found: { s: Snippet; score: number }[] = []
  for (const s of all) {
    const code = fold(s.text)
    const around = aroundOf(s)
    let score = s.inline ? 0 : 2
    if (!words.every(any => { const inCode = any.some(w => code.includes(w)); if (inCode) score += 3; return inCode || any.some(w => around.includes(w)) })) continue
    if (words.length && code.includes(words.map(any => any[0]).join(' '))) score += 4
    found.push({ s, score: words.length ? score : s.inline ? 0 : 1 })
  }
  return found.sort((a, b) => b.score - a.score || (times.get(b.s.path) ?? 0) - (times.get(a.s.path) ?? 0) || a.s.path.localeCompare(b.s.path) || a.s.from - b.s.from).map(f => f.s)
}
/** Whether there is any code at all. */
export const hasSnippets = (notes: Iterable<NoteText>) => { for (const n of notes) if (/^[ \t>]*(`{3}|~{3})/m.test(n.text) && snippetsOf(n).length) return true; return false }
