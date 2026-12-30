import { useState } from 'react'
import { api, type TaskLists } from '../api.ts'
import { locale, t } from '../i18n.ts'
import { todoStatus, TODOS_CHANGED } from '../tasks/useTodos.ts'
import { useAction, useLoad } from './useAction.ts'

/** Tasks that also stand in a task list of Nextcloud. */
export function NextcloudTasks() {
  const [state, setState] = useState<TaskLists | null>(null)
  const [list, setList] = useState('')
  const action = useAction()
  const { busy, message, run } = action
  const load = async () => setState(await api.taskLists())
  useLoad(load, action)
  if (state && !state.lists) return null
  const changed = async () => { await load(); window.dispatchEvent(new Event(TODOS_CHANGED)) }
  const on = () => run(async () => {
    // The list of Topaz may be full of tasks from the other vault.
    const from = list || (state?.elsewhere && state.lists!.some(l => l.id === 'topaz') ? 'topaz' : '')
    if (from) {
      const { open } = await api.countTodos(from)
      if (open && !confirm(open === 1 ? t`This list has one open task. It will be added to your notes, where quick notes go. Continue?` : t`This list has ${open} open tasks. They will be added to your notes, where quick notes go. Continue?`)) return
    }
    await api.useTaskList(list || null)
    await changed()
  })
  const off = () => { if (confirm(t`Stop comparing the tasks? They stay in your notes and in Nextcloud.`)) void run(async () => { await api.leaveTaskList(); await changed() }) }
  return (
    <section>
      <h3>{t`Tasks in Nextcloud`}</h3>
      <p className="muted">{t`Your tasks with a day also appear in a task list of Nextcloud, and so in the task app of your phone. Changes go both ways: ticking, the text, the day and the priority. New tasks from there are added to your notes, where quick notes go.`}</p>
      {state?.on ? (
        <>
          <p>{t`Connected to the list “${state.on.name}”.`} {todoStatus.at && <span className="muted">{t`Last compared at ${new Date(todoStatus.at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}.`}</span>}</p>
          {todoStatus.problem && <p className="error">{todoStatus.problem}</p>}
          <div className="setting-actions"><button type="button" disabled={busy} onClick={off}>{t`Turn off`}</button></div>
        </>
      ) : state && (<>
        {state.elsewhere && <p>{t`This is turned on for another vault, and rests until you connect that one again. If you turn it on here, it ends there.`}</p>}
        <div className="setting-actions">
          <select value={list} aria-label={t`Task list`} disabled={busy} onChange={e => setList(e.target.value)}>
            <option value="">{state.lists!.some(l => l.id === 'topaz') ? t`The list of Topaz` : t`A new list “Topaz”`}</option>
            {state.lists!.filter(l => l.id !== 'topaz').map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
          <button type="button" className="primary" disabled={busy} onClick={() => void on()}>{busy ? t`Connecting…` : t`Turn on`}</button>
        </div>
      </>)}
      {message && <p className={message.error ? 'error' : 'muted'} role="status">{message.text}</p>}
    </section>
  )
}
