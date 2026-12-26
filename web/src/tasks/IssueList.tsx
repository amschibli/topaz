import { CircleDot, GitPullRequest, ListPlus, RefreshCw } from 'lucide-react'
import { useMemo, useState } from 'react'
import { t, translateMessage } from '../i18n.ts'
import { byUrgency, taskFor, type Issue, type Issues } from './issues.ts'
import type { Task } from './tasks.ts'

/** What is assigned to the user elsewhere, below the tasks. */
export function IssueList({ issues, tasks, day, dateText, shown, onToggle, onReload, onAdd, onOpen }: {
  issues: Issues; tasks: readonly Task[]; day: string; dateText: (day: string) => string; shown: ReadonlySet<string>; onToggle: (id: string, open: boolean) => void
  onReload: () => Promise<void>; /** Makes a task of it. */ onAdd: (i: Issue) => void; onOpen: (path: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const accounts = useMemo(() => { const m = new Map<string, Issue[]>(); for (const i of byUrgency(issues.issues)) m.set(i.account, [...m.get(i.account) ?? [], i]); return [...m] }, [issues])
  if (!issues.accounts) return null
  return (
    <section className="issues">
      <h2><CircleDot />{t`Assigned to you`}<button className="icon" aria-label={t`Look for new issues`} title={t`Look for new issues`} disabled={busy} onClick={() => { setBusy(true); void onReload().finally(() => setBusy(false)) }}><RefreshCw className={busy ? 'spin' : ''} /></button></h2>
      {issues.failed.map(f => <p key={f} className="error" role="alert">{translateMessage(f)}</p>)}
      {!accounts.length && !issues.failed.length && <p className="muted">{t`Nothing is open.`}</p>}
      {accounts.map(([name, list]) => (
        <details key={name} open={shown.has('issues ' + name)} onToggle={e => onToggle('issues ' + name, e.currentTarget.open)} className="task-group">
          <summary><h2>{name}</h2> <span className="muted">{list.length}</span>{list.some(i => i.due && i.due < day) && <span className="error">{t`${list.filter(i => i.due && i.due < day).length} overdue`}</span>}</summary>
          <ul className="tasks">
            {list.map(i => {
              const task = taskFor(i, tasks)
              return (
                <li key={i.id} className="task issue">
                  {i.pull ? <GitPullRequest aria-label={t`Pull request`} /> : <CircleDot aria-label={t`Issue`} />}
                  <a href={i.url} target="_blank" rel="noopener noreferrer">
                    <span>{i.title}</span>
                    <small className="muted">{[i.due && dateText(i.due), `${i.repo}#${i.number}`, ...i.labels].filter(Boolean).join(' · ')}</small>
                  </a>
                  {task === null ? <button className="icon" aria-label={t`Add “${i.title}” to your tasks`} title={t`Add to your tasks`} onClick={() => onAdd(i)}><ListPlus /></button> : <button className="link" onClick={() => onOpen(task)}>{t`In your tasks`}</button>}
                </li>
              )
            })}
          </ul>
        </details>
      ))}
    </section>
  )
}
