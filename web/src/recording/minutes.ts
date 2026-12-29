/** Puts the outcome of a meeting into its note. */
import { fenceIn } from '../../../shared/fence.ts'
import type { Minutes } from '../api.ts'
import { t } from '../i18n.ts'
import { splitFrontmatter } from '../properties.ts'
import { tagFor } from '../tasks/people.ts'
import { participantsOf } from '../tasks/tasks.ts'

/** How these headings are called in notes, also in those of others and in the other language. */
export const HEADINGS = {
  summary: /^(?:summary|zusammenfassung)$/iu,
  decisions: /^(?:decisions?|beschl(?:uss|üsse)|entscheide?|entscheidung(?:en)?)$/iu,
  tasks: /^(?:tasks?|to-?dos?|action items?|next steps|aufgaben?|pendenzen|nächste schritte)$/iu,
}
export const taskLine = (x: Minutes['tasks'][number], people: string[], me: string) => `- [ ] ${x.who ? x.who + ': ' : ''}${x.text}${tagFor(x.who, people, me)}${x.due ? ` 📅 ${x.due}` : ''}`

/** Adds the points under their headings, which are made if they are missing. Points without any text in the note make room. `me` are the names of the user. */
export function withMinutes(note: string, m: Minutes, me = ''): string {
  const eol = note.includes('\r\n') ? '\r\n' : '\n'
  const lines = note.split(/\r?\n/)
  const head = splitFrontmatter(note).head.split(/\r?\n/).length - 1
  const headings = () => {
    let fence = ''
    return lines.flatMap((l, i) => {
      const f = fenceIn(l, fence)
      if (f) fence = fence ? '' : f
      const h = !fence && !f && i >= head ? /^(#{1,6})\s+(.*?)\s*#*$/.exec(l) : null
      return h ? [{ at: i, level: h[1]!.length, name: h[2]! }] : []
    })
  }
  const add = (kind: keyof typeof HEADINGS, title: string, points: string[]) => {
    if (!points.length) return
    const all = headings()
    const found = all.find(h => HEADINGS[kind].test(h.name))
    if (!found) {
      // A summary is read first. The rest follows at the end.
      const first = kind === 'summary' ? all.find(h => h.level > 1) : undefined
      if (first) lines.splice(first.at, 0, `## ${title}`, '', ...points, '')
      else { while (lines.length && !lines.at(-1)!.trim()) lines.pop(); lines.push('', `## ${title}`, '', ...points, '') }
      return
    }
    let end = all.find(h => h.at > found.at)?.at ?? lines.length
    for (let i = end - 1; i > found.at; i--) if (/^\s*[-*+](?:\s+\[ \])?\s*$/.test(lines[i]!)) { lines.splice(i, 1); end-- }
    while (end > found.at + 1 && !lines[end - 1]!.trim()) { lines.splice(end - 1, 1); end-- }
    lines.splice(end, 0, ...(end === found.at + 1 || !/^\s*(?:[-*+]|\d+[.)])\s/.test(lines[end - 1]!) ? [''] : []), ...points, '')
  }
  add('summary', t`Summary`, m.summary.map(x => `- ${x}`))
  add('decisions', t`Decisions`, m.decisions.map(x => `- ${x}`))
  add('tasks', t`Tasks`, m.tasks.map(x => taskLine(x, participantsOf(note), me)))
  return lines.join(eol).replace(/(?:\r?\n)*$/, eol)
}
