/** Time in the calendar for a task from a note. The event knows its task by the text, so that both stay together without anything extra in the note. */
import { t } from '../i18n.ts'
import { nameOf } from '../links.ts'
import type { Task } from '../tasks/tasks.ts'
import { plain } from '../tasks/plain.ts'
import { createEvent, timeKey, type Occurrence } from './events.ts'
import { eventsChanged, outbox } from './outbox.ts'

const MARK = 'topaz-task-'
/** A short sum of the text. It only has to tell the tasks of one person apart. */
function sum(text: string): string {
  let a = 0x811c9dc5, b = 0x9e3779b9
  for (const c of text) { const n = c.codePointAt(0)!; a = Math.imul(a ^ n, 0x01000193); b = Math.imul(b ^ n, 0x5bd1e995) }
  return [a, b].map(n => (n >>> 0).toString(16).padStart(8, '0')).join('')
}
export const randomId = (bytes = 12) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), b => b.toString(16).padStart(2, '0')).join('')
const keyIn = (uid: string) => (uid.startsWith(MARK) ? uid.slice(MARK.length).split('-')[0]! : null)
export const isTaskTime = (o: Pick<Occurrence, 'uid'>) => keyIn(o.uid) !== null
/** The open task that this time is for. */
export const taskOf = (o: Pick<Occurrence, 'uid'>, tasks: Iterable<Task>): Task | null => { const key = keyIn(o.uid); if (key) for (const x of tasks) if (sum(x.text) === key) return x; return null }
/** The tasks that have a time in one of these events. */
export function planned(tasks: Iterable<Task>, events: Iterable<Occurrence>): Map<Task, Occurrence> {
  const times = new Map<string, Occurrence>()
  for (const o of events) { const key = keyIn(o.uid); if (key && !o.cancelled) times.set(key, o) }
  const out = new Map<Task, Occurrence>()
  if (times.size) for (const x of tasks) { const o = times.get(sum(x.text)); if (o) out.set(x, o) }
  return out
}

/** Puts a task into the calendar. Answers with the way back. */
export async function planTask(task: Task, start: Date, end: Date, calendar: string): Promise<() => Promise<void>> {
  const uid = `${MARK}${sum(task.text)}-${randomId()}`
  const id = uid + '.ics'
  await outbox.add(calendar, id, createEvent({ title: plain(task.text), location: '', description: t`Task from the note “${nameOf(task.path)}”`, allDay: false, start: timeKey(start), end: timeKey(end), repeat: 'none', until: '' }, uid))
  eventsChanged()
  return async () => {
    // The server may have changed the event when it stored it, so its current version is needed.
    const now = await outbox.find(calendar, id)
    if (now) await outbox.remove(now)
    eventsChanged()
  }
}
