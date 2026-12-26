/** What two versions of an event say differently, in words. */
import { locale, t } from '../i18n.ts'
import { clock } from '../time.ts'
import { dayKey, partsOf, type EventPart } from './events.ts'

export interface Difference { what: string; mine: string; other: string }
const DAY = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
export function whenOf(p: Pick<EventPart, 'start' | 'end' | 'allDay'>): string {
  const last = p.allDay ? new Date(p.end.getTime() - 1) : p.end
  const one = dayKey(p.start) >= dayKey(last)
  if (p.allDay) return one ? DAY.format(p.start) : `${DAY.format(p.start)} – ${DAY.format(last)}`
  return one ? `${DAY.format(p.start)}, ${clock(p.start)} – ${clock(p.end)}` : `${DAY.format(p.start)}, ${clock(p.start)} – ${DAY.format(p.end)}, ${clock(p.end)}`
}

/** Empty if only something else is different, such as a reminder or the guests. */
export function differences(mine: string, other: string): Difference[] {
  const key = (p: EventPart) => String(p.original?.getTime() ?? '')
  const [a, b] = [mine, other].map(ics => new Map(partsOf(ics).map(p => [key(p), p]))) as [Map<string, EventPart>, Map<string, EventPart>]
  const out: Difference[] = []
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    const [x, y] = [a.get(k), b.get(k)]
    const day = (x ?? y)!.original
    const label = (name: string) => (day ? `${DAY.format(day)}: ${name}` : name)
    if (!x || !y) {
      // This repetition is like all others on one side.
      out.push({ what: label(t`When`), mine: x ? `${x.title}, ${whenOf(x)}` : t`like the others`, other: y ? `${y.title}, ${whenOf(y)}` : t`like the others` })
      continue
    }
    const row = (name: string, of: (p: EventPart) => string) => { if (of(x) !== of(y)) out.push({ what: label(name), mine: of(x) || '–', other: of(y) || '–' }) }
    row(t`Title`, p => p.title)
    row(t`When`, whenOf)
    row(t`Repeats`, p => p.repeats)
    row(t`Place`, p => p.location)
    row(t`Notes`, p => (p.description.length > 300 ? p.description.slice(0, 299) + '…' : p.description))
  }
  return out
}
