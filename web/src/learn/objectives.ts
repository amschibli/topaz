/** The learning goals for an exam, and whether the notes cover them. */
import type { GoalCheck } from '../api.ts'
import { t } from '../i18n.ts'
import { splitFrontmatter } from '../properties.ts'
import { plain } from '../tasks/plain.ts'
import type { Source } from './summary.ts'

/** The server takes no more at once. */
export const MOST_GOALS = 100
const POINT = /^(\s*)(?:>\s*)*(?:[-*+•◦▪‣·–☐□✓]|o(?=\s)|\d{1,3}(?:\.\d{1,3})*[.)]|\d{1,3}(?:\.\d{1,3})+|[a-z][.)])\s+(?:\[.\]\s+)?(.*\S)/u

/** One goal for each point of a list, or for each line if there are no points. Lines that a PDF file has broken come together again. */
export function goalsIn(text: string): string[] {
  const lines = splitFrontmatter(text).body.split(/\r?\n/).map(l => l.replaceAll('\t', '    '))
  const list = lines.some(l => POINT.test(l))
  const out: { text: string; indent: number }[] = []
  /** Points that only introduce those below them, such as "Cells:". */
  let above: { text: string; indent: number }[] = []
  let open = false
  for (const line of lines) {
    if (!line.trim() || /^\s*(?:#{1,6}\s|---+\s*$|```)/.test(line)) { open = false; continue }
    const m = list ? POINT.exec(line) : /^(\s*)(.*\S)/.exec(line)
    if (!m || (!list && open && /^\p{Ll}/u.test(m[2]!))) {
      // The rest of the line before. Before the first point, it is an introduction.
      const last = out.at(-1)
      if (open && last) last.text = last.text.replace(/(\p{L})-$/u, '$1') + (/\p{L}-$/u.test(last.text) && /^\p{Ll}/u.test(line.trim()) ? '' : ' ') + line.trim()
      continue
    }
    const indent = m[1]!.length
    above = above.filter(a => a.indent < indent)
    // In a note from here, the goal is bold and the result comes after it.
    const own = /^\*\*(.+?)\*\*(?=$| [(–])/.exec(m[2]!)?.[1] ?? m[2]!
    if (own.endsWith(':')) { if (list) above.push({ text: own, indent }); open = false; continue }
    out.push({ text: [...above.map(a => a.text), own].join(' '), indent })
    open = true
  }
  return [...new Set(out.map(g => plain(g.text).replace(/\s+/g, ' ').trim().slice(0, 1000)).filter(g => /\p{L}{2}/u.test(g)))]
}

export type State = GoalCheck['state'] | 'unknown'
export interface Result { goal: string; state: State; missing: string; sources: Source[] }
/** In the order in which they matter. */
export const ORDER: State[] = ['missing', 'partly', 'unknown', 'covered']
export const TITLES: Record<State, string> = { missing: t`Missing`, partly: t`Partly there`, covered: t`Covered`, unknown: t`Not checked` }
/** What nobody can look up in the notes does not count as covered. */
export function resultsOf(goals: string[], checks: (GoalCheck | null)[], sources: Source[]): Result[] {
  return goals.map((goal, i) => {
    const c = checks[i]
    if (!c) return { goal, state: 'unknown', missing: '', sources: [] }
    const found = c.sources.flatMap(n => sources[n - 1] ?? [])
    if (c.state === 'covered' && !found.length) return { goal, state: 'partly', missing: t`The AI does not say where it is in your notes.`, sources: [] }
    return { goal, state: c.state, missing: c.state === 'covered' ? '' : c.missing, sources: c.state === 'missing' ? [] : found }
  })
}

/** The result as a note. It can be compared again later, because the goals can be read from it. */
export function objectivesText(title: string, results: Result[], o: { about: string; tasks: boolean }): string {
  const line = (r: Result) => {
    const links = [...new Set(r.sources.map(s => s.link))]
    const box = o.tasks && (r.state === 'missing' || r.state === 'partly') ? '[ ] ' : ''
    return `- ${box}**${r.goal.replaceAll('*', '')}**${links.length ? ` (${links.join(', ')})` : ''}${r.missing ? ` – ${r.missing.replace(/\s+/g, ' ')}` : ''}`
  }
  const parts = ORDER.flatMap(state => {
    const list = results.filter(r => r.state === state)
    return list.length ? [`## ${TITLES[state]}\n\n${list.map(line).join('\n')}\n`] : []
  })
  return [`# ${title}\n`, `*${o.about}*\n`, ...parts].join('\n')
}
