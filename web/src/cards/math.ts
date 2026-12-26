/**
 * Finds LaTeX math in note text: $$...$$ over several lines, and $...$ within one line.
 * Adapted from https://github.com/st3v3nmw/obsidian-spaced-repetition, MIT License,
 * Copyright (c) 2021 - 2024 Stephen Mwangi.
 */
export interface MathSpan {
  start: number; // index of the opening delimiter
  end: number; // index just past the closing delimiter
}

/**
 * Find every math span in `text`.
 *
 * @param text - Note or card text, possibly spanning many lines
 * @returns The spans in order, delimiters included
 */
export function findMathSpans(text: string): MathSpan[] {
  const spans: MathSpan[] = []
  let fence: string | null = null; // the opening fence run while inside a fenced code block
  let displayStart = -1; // start of an open $$ span, or -1

  let offset = 0
  for (const line of text.split("\n")) {
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/)
    if (displayStart < 0 && fence !== null) {
      if (fenceMatch && fenceMatch[1]![0] === fence[0] && fenceMatch[1]!.length >= fence.length)
        fence = null
    } else if (displayStart < 0 && fenceMatch) {
      fence = fenceMatch[1]!
    } else {
      displayStart = scanLine(line, offset, displayStart, spans)
    }
    offset += line.length + 1
  }
  return spans
}

// Scan one line outside fenced code. Returns the start of a display span still open at the end
// of the line (or -1), pushing completed spans.
function scanLine(line: string, offset: number, displayStart: number, spans: MathSpan[]): number {
  let j = 0
  let hopeless = 0 // no `$` before this place has an end. Without it, a line full of them takes minutes
  while (j < line.length) {
    const c = line[j]
    if (displayStart >= 0) {
      if (c === "\\") {
        j += 2
      } else if (line.startsWith("$$", j)) {
        spans.push({ start: displayStart, end: offset + j + 2 })
        displayStart = -1
        j += 2
      } else {
        j++
      }
      continue
    }
    if (c === "\\") {
      j += 2
    } else if (c === "`") {
      let run = 1
      while (line[j + run] === "`") run++
      const close = findBacktickRun(line, j + run, run)
      j = close >= 0 ? close + run : j + run
    } else if (line.startsWith("$$", j)) {
      displayStart = offset + j
      j += 2
    } else if (c === "$") {
      const close = j < hopeless ? -1 : findInlineMathClose(line, j)
      if (close < -1) hopeless = -close
      if (close >= 0) {
        spans.push({ start: offset + j, end: offset + close + 1 })
        j = close + 1
      } else {
        j++
      }
    } else {
      j++
    }
  }
  return displayStart
}

// Index of a run of exactly `run` backticks at or after `from`, or -1.
function findBacktickRun(line: string, from: number, run: number): number {
  for (let k = from; k < line.length; k++) {
    if (line[k] !== "`") continue
    let len = 1
    while (line[k + len] === "`") len++
    if (len === run) return k
    k += len - 1
  }
  return -1
}

// For an opening `$` at `open`, the index of the matching closing `$` on the line. Or -1 if it opens nothing, or
// minus the place up to which there is no end, for any other `$` before it either.
function findInlineMathClose(line: string, open: number): number {
  const first = line[open + 1]
  if (first === undefined || /\s/.test(first)) return -1
  for (let k = open + 1; k < line.length; k++) {
    const c = line[k]
    if (c === "\\") {
      k++
      continue
    }
    if (c !== "$") continue
    if (line[k + 1] === "$") return -k; // a `$$` inside: not a well-formed inline span
    if (/\s/.test(line[k - 1]!) || /[0-9]/.test(line[k + 1] ?? "")) continue
    return k
  }
  return -line.length
}

/** Blanks out the math (or everything else), keeping all positions. */
export function splitMath(text: string): { textOnly: string; mathOnly: string } {
  const blank = (s: string) => s.replace(/[^\n]/g, ' ')
  let textOnly = ''
  let mathOnly = ''
  let at = 0
  for (const { start, end } of findMathSpans(text)) {
    textOnly += text.slice(at, start) + blank(text.slice(start, end))
    mathOnly += blank(text.slice(at, start)) + text.slice(start, end)
    at = end
  }
  return { textOnly: textOnly + text.slice(at), mathOnly: mathOnly + blank(text.slice(at)) }
}

/** Swaps math for placeholders, so other syntax is not looked for inside it. */
export function maskMath(text: string): { text: string; restore: (s: string) => string } {
  const kept: string[] = []
  let out = ''
  let at = 0
  for (const { start, end } of findMathSpans(text)) {
    out += text.slice(at, start) + `\uE010${kept.push(text.slice(start, end)) - 1}\uE011`
    at = end
  }
  return { text: out + text.slice(at), restore: s => s.replace(/\uE010(\d+)\uE011/g, (_, i) => kept[Number(i)]!) }
}
