import { useEffect } from 'react'
import { t } from '../i18n.ts'
import { outbox } from './outbox.ts'
import type { Task } from '../tasks/tasks.ts'
import type { Notice } from '../workspace/desk.ts'
import { EventDialog } from './EventDialog.tsx'
import { addDays, dayKey, type EventForm } from './events.ts'
import { FreeDialog } from './FreeDialog.tsx'
import type { Span } from './free.ts'
import { PlanTask } from './PlanTask.tsx'
import { useCalendar } from './useCalendar.ts'

/** What the user wants to do with the calendar, from any page. */
export type Planning = { kind: 'event'; fill?: Partial<EventForm> } | { kind: 'task'; task: Task | null; slot?: Span } | { kind: 'free' }
interface Props { what: Planning; dbName: string; tasks: Task[]; onChange: (what: Planning) => void; onNotice: (n: Notice) => void; onClose: () => void }

export function CalendarDialogs({ what, dbName, tasks, onChange, onNotice, onClose }: Props) {
  if (what.kind === 'free') return <FreeDialog dbName={dbName} onClose={onClose} />
  if (what.kind === 'task') return <PlanTask dbName={dbName} task={what.task} tasks={tasks} slot={what.slot} onOther={fill => onChange({ kind: 'event', fill })} onNotice={onNotice} onClose={onClose} />
  return <NewEvent dbName={dbName} fill={what.fill} onNotice={onNotice} onClose={onClose} />
}

function NewEvent({ dbName, fill, onNotice, onClose }: { dbName: string; fill?: Partial<EventForm>; onNotice: Props['onNotice']; onClose: () => void }) {
  const today = dayKey(new Date())
  const { data: loaded, offline, error } = useCalendar(dbName, today, addDays(today, 1), 'samidian-today:')
  const data = loaded ?? offline
  const none = !!data && !data.calendars?.some(c => c.writable)
  const problem = data ? (none ? t`There is no calendar here that you can write to.` : '') : error
  useEffect(() => { if (problem) { onNotice({ text: problem }); onClose() } }, [problem])
  if (!data || none) return null
  return <EventDialog calendars={data.calendars!} occurrence={null} day={fill?.start?.slice(0, 10) ?? today} fill={fill} onClose={onClose} onSaved={async m => onNotice({ text: m || outbox.later.trim() || t`The event is in the calendar.`, action: { label: t`Calendar`, run: () => { location.hash = '#calendar' } } })} />
}
