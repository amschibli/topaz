/** Issues and pull requests from GitHub, GitLab and Forgejo that are assigned to the user. */
import { useCallback, useEffect, useState } from 'react'
import { api } from '../api.ts'
import { asWords } from './plain.ts'

export type Service = 'github' | 'gitlab' | 'forgejo'
export interface IssueAccount { id: number; service: Service; name: string; url: string }
export interface Issue { id: string; title: string; repo: string; number: number; url: string; due: string | null; updated: string; labels: string[]; pull: boolean; account: string }
export interface Issues { accounts: number; issues: Issue[]; failed: string[] }
const NONE: Issues = { accounts: 0, issues: [], failed: [] }

/** Sent to the window when an account was added or removed. */
export const ISSUES_CHANGED = 'topaz-issues'
let last = NONE

/** Loaded when they are shown, and again when the window is looked at. The server asks the others at most every five minutes. */
export function useIssues(shown: boolean): { issues: Issues; reload: () => Promise<void> } {
  const [issues, setIssues] = useState(last)
  const load = useCallback(async (fresh = false) => { try { setIssues(last = await api.issues(fresh)) } catch { /* offline: those from before stay */ } }, [])
  useEffect(() => {
    if (!shown) return
    void load()
    const again = () => { if (document.visibilityState === 'visible') void load() }
    const timer = setInterval(again, 5 * 60_000)
    document.addEventListener('visibilitychange', again)
    window.addEventListener(ISSUES_CHANGED, again)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', again); window.removeEventListener(ISSUES_CHANGED, again) }
  }, [shown, load])
  return { issues, reload: useCallback(() => load(true), [load]) }
}
export const forgetIssues = () => { last = NONE }

/** Late ones first, then those with a day, then the ones that changed last. */
export const byUrgency = (list: readonly Issue[]) => [...list].sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999') || b.updated.localeCompare(a.updated))

const flat = (s: string) => s.replace(/\s+/g, ' ').trim()
/** A task that leads to the issue. */
export function taskOf(i: Issue): string {
  return `- [ ] ${asWords(i.title)} [${flat(i.repo).replace(/[[\]]/g, '')}#${i.number}](${i.url.replace(/[()\s]/g, encodeURIComponent)})${i.due ? ` 📅 ${i.due}` : ''}`
}
/** Which issues have a task already, by their address. */
export function taskFor(i: Issue, tasks: Iterable<{ raw: string; path: string }>): string | null {
  const url = i.url.replace(/[()\s]/g, encodeURIComponent)
  for (const x of tasks) { const at = x.raw.indexOf(url); if (at >= 0 && !/[\w/-]/.test(x.raw[at + url.length] ?? '')) return x.path }
  return null
}
