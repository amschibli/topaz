/** The scratchpad is a note like any other. Here is what turns a part of it into something else. */
export interface Part { from: number; to: number; text: string }
/** What is selected, or the block of lines at the cursor. Null if there is nothing. */
export function partAt(text: string, from: number, to: number): Part | null {
  if (from === to) {
    const lines = [...text.matchAll(/[^\n]*(?:\n|$)/g)].filter(m => m[0]).map(m => ({ from: m.index, to: m.index + m[0].length, text: m[0] }))
    let at = lines.findIndex(l => from < l.to)
    if (at < 0) at = lines.length - 1
    // Below the last block, where the cursor is after writing it, the block above is meant.
    while (at > 0 && !lines[at]!.text.trim()) at--
    if (at < 0 || !lines[at]!.text.trim()) return null
    let last = at
    while (at > 0 && lines[at - 1]!.text.trim()) at--
    while (last < lines.length - 1 && lines[last + 1]!.text.trim()) last++
    from = lines[at]!.from
    to = lines[last]!.to
  }
  const found = text.slice(from, to)
  return found.trim() ? { from, to, text: found.replace(/^(?:[^\S\n]*\r?\n)+|\s+$/g, '') } : null
}
/** The text without that part, with one empty line where it was. */
export function without(text: string, p: Part): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const [before, after] = [text.slice(0, p.from), text.slice(p.to)]
  // Within a line, only the words go.
  if (before && !before.endsWith('\n') && after && !/^\r?\n/.test(after)) return before.replace(/ $/, '') + (/^\s/.test(after) || !/ $/.test(before) ? after : ' ' + after)
  const [a, b] = [before.trimEnd(), after.replace(/^\s*\n/, '').trimEnd()]
  return [a, b].filter(Boolean).join(eol + eol) + (a || b ? eol : '')
}
const SIGNS = /^\s*(?:>\s*)*(?:#{1,6}\s+|(?:[-*+]|\d+[.)])\s+(?:\[.\]\s+)?)?/
/** Each line as a task of its own. */
export const asTasks = (text: string) => text.split(/\r?\n/).map(l => l.replace(SIGNS, '').trim()).filter(Boolean).map(l => `- [ ] ${l}`)
/** A name for a note with this text: its first line, without signs. */
export function titleOf(text: string): string {
  const line = text.split(/\r?\n/).map(l => l.replace(SIGNS, '').trim()).find(Boolean) ?? ''
  const plain = line.replace(/!?\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`~=]{1,3}/g, '').replace(/[\\/:*?"<>|#^[\]\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '')
  if (plain.length <= 60) return plain
  return plain.slice(0, 61).replace(/\s+\S*$/, '').slice(0, 60).trim()
}
export const scratchPath = (wanted: string) => (wanted.trim().replace(/^\/+|\/+$|\.md$/gi, '') || 'Scratchpad') + '.md'
