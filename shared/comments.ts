/** What may begin something here: a block of code, also in a quote or list, code in a line, or a comment. */
const BEGIN = /^((?:[ \t>]|[-*+][ \t]|\d{1,9}[.)][ \t])*)(`{3,}(?=[^`\n]*$)|~{3,})[^\n]*(?:\n|$)|`+|<!--|%%/gm
const quotes = (s: string) => s.split('>').length

/** Where a block of code ends whose first line is over at `from`, or -1 if it goes on to the end. */
function endOfBlock(text: string, from: number, before: string, fence: string): number {
  // In a list, a line that is not indented is no longer part of it. Below the sign of the list, nobody knows that it is one.
  const listed = /[^ \t>]/.test(before)
  let left = -1
  const close = new RegExp(`^${fence[0]}{${fence.length},}[ \\t]*\\r?$`)
  for (let at = from; at < text.length;) {
    const next = text.indexOf('\n', at)
    const line = text.slice(at, next < 0 ? undefined : next)
    const start = /^[ \t>]*/.exec(line)![0]
    const indent = start.split('>').slice(0, quotes(before)).join('>').length
    if (quotes(start) < quotes(before)) return at
    if (indent < before.length && line.trim()) { if (listed) return at; if (left < 0) left = at }
    if (quotes(start) === quotes(before) && start.length < before.length + 4 && close.test(line.slice(start.length))) return next < 0 ? text.length : next + 1
    if (next < 0) break
    at = next + 1
  }
  return left
}
/** The length of each run of "`" in the line that begins at `from`, with the place after the last such run. */
function runsIn(text: string, from: number): { to: number; last: Map<number, number> } {
  const to = text.indexOf('\n', from)
  const last = new Map<number, number>()
  for (const m of text.slice(from, to < 0 ? undefined : to).matchAll(/`+/g)) last.set(m[0].length, from + m.index + m[0].length)
  return { to: to < 0 ? text.length : to, last }
}
/** Where code in a line ends that begins with this many "`". */
function endOfCode(text: string, from: number, ticks: number): number {
  for (let i = from; ; i++) {
    if (text[i] !== '`') continue
    const start = i
    while (text[i] === '`') i++
    if (i - start === ticks) return i
  }
}

/**
 * The text without what only its writer should see. Comments in code stay. One that begins a line and is never closed goes on
 * to the end, as in HTML and Obsidian. In doubt something is left out, because notes are shared like this. It goes through the text once:
 * with one large pattern, some texts took minutes.
 */
export function withoutComments(text: string): string {
  let out = ''
  let kept = 0
  let at = 0
  let line = { to: -1, last: new Map<number, number>() }
  const never = { '-->': false, '%%': false }
  const find = (end: keyof typeof never, from: number) => {
    const i = never[end] ? -1 : text.indexOf(end, from)
    if (i < 0) never[end] = true
    return i
  }
  for (;;) {
    BEGIN.lastIndex = at
    const m = BEGIN.exec(text)
    if (!m) break
    at = m.index + m[0].length
    if (m[2]) {
      const end = endOfBlock(text, at, m[1]!, m[2])
      if (end >= 0) at = end
      // So far to the right it is only a block if it also ends.
      else if (/(?: {4}|\t)$/.test(m[1]!)) at = m.index + m[1]!.length + m[2].length
      else break
    } else if (m[0][0] === '`') {
      // After a "\" the first one is an ordinary character.
      if (/(?:^|[^\\])(?:\\\\)*\\$/.test(text.slice(Math.max(0, m.index - 20), m.index))) { at = m.index + 1; continue }
      if (at > line.to) line = runsIn(text, at)
      if ((line.last.get(m[0].length) ?? 0) > at) at = endOfCode(text, at, m[0].length)
    } else {
      const html = m[0] === '<!--'
      const end = html ? find('-->', at) : find('%%', at)
      const open = end < 0 && /(?:^|\n)[ \t>]*$/.test(text.slice(Math.max(0, m.index - 20), m.index))
      if (end < 0 && !open) continue
      out += text.slice(kept, m.index)
      kept = at = open ? text.length : end + (html ? 3 : 2)
    }
  }
  return out + text.slice(kept)
}
