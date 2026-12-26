/** Markdown tables as rows of cells. The first row is the header. */
export type Align = '' | 'left' | 'center' | 'right'
export interface Table { rows: string[][]; align: Align[] }

/** Cells of a line. A pipe inside a cell is written "\|". */
export function splitRow(line: string): string[] {
  const cells: string[] = []
  let cell = ''
  const s = line.trim()
  for (let i = s.startsWith('|') ? 1 : 0; i < s.length; i++) {
    if (s[i] === '\\' && i + 1 < s.length) { cell += s[i]! + s[++i]!; continue }
    if (s[i] === '|') { cells.push(cell.trim()); cell = ''; continue }
    cell += s[i]
  }
  if (cell.trim() || !s.endsWith('|') || !cells.length) cells.push(cell.trim())
  return cells
}
function delimiter(line: string | undefined): Align[] | null {
  if (!line?.includes('|') || !/^[\s|:-]+$/.test(line)) return null
  const cells = splitRow(line)
  if (!cells.every(c => /^:?-+:?$/.test(c))) return null
  return cells.map(c => (c.startsWith(':') ? (c.endsWith(':') ? 'center' : 'left') : c.endsWith(':') ? 'right' : ''))
}

/** Whether a table starts at this line, and its last line. Lines count from 0. */
export function tableFrom(lines: string[], first: number): { last: number; table: Table } | null {
  const head = lines[first]
  if (!head?.includes('|') || /^(\t| {4})/.test(head)) return null
  const align = delimiter(lines[first + 1])
  const header = splitRow(head)
  if (!align || header.length !== align.length) return null
  let last = first + 1
  const rows = [header]
  while (lines[last + 1]?.includes('|')) {
    const cells = splitRow(lines[++last]!).slice(0, align.length)
    while (cells.length < align.length) cells.push('')
    rows.push(cells)
  }
  return { last, table: { rows, align } }
}

/** All tables outside of code blocks, with their first and last line. */
export function findTables(lines: string[]): { first: number; last: number }[] {
  const out: { first: number; last: number }[] = []
  let fence = ''
  for (let i = 0; i < lines.length; i++) {
    const f = /^\s*(`{3,}|~{3,})/.exec(lines[i]!)?.[1]
    if (f && (!fence || f.startsWith(fence))) { fence = fence ? '' : f; continue }
    if (fence) continue
    const t = tableFrom(lines, i)
    if (t) { out.push({ first: i, last: t.last }); i = t.last }
  }
  return out
}

const width = (s: string) => [...s].length
/** Longer cells may stick out, or every line would become as long as the longest cell. */
const MAX = 40

/** The table as aligned text, and where each cell starts and ends in its line. */
export function layout(t: Table): { lines: string[]; cells: { from: number; to: number }[][] } {
  const widths = t.align.map((_, c) => Math.max(3, Math.min(MAX, Math.max(...t.rows.map(r => width(r[c]!))))))
  const cells: { from: number; to: number }[][] = []
  const lines = t.rows.map(row => {
    let line = '|'
    cells.push(row.map((cell, c) => {
      const room = Math.max(0, widths[c]! - width(cell))
      const before = t.align[c] === 'right' ? room : t.align[c] === 'center' ? Math.floor(room / 2) : 0
      const from = line.length + 1 + before
      line += ' ' + ' '.repeat(before) + cell + ' '.repeat(room - before) + ' |'
      return { from, to: from + cell.length }
    }))
    return line
  })
  const rule = t.align.map((a, c) => {
    const w = widths[c]!
    return a === 'center' ? ':' + '-'.repeat(w - 2) + ':' : a === 'left' ? ':' + '-'.repeat(w - 1) : a === 'right' ? '-'.repeat(w - 1) + ':' : '-'.repeat(w)
  })
  lines.splice(1, 0, `| ${rule.join(' | ')} |`)
  return { lines, cells }
}

/** Which cell a position in a line belongs to. */
export function columnAt(line: string, at: number): number {
  let col = -1
  let i = line.length - line.trimStart().length
  if (line[i] !== '|') col = 0
  for (; i < at; i++) {
    if (line[i] === '\\') i++
    else if (line[i] === '|') col++
  }
  return Math.max(0, col)
}
