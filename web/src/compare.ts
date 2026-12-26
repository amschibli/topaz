import { allLines } from './ai/diff.ts'

export interface CodeBlock { language: string; text: string }
/** The blocks of code in a note, in their order. */
export const codeBlocks = (note: string): CodeBlock[] => codeLines(note).blocks.map(({ language, text }) => ({ language, text }))
/** The same with the first and last line of each block, and all lines with their ends. */
export function codeLines(note: string): { blocks: (CodeBlock & { line: number; end: number })[]; lines: string[] } {
  const out: (CodeBlock & { line: number; end: number })[] = []
  let open: { indent: number; fence: string; language: string; lines: string[]; line: number } | null = null
  const all = note.match(/[^\n]*\n|[^\n]+$/g) ?? []
  for (const [i, raw] of all.entries()) {
    const line = raw.replace(/\r?\n$/, '')
    const m = /^([ \t>]*)(`{3,}|~{3,})\s*([^\s`{]*)/.exec(line)
    if (open) {
      if (m && m[2]!.startsWith(open.fence) && !line.slice(m[1]!.length + m[2]!.length).trim()) { out.push({ language: open.language, text: open.lines.join('\n'), line: open.line, end: i }); open = null }
      else open.lines.push(line.slice(Math.min(open.indent, /^[ \t>]*/.exec(line)![0].length)))
    } else if (m) open = { indent: m[1]!.length, fence: m[2]!, language: m[3]!, lines: [], line: i }
  }
  if (open) out.push({ language: open.language, text: open.lines.join('\n'), line: open.line, end: all.length - 1 })
  return { blocks: out, lines: all }
}

export interface Side { line: number; text: string; /** The part that differs, if the line is alike otherwise. */ from?: number; to?: number }
export type Row = { kind: 'same' | 'changed'; left: Side | null; right: Side | null } | { kind: 'gap'; hidden: number }

/** Where two lines begin and stop to differ. Null if they have hardly anything in common. */
function changedPart(a: string, b: string): [from: number, toA: number, toB: number] | null {
  let from = 0
  while (from < a.length && from < b.length && a[from] === b[from]) from++
  let end = 0
  while (end < a.length - from && end < b.length - from && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  return a.slice(0, from).trim().length + a.slice(a.length - end).trim().length < Math.min(a.trim().length, b.trim().length) * 0.3 ? null : [from, a.length - end, b.length - end]
}

/** Both texts side by side. Changed lines stand next to those that took their place. */
export function rows(before: string, after: string, o: { spaces: boolean; all: boolean }): { rows: Row[]; changes: number } {
  const key = o.spaces ? (s: string) => s.replace(/\s+/g, ' ').trim() : undefined
  const plain = (s: string) => s.replaceAll('\r\n', '\n').replace(/\n+$/, '')
  const [a, b] = [plain(before), plain(after)]
  const right = b.split('\n')
  const out: Row[] = []
  let [i, j, changes] = [0, 0, 0]
  let old: Side[] = []
  let fresh: Side[] = []
  const flush = () => {
    if (old.length || fresh.length) changes++
    for (let n = 0; n < Math.max(old.length, fresh.length); n++) {
      const [l, r] = [old[n] ?? null, fresh[n] ?? null]
      const part = l && r && changedPart(l.text, r.text)
      out.push({ kind: 'changed', left: l && { ...l, ...(part && { from: part[0], to: part[1] }) }, right: r && { ...r, ...(part && { from: part[0], to: part[2] }) } })
    }
    old = []
    fresh = []
  }
  for (const l of allLines(a, b, key)) {
    if (l.kind === 'old') old.push({ line: ++i, text: l.text })
    else if (l.kind === 'new') fresh.push({ line: ++j, text: l.text })
    else { flush(); out.push({ kind: 'same', left: { line: ++i, text: l.text }, right: { line: ++j, text: right[j - 1]! } }) }
  }
  flush()
  if (o.all) return { rows: out, changes }
  const keep = out.map((_, n) => out.slice(Math.max(0, n - 3), n + 4).some(r => r.kind === 'changed'))
  const short: Row[] = []
  out.forEach((r, n) => {
    const last = short.at(-1)
    if (keep[n]) short.push(r)
    else if (last?.kind === 'gap') last.hidden++
    else short.push({ kind: 'gap', hidden: 1 })
  })
  return { rows: short, changes }
}

/** What one side shows. Without a path it is a text that was pasted here and is not kept. */
export interface Part { path: string | null; /** -1 is the whole note. */ block: number; pasted: string }
export const wholeNote = (path: string | null): Part => ({ path, block: -1, pasted: '' })
/** Two blocks of the same note, or two notes. */
export const startWith = (a: string, b: string | null): [Part, Part] => (a === b ? [{ ...wholeNote(a), block: 0 }, { ...wholeNote(a), block: 1 }] : [wholeNote(a), wholeNote(b)])
