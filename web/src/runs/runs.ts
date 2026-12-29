import { fenceIn } from '../../../shared/fence.ts'
import { formatDate } from '../../../shared/dates.ts'
import { t } from '../i18n.ts'
import { nameOf } from '../links.ts'
import { frontmatterLines, metaOf } from '../meta.ts'
import { readProperties, setProperty, splitFrontmatter } from '../properties.ts'
import { replaceLine } from '../tasks/tasks.ts'
import { fillTemplate } from '../templates.ts'
import type { VaultSettings } from '../vaultSettings.ts'

/**
 * A runbook is a note with steps and the tag #runbook. Each run of it is a note of its own, where the steps are ticked off
 * and a table at the end tells when each was done and how it went. All of it is plain Markdown.
 */
interface NoteText { path: string; text: string }
export type StepState = 'open' | 'done' | 'skipped' | 'failed'
export interface Step { line: number; raw: string; text: string; state: StepState }
const SIGNS: Record<StepState, string> = { open: ' ', done: 'x', skipped: '-', failed: '!' }
const STEP = /^((?:\s|>)*(?:[-*+]|\d+[.)])\s+)\[(.)\]\s+(.*\S)/
const TIME = 'YYYY-MM-DD HH:mm'
function readTime(s: string): Date | null {
  const m = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)$/.exec(s.trim())
  return m && new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]))
}
const LOG = new Set(['Log', 'Protokoll', t`Log`])

/** Goes through the lines that are not in code or properties. */
function eachLine(lines: string[], fn: (line: string, i: number) => void) {
  let fence = ''
  for (let i = frontmatterLines(lines); i < lines.length; i++) {
    const f = fenceIn(lines[i]!, fence, true)
    if (f) { fence = fence ? '' : f; continue }
    if (!fence) fn(lines[i]!, i)
  }
}
const split = (text: string) => text.replace(/^\uFEFF/, '').split(/\r?\n/)
const eolOf = (text: string) => (text.includes('\r\n') ? '\r\n' : '\n')

export function stepsOf(text: string): Step[] {
  const out: Step[] = []
  eachLine(split(text), (raw, line) => {
    const m = STEP.exec(raw)
    if (m) out.push({ line, raw, text: m[3]!, state: /x/i.test(m[2]!) ? 'done' : m[2] === '-' ? 'skipped' : m[2] === '!' ? 'failed' : 'open' })
  })
  return out
}

export interface Run { of: string; started: Date | null; running: boolean }
const runs = new WeakMap<NoteText, Run | null>()
/** What the properties say about a run, or null for any other note. */
export function runOf(note: NoteText): Run | null {
  if (!/^\uFEFF?---/.test(note.text)) return null
  let run = runs.get(note)
  if (run === undefined) {
    const { head } = splitFrontmatter(note.text)
    const p = /^run_of\s*:/m.test(head) ? Object.fromEntries((readProperties(head) ?? []).map(x => [x.key, String(x.value ?? '')])) : null
    run = p?.run_of ? { of: p.run_of.replace(/^\[\[|(\|.*)?\]\]$/g, ''), started: readTime(p.started ?? ''), running: p.status === 'running' } : null
    runs.set(note, run)
  }
  return run
}
export const isRunbook = (note: NoteText) => /runbook/i.test(note.text) && metaOf(note).tags.some(tag => /^runbook(\/|$)/i.test(tag)) && !runOf(note)

/** The text of a new run, or null if there is nothing to tick off. Without tasks, the numbered steps count. */
export function startRun(runbook: NoteText, link: string, path: string, formats: VaultSettings['templates'], now = new Date()): string | null {
  let text = fillTemplate(runbook.text, path, formats, now)
  const eol = eolOf(text)
  const lines = split(text)
  const tasks = stepsOf(text)
  if (tasks.length) for (const s of tasks) lines[s.line] = s.raw.replace(STEP, (all, start: string) => `${start}[ ]${all.slice(start.length + 3)}`).replace(/\s*✅\uFE0F?\s*\d{4}-\d\d-\d\d/u, '')
  else {
    let any = false
    eachLine([...lines], (line, i) => { const m = /^(\d+[.)]\s+)(\S.*)$/.exec(line); if (m) { any = true; lines[i] = `${m[1]}[ ] ${m[2]}` } })
    if (!any) return null
  }
  text = lines.join(eol)
  const tags = readProperties(text)?.find(p => /^tags?$/i.test(p.key))
  if (tags) {
    const left = (Array.isArray(tags.value) ? tags.value.map(String) : String(tags.value ?? '').split(/[,\s]+/)).filter(x => x && !/^#?runbook(\/|$)/i.test(x))
    text = setProperty(text, tags.key, left.length ? left : undefined)
  }
  // Two notes must not answer to the same name.
  for (const p of readProperties(text) ?? []) if (/^alias(es)?$/i.test(p.key)) text = setProperty(text, p.key, undefined)
  for (const [key, value] of [['run_of', `[[${link}]]`], ['started', formatDate(now, TIME)], ['status', 'running']] as const) text = setProperty(text, key, value)
  return text
}
export const runPath = (folder: string, runbook: string, now = new Date()) =>
  [folder.trim().replace(/^\/+|\/+$/g, ''), `${nameOf(runbook)} ${formatDate(now, 'YYYY-MM-DD HH.mm')}.md`].filter(Boolean).join('/')

