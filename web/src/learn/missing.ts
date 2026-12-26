/** Lessons that are over and have no notes yet, to catch up on them. */
import type { Occurrence } from '../calendar/events.ts'
import { isMeeting, isWritten, subjectOf } from '../calendar/lessons.ts'
import { isTaskTime } from '../calendar/taskTime.ts'
import { nameOf } from '../links.ts'
import { readProperties } from '../properties.ts'
import type { Settings } from '../settings/schema.ts'

export const BACK = 14
export interface Missing { /** As in the settings, when it is ticked off. */ key: string; subject: string; event: Occurrence; /** There is a note, but nothing in it. */ empty: boolean }
interface Options {
  kinds: Settings['noteKinds']
  now: number
  /** Subjects that never need notes, separated by commas. */
  never: string
  /** Single lessons that need none. */
  done: string[]
  /** The path of the note for an event. */
  find: (o: Occurrence) => string | null
}
/** A picture of the blackboard is a note as well. */
const hasSomething = (text: string) => isWritten(text) || /!\[\[|!\[[^\]]*\]\(/.test(text)

/** Counts as lessons: all events of a calendar for lessons, and otherwise those whose subject has notes already. */
export function missingLessons(events: Occurrence[], notes: ReadonlyMap<string, { path: string; text: string }>, o: Options): Missing[] {
  const never = new Set(o.never.split(',').map(s => s.trim().toLowerCase()).filter(Boolean))
  const done = new Set(o.done.map(k => k.toLowerCase()))
  const subjects = new Set<string>()
  for (const n of notes.values()) {
    const name = /^\d{4}-\d\d-\d\d (.+)$/.exec(nameOf(n.path))?.[1]?.toLowerCase()
    if (name && !subjects.has(name) && readProperties(n.text)?.some(p => p.key.toLowerCase() === 'subject') && !isMeeting(n.text)) subjects.add(name)
  }
  const out = new Map<string, Missing>()
  for (const event of events) {
    if (event.allDay || event.cancelled || event.end.getTime() > o.now || isTaskTime(event) || event.uid.startsWith('topaz-study-')) continue
    const subject = subjectOf(event)
    const kind = o.kinds[event.file.calendar]
    if (kind ? kind !== 'lesson' : event.guests || !subjects.has(subject.toLowerCase())) continue
    const key = `${event.firstDay} ${subject}`
    if (never.has(subject.toLowerCase()) || done.has(key.toLowerCase()) || out.has(key.toLowerCase())) continue
    const path = o.find(event)
    if (path && hasSomething(notes.get(path)?.text ?? '')) continue
    out.set(key.toLowerCase(), { key, subject, event, empty: !!path })
  }
  return [...out.values()].sort((a, b) => b.event.start.getTime() - a.event.start.getTime())
}
