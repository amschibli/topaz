/** The name of a note in the graph, in lines that are short enough, with the width of the widest. */
export interface Label { lines: string[]; width: number }

/** Breaks a name into at most `most` lines. What is left over is cut off with "…". */
export function wrapLabel(name: string, max: number, most: number, measure: (s: string) => number): Label {
  const cut = (s: string) => {
    if (measure(s) <= max) return s
    const chars = [...s]
    while (chars.length > 1 && measure(chars.join('').trimEnd() + '…') > max) chars.pop()
    return chars.join('').trimEnd() + '…'
  }
  const lines: string[] = []
  let line = ''
  const words = name.split(/\s+/).filter(Boolean)
  for (const [i, word] of words.entries()) {
    const longer = line ? line + ' ' + word : word
    if (!line || measure(longer) <= max) { line = longer; continue }
    if (lines.length === most - 1) { line = [line, ...words.slice(i)].join(' '); break }
    lines.push(line)
    line = word
  }
  const all = [...lines, line].map(cut)
  return { lines: all, width: Math.max(...all.map(measure)) }
}

export interface Dot { x: number; y: number; r: number }
export type Side = 'below' | 'above'
export interface Wish {
  dot: Dot
  /** The space between the dot and its label. */
  gap: number
  width: number
  height: number
  /** Where it was in the last picture, or null if it was not there. */
  was: Side | null
  /** Is shown in any case, below its dot. */
  must: boolean
}

/** Which labels have room and where, the first ones before the others. They cover neither each other nor one of the dots. */
export function placeLabels(wishes: readonly Wish[], dots: readonly Dot[], width: number, height: number): (Side | null)[] {
  const taken: [x0: number, y0: number, x1: number, y1: number][] = []
  return wishes.map(w => {
    const { x, y, r } = w.dot
    const [x0, x1] = [x - w.width / 2, x + w.width / 2]
    // One that is there stays until it really touches something, and a new one needs some space. Otherwise they would flicker.
    const by = w.was ? -2 : 6
    const free = (y0: number, y1: number) => !taken.some(t => x0 - by < t[2] && x1 + by > t[0] && y0 - by < t[3] && y1 + by > t[1])
      && !dots.some(d => d !== w.dot && x0 - by < d.x + d.r && x1 + by > d.x - d.r && y0 - by < d.y + d.r && y1 + by > d.y - d.r)
    for (const side of w.must ? ['below'] as const : w.was === 'above' ? ['above', 'below'] as const : ['below', 'above'] as const) {
      const y0 = side === 'below' ? y + r + w.gap : y - r - w.gap - w.height
      const y1 = y0 + w.height
      if (x1 < 0 || x0 > width || y1 < 0 || y0 > height || !(w.must || free(y0, y1))) continue
      taken.push([x0, y0, x1, y1])
      return side
    }
    return null
  })
}