// ---- The log ----

const cell = (s: string) => s.replace(/\\?\|/g, '\\|').replace(/\s+/g, ' ').trim()
/** Where the log is, as lines. `last` is its last row. */
function findLog(lines: string[]): { heading: number; last: number } | null {
  let heading = -1
  eachLine(lines, (line, i) => { const m = /^##\s+(.*\S)\s*$/.exec(line); if (m && LOG.has(m[1]!)) heading = i })
  if (heading < 0) return null
  let last = -1
  for (let i = heading + 1; i < lines.length && !/^#{1,2}\s/.test(lines[i]!); i++) if (lines[i]!.startsWith('|')) last = i
  return { heading, last }
}
function withLog(text: string, change: (lines: string[], log: { heading: number; last: number }) => void): string {
  const eol = eolOf(text)
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : ''
  const lines = split(text)
  if (!findLog(lines)) {
    while (lines.length && !lines.at(-1)!.trim()) lines.pop()
    lines.push('', `## ${t`Log`}`, '', `| ${t`Time`} | ${t`Step`} | ${t`Result`} |`, '| --- | --- | --- |', '')
  }
  const log = findLog(lines)!
  if (log.last < 0) { lines.splice(log.heading + 1, 0, '', `| ${t`Time`} | ${t`Step`} | ${t`Result`} |`, '| --- | --- | --- |'); log.last = log.heading + 3 }
  change(lines, log)
  return bom + lines.join(eol)
}
const RESULT = (): Record<StepState, string> => ({ open: '', done: t`done`, skipped: t`skipped`, failed: t`problem` })

/** Ticks a step, or says why it was not done, and writes that into the log. Null if the step is gone. */
export function markStep(text: string, step: Step, state: StepState, remark = '', now = new Date()): string | null {
  const next = replaceLine(text, step.line, step.raw, step.raw.replace(STEP, (all, start: string) => `${start}[${SIGNS[state]}]${all.slice(start.length + 3)}`))
  if (next === null) return null
  const started = runOf({ path: '', text })?.started
  const time = formatDate(now, started && formatDate(started, 'YYYY-MM-DD') === formatDate(now, 'YYYY-MM-DD') ? 'HH:mm' : TIME)
  return withLog(next, (lines, log) => {
    if (state !== 'open') return lines.splice(log.last + 1, 0, `| ${time} | ${cell(step.text)} | ${[RESULT()[state], cell(remark)].filter(Boolean).join(': ')} |`)
    // Taken back, so it did not happen.
    for (let i = log.last; i > log.heading; i--) if (lines[i]!.includes(`| ${cell(step.text)} |`)) return lines.splice(i, 1)
  })
}

export function durationText(from: Date, to: Date): string {
  const minutes = Math.max(0, Math.round((to.getTime() - from.getTime()) / 60_000))
  const [h, m] = [Math.floor(minutes / 60), minutes % 60]
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`
}
export function finishRun(text: string, now = new Date()): string {
  const steps = stepsOf(text)
  const count = (s: StepState) => steps.filter(x => x.state === s).length
  const started = runOf({ path: '', text })?.started
  const parts = [t`${count('done')} of ${steps.length} steps done`, count('skipped') && t`${count('skipped')} skipped`, count('failed') && t`${count('failed')} with a problem`, count('open') && t`${count('open')} not done`].filter(Boolean)
  const line = `**${parts.join(', ')}.**${started ? ' ' + t`Took ${durationText(started, now)}.` : ''}`
  let next = withLog(text, (lines, log) => { lines.splice(log.heading + 1, 0, '', line) })
  next = setProperty(next, 'status', count('failed') || count('open') ? 'incomplete' : 'done')
  return setProperty(next, 'finished', formatDate(now, TIME))
}
