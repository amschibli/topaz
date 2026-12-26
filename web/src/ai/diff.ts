export interface DiffLine { kind: 'same' | 'old' | 'new' | 'gap'; text: string }

/** Line by line comparison, with two unchanged lines around every change. */
export const diffLines = (before: string, after: string): DiffLine[] => withGaps(allLines(before, after))

/** The same with all lines. `key` says what of a line counts. */
export function allLines(before: string, after: string, key = (line: string) => line): DiffLine[] {
  const a = before.split('\n')
  const b = after.split('\n')
  const [ka, kb] = [a.map(key), b.map(key)]
  let start = 0
  while (start < a.length && start < b.length && ka[start] === kb[start]) start++
  let end = 0
  while (end < a.length - start && end < b.length - start && ka[a.length - 1 - end] === kb[b.length - 1 - end]) end++
  const x = a.slice(start, a.length - end)
  const y = b.slice(start, b.length - end)
  const same = (i: number, j: number) => ka[start + i] === kb[start + j]
  const out: DiffLine[] = a.slice(0, start).map(text => ({ kind: 'same', text }))
  if (x.length * y.length > 4_000_000) {
    out.push(...x.map(text => ({ kind: 'old' as const, text })), ...y.map(text => ({ kind: 'new' as const, text })))
  } else {
    // Longest common subsequence.
    const w = y.length + 1
    const t = new Uint32Array((x.length + 1) * w)
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) {
      t[i * w + j] = same(i, j) ? t[(i + 1) * w + j + 1]! + 1 : Math.max(t[(i + 1) * w + j]!, t[i * w + j + 1]!)
    }
    let [i, j] = [0, 0]
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && same(i, j)) { out.push({ kind: 'same', text: x[i]! }); i++; j++ }
      else if (i < x.length && (j === y.length || t[(i + 1) * w + j]! >= t[i * w + j + 1]!)) out.push({ kind: 'old', text: x[i++]! })
      else out.push({ kind: 'new', text: y[j++]! })
    }
  }
  out.push(...a.slice(a.length - end).map(text => ({ kind: 'same' as const, text })))
  return out
}

function withGaps(out: DiffLine[]): DiffLine[] {
  const keep = out.map((_, i) => out.slice(Math.max(0, i - 2), i + 3).some(l => l.kind !== 'same'))
  const short: DiffLine[] = []
  out.forEach((l, i) => {
    if (keep[i]) short.push(l)
    else if (short.at(-1)?.kind !== 'gap') short.push({ kind: 'gap', text: '' })
  })
  if (short.at(-1)?.kind === 'gap') short.pop()
  if (short[0]?.kind === 'gap') short.shift()
  return short
}
