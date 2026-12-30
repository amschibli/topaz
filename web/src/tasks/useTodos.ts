import { useCallback, useEffect, useRef } from 'react'
import { api, ApiError } from '../api.ts'
import { t } from '../i18n.ts'
import type { Vault } from '../vault.ts'
import type { Notice } from '../workspace/desk.ts'
import { replaceLine, tasksOf, type Groups, type Task } from './tasks.ts'

/** Sent to the window when the task list was turned on or off. */
export const TODOS_CHANGED = 'topaz-todos'
const OFTEN = 5 * 60_000
/** For the settings: when both sides were compared the last time, and what went wrong. */
export const todoStatus: { at: number | null; problem: string } = { at: null, problem: '' }

/** Keeps the tasks in the notes and in Nextcloud the same. Only right after a sync, so that no note is missing. */
export function useTodos({ vault, tasks, day, doneDate, changeNote, addTasks, setNotice }: {
  vault: Vault; tasks: Groups; day: string; doneDate: 'auto' | 'always' | 'never'; changeNote: (path: string, change: (text: string) => string) => void
  addTasks: (lines: string[]) => Promise<string>; setNotice: (n: Notice) => void
}) {
  const now = useRef({ tasks, day, doneDate, changeNote, addTasks, setNotice })
  useEffect(() => { now.current = { tasks, day, doneDate, changeNote, addTasks, setNotice } })
  const state = useRef({ busy: false, off: false, last: 0, seen: '', asked: 0 })
  const run = useCallback(async (o: { sure?: boolean; force?: boolean } = {}) => {
    const s = state.current
    if (s.busy || (s.off && !o.force)) return
    const every = () => [...vault.notes.values()].flatMap(tasksOf)
    const print = every().map(x => x.path + x.raw).join('\n')
    if (!o.force && !o.sure && s.seen === print && Date.now() - s.last < OFTEN) return
    s.busy = true
    try {
      const { planTodos, sameIn } = await import('./todos.ts')
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
      // If another device was faster, this one looks again.
      for (let tries = 0; tries < 3; tries++) {
        const there = await api.todos(tz)
        s.off = !there.on
        if (!there.on) return
        const { tasks, day, doneDate, changeNote, addTasks, setNotice } = now.current
        const all = every()
        const plan = planTodos(there, { all, wanted: sameIn(all, [...tasks.overdue, ...tasks.today, ...tasks.later]), day, now: Date.now(), newUid: () => crypto.randomUUID(), doneDate, sure: o.sure })
        if (plan.writes.length || plan.add.length || JSON.stringify(plan.links) !== JSON.stringify(there.links)) {
          try {
            const { problem } = await api.saveTodos({ version: there.version, links: plan.links, writes: plan.writes, tz })
            if (problem) throw new Error(problem)
          } catch (e) { if (e instanceof ApiError && e.status === 409) continue; throw e }
        }
        // Apply from bottom to top so multi-line replacements (repeating tasks) do not shift lower line numbers.
        for (const e of [...plan.edits].sort((a, b) => b.line - a.line)) if (vault.notes.has(e.path)) changeNote(e.path, text => replaceLine(text, e.line, e.raw, e.next.replaceAll('\n', text.includes('\r\n') ? '\r\n' : '\n')) ?? text)
        if (plan.add.length) await addTasks(plan.add)
        if (plan.ask && plan.ask !== s.asked) setNotice({ text: t`${plan.ask} tasks are no longer in your notes. Remove them from Nextcloud too?`, action: { label: t`Remove`, run: () => void run({ sure: true }) } })
        s.asked = plan.ask
        break
      }
      s.last = Date.now()
      s.seen = print
      Object.assign(todoStatus, { at: s.last, problem: '' })
    } catch (e) {
      // Without a connection the next sync tries again.
      if (e instanceof ApiError) Object.assign(todoStatus, { problem: e.message })
      s.last = Date.now()
      s.seen = print
    } finally { s.busy = false }
  }, [vault])
  useEffect(() => {
    let before = vault.state.kind
    const look = () => { const kind = vault.state.kind; if (kind === 'synced' && before !== 'synced') void run(); before = kind }
    const changed = () => { void vault.sync().then(() => { if (vault.state.kind === 'synced') return run({ force: true }) }) }
    if (before === 'synced') void run()
    window.addEventListener(TODOS_CHANGED, changed)
    const stop = vault.subscribe(look)
    return () => { stop(); window.removeEventListener(TODOS_CHANGED, changed) }
  }, [vault, run])
}
