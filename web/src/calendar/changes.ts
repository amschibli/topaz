/** Moves an event without a form. Answers with the way back. */
import { expand, formOf, timeKey, updateEvent, type Occurrence } from './events.ts'
import { eventsChanged, outbox } from './outbox.ts'

/** Whether it can be moved at once. Otherwise there is something to ask or to say first: which repetitions, or that guests get an email. */
export const isSimple = (o: Occurrence) => !o.repeats && !o.guests
export async function moveEvent(o: Occurrence, start: Date, end: Date): Promise<() => Promise<void>> {
  const put = async (event: Occurrence, from: Date, to: Date) => {
    const before = formOf(event)
    await outbox.change(event.file, updateEvent(event, before, { ...before, start: timeKey(from), end: timeKey(to) }, 'all'))
    eventsChanged()
  }
  await put(o, start, end)
  return async () => {
    // Its version has changed since.
    const file = await outbox.find(o.file.calendar, o.file.id)
    const [now] = file ? expand(file, new Date(start.getTime() - 60_000), new Date(end.getTime() + 60_000)) : []
    if (now) await put(now, o.start, o.end)
  }
}
