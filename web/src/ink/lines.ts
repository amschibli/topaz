import { syntaxTree } from '@codemirror/language'
import type { EditorState, Line, Text } from '@codemirror/state'
import { findRich } from '../blocks.ts'
import { frontmatterEnd } from '../livePreview.ts'

/** The line in a note that shows a page of writing. It is right below the line that the writing belongs to. */
export const INK = /^[\s>]*!\[\[([^\]|#\n]+\.svg)\|ink\]\][ \t]*$/i
const SCHEDULE = /^[\s>]*<!--SR:/
export interface InkLine {
  /** The line itself, without its line end. */
  from: number
  to: number
  target: string
  /** The line it belongs to. */
  anchor: number
  anchorTo: number
  /** The end of what comes before the writing: that line, or the schedule of a flashcard below it. */
  before: number
}
export function findInk(doc: Text): InkLine[] {
  const out: InkLine[] = []
  if (!/\|ink\]\]/i.test(doc.toString())) return out
  for (let n = 2; n <= doc.lines; n++) {
    const line = doc.line(n)
    const target = INK.exec(line.text)?.[1]
    if (!target) continue
    const before = doc.line(n - 1)
    // Two below each other belong to the same line.
    const last = out.at(-1)
    const same = last?.to === before.to ? last : null
    const anchor = !same && n > 2 && SCHEDULE.test(before.text) ? doc.line(n - 2) : before
    out.push({ from: line.from, to: line.to, target: target.trim(), anchor: same?.anchor ?? anchor.from, anchorTo: same?.anchorTo ?? anchor.to, before: same?.before ?? before.to })
  }
  return out
}

const BLOCKS = new Set(['FencedCode', 'CodeBlock', 'Table', 'HTMLBlock', 'CommentBlock'])
/** The end of the table, code or formula that this line is a part of. Nothing can be put into those. */
function blockEnd(state: EditorState, line: Line): number | null {
  const fm = frontmatterEnd(state)
  if (line.from < fm) return Math.max(line.to, fm - 1)
  let end: number | null = null
  for (let node: { name: string; to: number; parent: unknown } | null = syntaxTree(state).resolveInner(line.from + /^\s*/.exec(line.text)![0].length, 1); node; node = node.parent as typeof node) if (BLOCKS.has(node.name)) end = node.to
  for (const r of findRich(state)) if (r.block && r.from <= line.to && r.to >= line.from) end = Math.max(end ?? 0, r.to)
  return end
}

export interface Place {
  /** The line that the writing belongs to. */
  anchor: number
  over: boolean
  change: { from: number; insert: string } | null
  /** Where the anchor will be after the change. */
  anchorAfter: number
}
/** Where new writing goes that begins at this line, or below the end of the note. `link` is what the line has to show. */
export function placeFor(state: EditorState, line: Line, below: boolean, link: string): Place {
  const { doc } = state
  const show = `![[${link}|ink]]`
  const atEnd = (over: boolean): Place => {
    const last = doc.line(doc.lines)
    if (!last.text.trim()) return { anchor: last.from, over, change: { from: last.to, insert: `\n${show}\n` }, anchorAfter: last.from }
    return { anchor: last.from, over, change: { from: last.to, insert: `\n\n${show}\n` }, anchorAfter: last.to + 1 }
  }
  if (below) return atEnd(false)
  if (SCHEDULE.test(line.text) && line.number > 1) line = doc.line(line.number - 1)
  let over = !!line.text.trim()
  for (let end = blockEnd(state, line); end !== null; end = blockEnd(state, line)) {
    over = true
    const at = doc.lineAt(Math.min(end, doc.length))
    if (at.number >= doc.lines) return atEnd(true)
    line = doc.line(at.number + 1)
  }
  let last = line
  while (last.number < doc.lines && (SCHEDULE.test(doc.line(last.number + 1).text) || INK.test(doc.line(last.number + 1).text))) last = doc.line(last.number + 1)
  const quote = /^[\s>]*/.exec(line.text)![0]
  const list = /^(?:[-*+]|\d+[.)])[ \t]+/.exec(line.text.slice(quote.length))?.[0].length ?? 0
  // Other programs would take the next line as a part of the same paragraph.
  const next = !line.text.trim() && last.number < doc.lines && doc.line(last.number + 1).text.trim() ? '\n' : ''
  return { anchor: line.from, over, change: { from: last.to, insert: `\n${quote}${' '.repeat(list)}${show}${next}` }, anchorAfter: line.from }
}
