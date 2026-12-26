import type { Mark } from './fuzzy.ts'

/** A text with what was found in it. */
export function Marked({ text, marks }: { text: string; marks: Mark[] }) {
  const out = []
  let pos = 0
  for (const [a, b] of marks) {
    out.push(text.slice(pos, a), <mark key={a}>{text.slice(a, b)}</mark>)
    pos = b
  }
  return <>{out}{text.slice(pos)}</>
}
