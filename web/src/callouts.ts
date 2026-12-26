/** Boxes like "> [!warning]- Title". Unknown types look like a note, as in Obsidian. */
const KINDS: Record<string, string> = {}
for (const [kind, names] of Object.entries({
  info: 'note info todo', summary: 'abstract summary tldr', good: 'tip hint important success check done', warn: 'question help faq warning caution attention',
  bad: 'failure fail missing danger error bug', example: 'example', quote: 'quote cite',
})) for (const n of names.split(' ')) KINDS[n] = kind

export interface Callout { kind: string; title: string; fold: '' | '+' | '-'; /** Length of "[!type]-" and the spaces after it. */ mark: number }
export function calloutOf(line: string): Callout | null {
  const m = /^\[!([\w -]+)(?:\|[^\]]*)?\]([+-]?)[ \t]*/.exec(line)
  if (!m) return null
  const type = m[1]!.trim().toLowerCase()
  if (!type) return null
  return {
    kind: Object.hasOwn(KINDS, type) ? KINDS[type]! : 'info', fold: m[2] as Callout['fold'], mark: m[0].length,
    title: line.slice(m[0].length).trim() || type[0]!.toUpperCase() + type.slice(1).replaceAll('-', ' '),
  }
}
