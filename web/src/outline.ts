import { frontmatterLines } from './meta.ts'

export interface Heading { level: number; title: string; /** Position in the text. */ at: number }
export function outlineOf(text: string): Heading[] {
  const out: Heading[] = []
  const lines = text.split('\n')
  const skip = frontmatterLines(lines.map(l => l.replace(/\r$/, '')))
  let fence = ''
  let at = 0
  lines.forEach((line, i) => {
    const f = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
    if (f && (!fence || f.startsWith(fence))) fence = fence ? '' : f
    const m = !fence && i >= skip && /^(#{1,6})\s+(.*\S)/.exec(line)
    if (m) out.push({ level: m[1]!.length, title: m[2]!.replace(/\s#+$/, '').replace(/!?\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, '$1').replace(/(\*\*|__|==|`)(.+?)\1/g, '$2'), at })
    at += line.length + 1
  })
  return out
}
const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
/** The number of the heading that "A" or "A#B" means, or -1. */
export function headingIndex(headings: Heading[], target: string): number {
  let i = -1
  for (const part of target.split('#').filter(Boolean)) {
    i = headings.findIndex((h, n) => n > i && plain(h.title) === plain(part))
    if (i < 0) return -1
  }
  return i
}
export const sameTitle = (a: string, b: string) => plain(a) !== '' && plain(a) === plain(b)
/** The part of a note under a heading ("A" or "A#B"), or the block with an id ("^id"). Null if there is none. */
export function sectionOf(text: string, target: string): string | null {
  if (target.startsWith('^')) {
    const id = new RegExp(`(?:^|\\s)\\^${target.slice(1).replace(/[^\w-]/g, '')}\\s*$`)
    const lines = text.split(/\r?\n/)
    const at = lines.findIndex(l => id.test(l))
    if (at < 0) return null
    let from = at
    // An item of a list stands alone. Otherwise the block is the paragraph, or the one before an id on its own line.
    if (!/^\s*(?:[-*+]|\d+[.)])\s/.test(lines[at]!)) {
      if (/^\s*\^/.test(lines[at]!)) while (from > 0 && !lines[from - 1]!.trim()) from--
      while (from > 0 && lines[from - 1]!.trim() && !/^#{1,6}\s/.test(lines[from - 1]!)) from--
    }
    return lines.slice(from, at + 1).join('\n').replace(id, '')
  }
  const headings = outlineOf(text)
  const i = headingIndex(headings, target)
  if (i < 0) return null
  const end = headings.find((h, n) => n > i && h.level <= headings[i]!.level)
  return text.slice(headings[i]!.at, end?.at)
}

/** Words a reader reads, without properties and comments. */
export function countWords(text: string): number {
  text = text.replace(/^[\s>]*!\[\[[^\]\n]+\|ink\]\][ \t]*$/gim, '')
  const lines = text.split(/\r?\n/)
  return (lines.slice(frontmatterLines(lines)).join('\n').replace(/<!--[\s\S]*?-->|%%[\s\S]*?%%/g, '').match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? []).length
}
