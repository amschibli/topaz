/** iCalendar files must describe the time zones they use. Browsers know all zones, so the description is derived from them. */

const DAY = 86_400_000
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
interface Change { at: number; before: number; after: number }

function offsetIn(tzid: string): (ms: number) => number {
  const format = new Intl.DateTimeFormat('en-US', { timeZone: tzid, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
  return ms => {
    const p = Object.fromEntries(format.formatToParts(ms).map(x => [x.type, Number(x.value)]))
    return Date.UTC(p.year!, p.month! - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000
  }
}
function changes(offset: (ms: number) => number, from: number, to: number): Change[] {
  const out: Change[] = []
  let before = offset(from)
  for (let t = from + DAY; t <= to; t += DAY) {
    const after = offset(t)
    if (after === before) continue
    let [a, b] = [t - DAY, t]
    while (b - a > 60_000) { const mid = Math.floor((a + b) / 120_000) * 60_000; if (offset(mid) === before) a = mid; else b = mid }
    out.push({ at: b, before, after })
    before = after
  }
  return out
}

const formats = new Map<string, ((ms: number) => number) | null>()
/** Time on the clock in a zone, as if it were UTC. Null if the browser does not know the zone. */
export function clockIn(tzid: string, ms: number): Date | null {
  if (!formats.has(tzid)) { try { formats.set(tzid, offsetIn(tzid)) } catch { formats.set(tzid, null) } }
  const offset = formats.get(tzid)
  return offset ? new Date(ms + offset(ms)) : null
}

const offsetText = (ms: number) => {
  const m = Math.abs(ms) / 60_000
  return (ms < 0 ? '-' : '+') + String(Math.floor(m / 60)).padStart(2, '0') + String(Math.floor(m % 60)).padStart(2, '0')
}
const part = (c: Change, rule = '') => {
  const kind = c.after > c.before ? 'DAYLIGHT' : 'STANDARD'
  // The start is given in the local time before the change.
  const start = new Date(c.at + c.before).toISOString().replace(/[-:]|\.\d+Z/g, '')
  return [`BEGIN:${kind}`, `TZOFFSETFROM:${offsetText(c.before)}`, `TZOFFSETTO:${offsetText(c.after)}`, `DTSTART:${start}`, ...(rule ? [`RRULE:${rule}`] : []), `END:${kind}`]
}
/** "Last Sunday in March" and the like, if that fits every one of the changes. */
function ruleFor(list: Change[]): string | null {
  const local = list.map(c => new Date(c.at + c.before))
  const same = <T>(f: (d: Date, i: number) => T) => local.every((d, i) => f(d, i) === f(local[0]!, 0))
  if (!same(d => `${d.getUTCMonth()} ${d.getUTCDay()} ${d.getUTCHours()}:${d.getUTCMinutes()}`) || !same((_, i) => `${list[i]!.before} ${list[i]!.after}`)) return null
  const last = local.every(d => new Date(d.getTime() + 7 * DAY).getUTCMonth() !== d.getUTCMonth())
  if (!last && !same(d => Math.ceil(d.getUTCDate() / 7))) return null
  return `FREQ=YEARLY;BYMONTH=${local[0]!.getUTCMonth() + 1};BYDAY=${last ? -1 : Math.ceil(local[0]!.getUTCDate() / 7)}${WEEKDAYS[local[0]!.getUTCDay()]}`
}

const cache = new Map<string, string | null>()
/** VTIMEZONE text for a zone like "Europe/Berlin", correct from `year` on. Null if the browser does not know the zone. */
export function describeZone(tzid: string, year: number): string | null {
  const key = `${tzid} ${year}`
  if (!cache.has(key)) cache.set(key, build(tzid, year))
  return cache.get(key)!
}
function build(tzid: string, year: number): string | null {
  let offset
  try { offset = offsetIn(tzid) } catch { return null }
  const first = Date.UTC(year - 1, 0, 1)
  const list = changes(offset, first, Date.UTC(year + 6, 0, 1))
  let lines: string[] | null = null
  if (list.length === 14) {
    const halves = [0, 1].map(i => list.filter((_, n) => n % 2 === i))
    const rules = halves.map(ruleFor)
    if (rules[0] && rules[1]) lines = halves.flatMap((h, i) => part(h[0]!, rules[i]!))
  }
  // No fixed rule, as in Morocco, or no changes at all: list what is known.
  if (!lines) {
    const known = list.length ? changes(offset, first, Date.UTC(year + 20, 0, 1)) : []
    lines = [...part({ at: 0, before: offset(first), after: offset(first) }), ...known.flatMap(c => part(c))]
  }
  return ['BEGIN:VTIMEZONE', `TZID:${tzid}`, ...lines, 'END:VTIMEZONE'].join('\r\n')
}
