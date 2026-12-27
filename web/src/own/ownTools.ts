/** Scripts of the user behind a web address: what they ask for, and where their answers go. Must match server/src/ownTools.ts. */
import { useEffect, useState } from 'react'
import { api } from '../api.ts'
import { LOGGED_IN } from '../settings/useAction.ts'

export type Gets = 'nothing' | 'selection' | 'note'
export interface OwnTool { id: number; name: string; url: string; gets: Gets; form: string; confirm: boolean; /** Whether one is saved. */ secret: boolean }
export interface ToolAnswer { ok: boolean; title: string; text: string; markdown: boolean }

/** Sent to the window when a tool was added, changed or removed. */
export const OWN_CHANGED = 'topaz-own-tools'
/** Sent to the window to start one. The editor uses it, which knows nothing of the rest. */
export const OWN_START = 'topaz-start-tool'
let last: OwnTool[] = []
/** The ones that do something with selected text. */
export const forText = () => last.filter(x => x.gets !== 'nothing')
export const forgetOwnTools = () => { last = [] }

export function useOwnTools(): OwnTool[] {
  const [tools, setTools] = useState(last)
  useEffect(() => {
    let gone = false
    // Offline, none of them would work anyway.
    const load = () => { api.ownTools().then(list => { if (!gone) setTools(last = list) }, () => {}) }
    load()
    for (const e of [OWN_CHANGED, LOGGED_IN]) window.addEventListener(e, load)
    return () => { gone = true; for (const e of [OWN_CHANGED, LOGGED_IN]) window.removeEventListener(e, load) }
  }, [])
  return tools
}

export interface Question { name: string; kind: 'line' | 'text' | 'choice'; options: string[]; preset: string }
/**
 * What a tool wants to know, one line each: "Host", "Host = web1", "Environment: test | live" for a choice, and "Details..." for
 * several lines.
 */
export function questionsOf(form: string): Question[] {
  const seen = new Set<string>()
  return form.split('\n').map(l => l.trim()).filter(Boolean).map((line): Question => {
    const choice = /^([^:|]+):\s*(.*\|.*)$/.exec(line)
    if (choice) {
      const options = [...new Set(choice[2]!.split('|').map(o => o.trim()).filter(Boolean))]
      return { name: choice[1]!.trim(), kind: 'choice', options, preset: options[0] ?? '' }
    }
    const long = /^(.+?)\s*(?:\.{3}|…)$/.exec(line)
    if (long) return { name: long[1]!, kind: 'text', options: [], preset: '' }
    const [, name = line, preset = ''] = /^([^=]+?)\s*=\s*(.*)$/.exec(line) ?? []
    return { name, kind: 'line', options: [], preset }
  }).filter(q => !seen.has(q.name.toLowerCase()) && seen.add(q.name.toLowerCase()))
}
/** What was typed the last time, or stands in the properties of the note under the same name. */
export function valuesFor(questions: Question[], ...known: Record<string, string>[]): Record<string, string> {
  return Object.fromEntries(questions.map(q => {
    const found = known.map(k => k[q.name.toLowerCase()]).find(v => v !== undefined)
    return [q.name, found !== undefined && (q.kind !== 'choice' || q.options.includes(found)) ? found : q.preset]
  }))
}

/** What of an answer makes sense as a task: the tasks in it, or else what it is about. */
export function taskIn({ title, text }: Pick<ToolAnswer, 'title' | 'text'>): string {
  const tasks = text.split('\n').filter(l => /^\s*[-*+] \[ \] \S/.test(l))
  return tasks.length ? tasks.join('\n') : title || text.split('\n').find(l => l.trim()) || ''
}

/** What was selected in a note when the tool was started, or only the place of the cursor. */
export interface Spot { from: number; to: number; text: string }
/** Without the ends of lines around it, which a triple click selects too. */
export function spotAt(text: string, from: number, to: number): Spot {
  const all = text.slice(from, to)
  if (!all.trim()) return { from, to: from, text: '' }
  const start = from + /^(?:[^\S\n]*\n)*/.exec(all)![0].length
  const end = from + all.trimEnd().length
  return { from: start, to: end, text: text.slice(start, end) }
}
/** The output of a command keeps its shape in a block of code. A single line needs none. */
export function asBlock({ text, markdown }: Pick<ToolAnswer, 'text' | 'markdown'>): string {
  if (markdown || !text.includes('\n')) return text
  const fence = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map(m => m[0].length + 1)))
  return `${fence}\n${text}\n${fence}`
}
/** The note with the answer in it, and the place behind that. Something else may have been written while the tool was running. */
export function placed(old: string, spot: Spot, how: 'replace' | 'below', text: string): { text: string; pos: number } {
  const eol = old.includes('\r\n') ? '\r\n' : '\n'
  const put = text.replace(/\r?\n/g, eol)
  const at = old.slice(spot.from, spot.to) === spot.text ? spot.from : spot.text ? old.indexOf(spot.text) : -1
  if (how === 'replace' && at >= 0 && spot.text) return { text: old.slice(0, at) + put + old.slice(at + spot.text.length), pos: at + put.length }
  const properties = /^---\r?\n[\s\S]*?\n---[^\S\n]*(?:\r?\n|$)/.exec(old)?.[0].length ?? 0
  const from = at < 0 ? old.length : Math.max(at + spot.text.length, properties)
  const end = old.indexOf('\n', from)
  const [head, tail] = end < 0 ? [old, ''] : [old.slice(0, end), old.slice(end)]
  const [before, after] = [head.trimEnd(), tail.replace(/^\s*\n/, '')]
  const start = before ? before + eol + eol + put : put
  return { text: start + (after.trim() ? eol + eol + after : eol), pos: start.length }
}
