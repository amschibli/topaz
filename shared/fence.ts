/**
 * The signs of a line that begins a block of code, or ends the one that `open` began. Anything else is undefined. The end of a
 * block has nothing behind its signs, so "```js" within a block of "```" is part of the code.
 */
export function fenceIn(line: string, open = '', quoted = false): string | undefined {
  const m = (quoted ? /^[\s>]*(`{3,}|~{3,})(.*)/ : /^\s*(`{3,}|~{3,})(.*)/).exec(line)
  return m && (!open || (m[1]!.startsWith(open) && !m[2]!.trim())) ? m[1] : undefined
}
