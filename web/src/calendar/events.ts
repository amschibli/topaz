import { t } from '../i18n.ts'
import ICAL from 'ical.js'
import type { EventFile } from '../api.ts'
import { clockIn, describeZone } from './zone.ts'

/** One event as it shows on the calendar. A repeating event has many. */
export interface Occurrence {
  key: string
  file: EventFile
  title: string
  location: string
  description: string
  allDay: boolean
  start: Date
  /** The event ends just before this moment. */
  end: Date
  firstDay: string
  lastDay: string
  repeats: boolean
  /** Which repetition this is: its original start, in the zone of the event. */
  original: string | null
  guests: boolean
  /** Names of the guests, or their addresses. Rooms are left out. */
  people: string[]
  cancelled: boolean
  /** The event is marked as not taking any time. */
  free: boolean
  uid: string
}
/** What a change to a repeating event is for. */
export type Scope = 'one' | 'following' | 'all'
export type Repeat = 'none' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY' | 'custom'
/** As in the form: local times "2026-12-25T10:00", or days "2026-12-25", where the end day is included. */
export interface EventForm {
  title: string; location: string; description: string
  allDay: boolean; start: string; end: string
  repeat: Repeat; until: string
}
/** Something the user has to change in the form. */
export class EventProblem extends Error {}

const pad = (n: number) => String(n).padStart(2, '0')
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const dayDate = (key: string) => { const [y, m, d] = key.split('-').map(Number); return new Date(y!, m! - 1, d) }
export const addDays = (key: string, n: number) => { const d = dayDate(key); d.setDate(d.getDate() + n); return dayKey(d) }
export const timeKey = (d: Date) => `${dayKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`

const toDate = (t: ICAL.Time) => (t.isDate ? new Date(t.year, t.month - 1, t.day) : t.toJSDate())
const timeId = (t: ICAL.Time) => (t.isDate ? t.toString() : String(t.toUnixTime()))
const isException = (c: ICAL.Component) => c.hasProperty('recurrence-id')
const eventOf = (c: ICAL.Component) => new ICAL.Event(c, { exceptions: [], strictExceptions: false })
const DATES = ['dtstart', 'dtend', 'recurrence-id', 'exdate', 'rdate']

function addZone(root: ICAL.Component, tzid: string, year: number): boolean {
  const there = root.getAllSubcomponents('vtimezone').filter(z => z.getFirstPropertyValue('tzid') === tzid)
  // In a file with many events, the zone may be described only from a later year on. Before that, it would be off by an hour.
  const since = there.flatMap(z => z.getAllSubcomponents()).map(c => String((c.getFirstProperty('dtstart')?.toJSON() as unknown[] | undefined)?.[3] ?? '')).filter(Boolean).sort()[0]
  // Without any beginning, the description is of no use.
  if (since && Number(since.slice(0, 4)) < year) return true
  const text = describeZone(tzid, year)
  if (!text) return there.length > 0
  for (const z of there) root.removeSubcomponent(z)
  root.addSubcomponent(new ICAL.Component(ICAL.parse(text)))
  return true
}
function parse(ics: string): ICAL.Component {
  const root = new ICAL.Component(ICAL.parse(ics))
  // Without a description of its zone, a time would be taken for local time.
  const missing = new Map<string, number>()
  for (const c of root.getAllSubcomponents('vevent')) for (const name of DATES) for (const p of c.getAllProperties(name)) {
    const [, params, , value] = p.toJSON() as [string, { tzid?: string }, string, string]
    if (params.tzid) missing.set(params.tzid, Math.min(missing.get(params.tzid) ?? 9999, Number(String(value).slice(0, 4))))
  }
  for (const [tzid, year] of missing) addZone(root, tzid, year)
  return root
}

function peopleOf(c: ICAL.Component): string[] {
  if (!c.hasProperty('attendee')) return []
  const one = (p: ICAL.Property) => {
    const { cn, cutype } = (p.toJSON() as [string, { cn?: string; cutype?: string }])[1]
    if (/^(room|resource)$/i.test(cutype ?? '')) return ''
    return (cn?.trim() || String(p.getFirstValue() ?? '').replace(/^mailto:/i, '')).replace(/\s+/g, ' ').trim()
  }
  // The one who invites is often among the guests as well.
  return [...new Set([...c.getAllProperties('organizer'), ...c.getAllProperties('attendee')].map(one).filter(Boolean))]
}

/** When an event ends that begins at this time. A day longer over a change of daylight saving still ends at the same time on the clock. */
function endFrom(e: ICAL.Event, start: ICAL.Time): ICAL.Time {
  const { startDate, endDate } = e
  if (start.compare(startDate) === 0) return endDate.clone()
  const end = start.clone()
  if (startDate.zone === endDate.zone && startDate.isDate === endDate.isDate) {
    const seconds = (wall(endDate) - wall(startDate)) / 1000
    if (end.isDate) end.adjust(Math.round(seconds / 86_400), 0, 0, 0); else end.adjust(0, 0, 0, seconds)
  } else end.addDuration(e.duration)
  return end
}
/** All occurrences of an event between two moments. */
export function expand(file: EventFile, from: Date, to: Date): Occurrence[] {
  const root = parse(file.ics)
  const all = root.getAllSubcomponents('vevent')
  const exceptions = all.filter(isException).map(eventOf)
  const replaced = new Set(exceptions.map(e => timeId(e.recurrenceId)))
  const out: Occurrence[] = []
  const add = (e: ICAL.Event, startTime: ICAL.Time, repeats: boolean, original: ICAL.Time | null) => {
    const endTime = endFrom(e, startTime)
    const start = toDate(startTime)
    const end = new Date(Math.max(toDate(endTime).getTime(), start.getTime()))
    if (start >= to || (end <= from && !(end.getTime() === start.getTime() && start >= from))) return
    const firstDay = dayKey(start)
    const text = (name: string) => String(e.component.getFirstPropertyValue(name) ?? '')
    out.push({
      key: `${file.calendar}/${file.id}/${original ?? startTime}`, file,
      title: text('summary'), location: text('location'), description: text('description'),
      allDay: startTime.isDate, start, end, firstDay, lastDay: end > start ? dayKey(new Date(end.getTime() - 1)) : firstDay,
      repeats, original: original && original.toString(),
      guests: e.component.hasProperty('attendee'), people: peopleOf(e.component), cancelled: text('status').toUpperCase() === 'CANCELLED',
      free: text('transp').toUpperCase() === 'TRANSPARENT', uid: text('uid'),
    })
  }
  for (const e of all.filter(c => !isException(c)).map(eventOf)) {
    if (!e.isRecurring()) { add(e, e.startDate, false, null); continue }
    const steps = e.iterator()
    for (let n = 0, t; n < 50_000 && (t = steps.next()) && toDate(t) < to; n++) if (!replaced.has(timeId(t))) add(e, t, true, t)
  }
  for (const e of exceptions) add(e, e.startDate, true, e.recurrenceId)
  return out
}

const masterOf = (root: ICAL.Component) => root.getAllSubcomponents('vevent').find(c => !isException(c))
const rulesOf = (c: ICAL.Component) => c.getAllProperties('rrule').map(p => p.getFirstValue() as ICAL.Recur)

function repeatOf(c: ICAL.Component): Pick<EventForm, 'repeat' | 'until'> & { text: string } {
  const [rule, more] = rulesOf(c)
  if (!rule) return { repeat: c.hasProperty('rdate') ? 'custom' : 'none', until: '', text: t`On certain days` }
  const start = eventOf(c).startDate
  const own: Record<string, string> = { BYDAY: ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][start.dayOfWeek() - 1]!, BYMONTHDAY: String(start.day), BYMONTH: String(start.month) }
  const parts = Object.entries(rule.parts as Record<string, unknown[]>)
  const allowed: Record<string, string[]> = { DAILY: [], WEEKLY: ['BYDAY'], MONTHLY: ['BYMONTHDAY'], YEARLY: ['BYMONTHDAY', 'BYMONTH'] }
  const simple = !more && !c.hasProperty('rdate') && rule.interval === 1 && !rule.count && allowed[rule.freq]
    && parts.every(([k, v]) => allowed[rule.freq]!.includes(k) && v.length === 1 && String(v[0]) === own[k])
  const n = rule.interval
  const every = ({
    DAILY: n > 1 ? t`every ${n} days` : t`every day`, WEEKLY: n > 1 ? t`every ${n} weeks` : t`every week`,
    MONTHLY: n > 1 ? t`every ${n} months` : t`every month`, YEARLY: n > 1 ? t`every ${n} years` : t`every year`,
  } as Record<string, string>)[rule.freq] ?? rule.freq.toLowerCase()
  return {
    repeat: simple ? rule.freq as Repeat : 'custom', until: rule.until ? dayKey(toDate(rule.until)) : '',
    text: rule.count ? t`As set: ${every}, ${rule.count} times` : t`As set: ${every}`,
  }
}

/** What an event says, and each of its repetitions that was changed on its own. For comparing two versions. */
export interface EventPart { /** Which repetition, or null for the event itself. */ original: Date | null; title: string; location: string; description: string; allDay: boolean; start: Date; end: Date; repeats: string }
export function partsOf(ics: string): EventPart[] {
  return parse(ics).getAllSubcomponents('vevent').map(c => {
    const e = eventOf(c)
    const text = (name: string) => String(c.getFirstPropertyValue(name) ?? '').trim()
    const { repeat, text: rule, until } = isException(c) ? { repeat: 'none' as const, text: '', until: '' } : repeatOf(c)
    // Excluded days count as well: removing one repetition is a change, too.
    const without = c.getAllProperties('exdate').flatMap(p => (p.getValues() as ICAL.Time[]).map(x => dayKey(toDate(x)))).sort()
    return {
      original: isException(c) ? toDate(e.recurrenceId) : null, title: text('summary'), location: text('location'), description: text('description'), allDay: e.startDate.isDate,
      start: toDate(e.startDate), end: toDate(e.endDate),
      repeats: repeat === 'none' ? '' : [rule.replace(/^[^:]*: /, ''), until && t`until ${until}`, without.length && t`without ${without.join(', ')}`].filter(Boolean).join(', '),
    }
  })
}

export function formOf(o: Occurrence): EventForm & { repeatText: string } {
  const master = masterOf(parse(o.file.ics))
  const { text, ...repeat } = master ? repeatOf(master) : { text: '', repeat: 'none' as const, until: '' }
  return {
    title: o.title, location: o.location, description: o.description, allDay: o.allDay,
    start: o.allDay ? o.firstDay : timeKey(o.start), end: o.allDay ? o.lastDay : timeKey(o.end), ...repeat, repeatText: text,
  }
}

const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
function zoneHere(root: ICAL.Component, year: number): ICAL.Timezone {
  const tzid = localZone()
  if (/^(Etc\/)?(UTC|GMT)$/.test(tzid) || !addZone(root, tzid, year)) return ICAL.Timezone.utcTimezone
  return new ICAL.Timezone(root.getAllSubcomponents('vtimezone').find(z => z.getFirstPropertyValue('tzid') === tzid)!)
}
export function inZone(d: Date, zone: ICAL.Timezone): ICAL.Time {
  if (zone === ICAL.Timezone.localTimezone) return ICAL.Time.fromJSDate(d, false)
  // In the hours around a change of daylight saving, the library is off by that change, so the browser is asked first.
  const clock = zone === ICAL.Timezone.utcTimezone ? null : clockIn(zone.tzid, d.getTime())
  if (clock) {
    const t = ICAL.Time.fromJSDate(clock, true)
    t.zone = zone
    return t
  }
  const t = ICAL.Time.fromJSDate(d, true).convertToZone(zone)
  const off = d.getTime() / 1000 - t.toUnixTime()
  if (!off) return t
  const fixed = t.clone()
  fixed.adjust(0, 0, 0, off)
  return fixed.toUnixTime() * 1000 === Math.floor(d.getTime() / 1000) * 1000 ? fixed : t
}

function setTime(c: ICAL.Component, name: string, t: ICAL.Time) {
  c.removeAllProperties(name)
  const p = new ICAL.Property(name)
  p.resetType(t.isDate ? 'date' : 'date-time')
  if (!t.isDate && t.zone !== ICAL.Timezone.utcTimezone && t.zone !== ICAL.Timezone.localTimezone) p.setParameter('tzid', t.zone.tzid)
  p.setValue(t)
  c.addProperty(p)
}
function setText(c: ICAL.Component, name: string, value: string) {
  if (value) c.updatePropertyWithValue(name, value)
  else c.removeAllProperties(name)
}
function touch(c: ICAL.Component) {
  const now = ICAL.Time.fromJSDate(new Date(Math.floor(Date.now() / 1000) * 1000), true)
  setTime(c, 'dtstamp', now)
  setTime(c, 'last-modified', now)
  c.updatePropertyWithValue('sequence', Number(c.getFirstPropertyValue('sequence') ?? 0) + 1)
}
function check(f: EventForm, before?: EventForm, single = false) {
  if (!f.title.trim()) throw new EventProblem(t`Give the event a title`)
  if (!f.start || !f.end) throw new EventProblem(t`Choose when the event starts and ends`)
  if (f.end < f.start) throw new EventProblem(t`The event ends before it starts`)
  // A single repetition may be moved behind the end of its series.
  if (!single && f.repeat !== 'none' && f.until && !(before && f.until === before.until && f.start === before.start) && f.until < f.start.slice(0, 10)) throw new EventProblem(t`The repetition ends before the event`)
}
function setTimes(c: ICAL.Component, f: EventForm, zone: ICAL.Timezone) {
  c.removeAllProperties('duration')
  if (f.allDay) {
    setTime(c, 'dtstart', ICAL.Time.fromDateString(f.start.slice(0, 10)))
    setTime(c, 'dtend', ICAL.Time.fromDateString(addDays(f.end.slice(0, 10), 1)))
  } else {
    setTime(c, 'dtstart', inZone(new Date(f.start), zone))
    setTime(c, 'dtend', inZone(new Date(f.end), zone))
  }
}
function setRule(c: ICAL.Component, f: EventForm) {
  c.removeAllProperties('rrule')
  if (f.repeat === 'none') return
  const until = !f.until ? '' : f.allDay ? `;UNTIL=${f.until.replaceAll('-', '')}`
    : `;UNTIL=${new Date(`${f.until}T23:59:59`).toISOString().replace(/[-:]|\.\d+/g, '')}`
  c.addPropertyWithValue('rrule', ICAL.Recur.fromString(`FREQ=${f.repeat}${until}`))
}

export function createEvent(f: EventForm, uid: string): string {
  check(f)
  const root = new ICAL.Component('vcalendar')
  root.updatePropertyWithValue('version', '2.0')
  root.updatePropertyWithValue('prodid', '-//Topaz//EN')
  const c = new ICAL.Component('vevent')
  root.addSubcomponent(c)
  c.updatePropertyWithValue('uid', uid)
  setTimes(c, f, f.allDay ? ICAL.Timezone.utcTimezone : zoneHere(root, Number(f.start.slice(0, 4))))
  for (const [name, value] of [['summary', f.title.trim()], ['location', f.location], ['description', f.description]] as const) setText(c, name, value)
  setRule(c, f)
  touch(c)
  return root.toString() + '\r\n'
}

const TEXTS = [['summary', 'title'], ['location', 'location'], ['description', 'description']] as const
const wall = (t: ICAL.Time) => Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second)
const timeIn = (value: string, zone: ICAL.Timezone) => { const t = value.length === 10 ? ICAL.Time.fromDateString(value) : ICAL.Time.fromDateTimeString(value.replace(/Z$/, '')); if (!t.isDate) t.zone = zone; return t }
const findException = (root: ICAL.Component, original: ICAL.Time) =>
  root.getAllSubcomponents('vevent').find(c => isException(c) && timeId(eventOf(c).recurrenceId) === timeId(original))

/** Changes an event and keeps everything the form does not show, like reminders and guests. */
export function updateEvent(o: Occurrence, before: EventForm, f: EventForm, scope: 'one' | 'all'): string {
  check(f, before, scope === 'one' && o.repeats)
  const root = parse(o.file.ics)
  const master = masterOf(root)
  const moved = f.start !== before.start || f.end !== before.end || f.allDay !== before.allDay
  const zoneOf = (c: ICAL.Component) => { const { startDate: t } = eventOf(c); return t.isDate ? zoneHere(root, Number(f.start.slice(0, 4))) : t.zone }

  if (scope === 'one' || !o.repeats || !master) {
    let c = master ?? root.getAllSubcomponents('vevent')[0]!
    if (o.repeats && o.original) {
      const original = timeIn(o.original, eventOf(c).startDate.zone)
      const existing = findException(root, original)
      if (!existing && master) {
        c = new ICAL.Component(JSON.parse(JSON.stringify(master.toJSON())))
        root.addSubcomponent(c)
        const end = endFrom(eventOf(master), original)
        for (const name of ['rrule', 'rdate', 'exdate', 'exrule', 'duration']) c.removeAllProperties(name)
        setTime(c, 'dtstart', original)
        setTime(c, 'dtend', end)
        setTime(c, 'recurrence-id', original)
      } else if (existing) c = existing
    }
    for (const [name, key] of TEXTS) if (f[key] !== before[key]) setText(c, name, f[key].trim())
    if (moved) setTimes(c, f, zoneOf(c))
    if (!o.repeats && (f.repeat !== before.repeat || f.until !== before.until || moved) && f.repeat !== 'custom') setRule(c, f)
    touch(c)
    return root.toString() + '\r\n'
  }

  // The whole series.
  const exceptions = root.getAllSubcomponents('vevent').filter(isException)
  const other = f.repeat !== before.repeat
  for (const [name, key] of TEXTS) {
    if (f[key] === before[key]) continue
    const old = String(master.getFirstPropertyValue(name) ?? '')
    // Repetitions that were given their own text keep it.
    for (const c of [master, ...exceptions]) if (String(c.getFirstPropertyValue(name) ?? '') === old) setText(c, name, f[key].trim())
  }
  if (moved) {
    const custom = f.repeat === 'custom' && rulesOf(master).some(r => Object.keys(r.parts).length > 0)
    if (f.start.slice(0, 10) !== before.start.slice(0, 10) && custom) throw new EventProblem(t`This event repeats by its own rule. To move it to other days, choose how it repeats, or change only this event`)
    if (f.allDay !== before.allDay) {
      if (!other && (f.repeat === 'custom' || exceptions.length || master.hasProperty('exdate'))) throw new EventProblem(t`Some repetitions of this event were changed, so “All day” can only be changed for this event alone`)
      const first = dayKey(toDate(eventOf(master).startDate))
      const days = (a: string, b: string) => Math.round((dayDate(b.slice(0, 10)).getTime() - dayDate(a.slice(0, 10)).getTime()) / 86_400_000)
      const start = addDays(first, days(before.start, f.start))
      setTimes(master, { ...f, start: start + f.start.slice(10), end: addDays(start, days(f.start, f.end)) + f.end.slice(10) }, zoneOf(master))
    } else {
      // Everything moves by the same time on the clock, so excluded and changed repetitions still match.
      const old = eventOf(master).startDate
      const point = (s: string) => (f.allDay ? ICAL.Time.fromDateString(s) : inZone(new Date(s), old.zone))
      const shift = (wall(point(f.start)) - wall(point(before.start))) / 1000
      const later = (t: ICAL.Time, seconds = shift) => { const n = t.clone(); if (n.isDate) n.adjust(Math.round(seconds / 86_400), 0, 0, 0); else n.adjust(0, 0, 0, seconds); return n }
      const start = later(old)
      master.removeAllProperties('duration')
      setTime(master, 'dtstart', start)
      setTime(master, 'dtend', later(start, (wall(point(f.end)) - wall(point(f.start))) / 1000 + (f.allDay ? 86_400 : 0)))
      for (const p of master.getAllProperties('exdate')) p.setValues((p.getValues() as ICAL.Time[]).map(t => later(t)))
      for (const p of master.getAllProperties('rdate')) if (p.type !== 'period') p.setValues((p.getValues() as ICAL.Time[]).map(t => later(t)))
      for (const c of exceptions) {
        const own = eventOf(c).recurrenceId
        setTime(c, 'recurrence-id', later(own))
        // The one in the form was moved on its own before. It goes where the user put it now.
        if (o.original && timeId(own) === timeId(timeIn(o.original, old.zone))) setTimes(c, f, zoneOf(c))
      }
    }
  }
  if (f.repeat !== 'custom' && (other || moved || f.until !== before.until)) setRule(master, f)
  // With another rhythm, or a nearer end, changed repetitions may have lost their place.
  if (other) for (const name of ['exdate', 'rdate']) master.removeAllProperties(name)
  for (const c of exceptions) {
    if (other || (f.until && f.repeat !== 'custom' && dayKey(toDate(eventOf(c).recurrenceId)) > f.until)) root.removeSubcomponent(c)
  }
  touch(master)
  return root.toString() + '\r\n'
}

/** Whether nothing of a series comes before this repetition, so that "this and all following" are all. */
export function isFirst(o: Occurrence): boolean {
  const master = masterOf(parse(o.file.ics))
  if (!master || !o.original) return true
  const first = eventOf(master).iterator().next()
  return !first || toDate(first) >= toDate(timeIn(o.original, eventOf(master).startDate.zone))
}
const keepDates = (c: ICAL.Component, keep: (t: ICAL.Time) => boolean) => {
  for (const name of ['exdate', 'rdate']) for (const p of c.getAllProperties(name)) {
    const left = (p.getValues() as ICAL.Time[]).filter(t => !(t instanceof ICAL.Time) || keep(t))
    if (left.length) p.setValues(left)
    else c.removeProperty(p)
  }
}
/** The series up to a repetition, without it. */
function endBefore(o: Occurrence): string {
  const root = parse(o.file.ics)
  const master = masterOf(root)!
  const at = timeIn(o.original!, eventOf(master).startDate.zone)
  const last = at.clone()
  if (at.isDate) last.adjust(-1, 0, 0, 0)
  else last.adjust(0, 0, 0, -1)
  /** The end of the day before. The form shows only the day, and a later change must not bring this repetition back. */
  const before = new Date(dayDate(dayKey(toDate(at))).getTime() - 1000)
  for (const p of master.getAllProperties('rrule')) {
    const rule = (p.getFirstValue() as ICAL.Recur).clone()
    let earlier: Date | null = null
    const steps = rule.iterator(eventOf(master).startDate)
    for (let n = 0, t; n < 50_000 && (t = steps.next()) && toDate(t) < toDate(at); n++) earlier = toDate(t)
    rule.count = null
    rule.until = at.isDate || at.zone === ICAL.Timezone.localTimezone ? last : ICAL.Time.fromJSDate(earlier && earlier > before ? toDate(last) : before, true)
    p.setValue(rule)
  }
  keepDates(master, t => toDate(t) < toDate(at))
  for (const c of root.getAllSubcomponents('vevent')) if (isException(c) && toDate(eventOf(c).recurrenceId) >= toDate(at)) root.removeSubcomponent(c)
  touch(master)
  return root.toString() + '\r\n'
}
/**
 * Changes a repetition and all after it. The series ends before it, and a new one begins there, as other calendars do it.
 * Not for the first repetition, see isFirst.
 */
export function splitEvent(o: Occurrence, before: EventForm, f: EventForm, uid: string): { old: string; next: string } {
  check(f, before)
  const root = parse(o.file.ics)
  const master = masterOf(root)!
  const { startDate: start } = eventOf(master)
  const at = timeIn(o.original!, start.zone)
  let found = !master.hasProperty('rrule')
  for (const p of master.getAllProperties('rrule')) {
    const rule = (p.getFirstValue() as ICAL.Recur).clone()
    const steps = rule.iterator(start)
    let earlier = 0
    for (let n = 0, t; n < 50_000 && (t = steps.next()) && toDate(t) <= toDate(at); n++) if (toDate(t) < toDate(at)) earlier++; else found = true
    if (rule.count) { rule.count -= earlier; p.setValue(rule) }
  }
  if (!found) throw new EventProblem(t`This repetition does not follow the rule of the others. Change only this event, or all`)
  keepDates(master, t => toDate(t) > toDate(at))
  const end = endFrom(eventOf(master), at)
  master.removeAllProperties('duration')
  setTime(master, 'dtstart', at)
  setTime(master, 'dtend', end)
  for (const c of root.getAllSubcomponents('vevent')) {
    if (isException(c) && toDate(eventOf(c).recurrenceId) < toDate(at)) root.removeSubcomponent(c)
    else c.updatePropertyWithValue('uid', uid)
  }
  return { old: endBefore(o), next: updateEvent({ ...o, file: { ...o.file, ics: root.toString() } }, before, f, 'all') }
}

/** Text of the event without one repetition, or without it and all after it. Null if the whole file should go. */
export function removeEvent(o: Occurrence, scope: Scope): string | null {
  if (scope === 'all' || !o.repeats || !o.original) return null
  if (scope === 'following') return isFirst(o) ? null : endBefore(o)
  const root = parse(o.file.ics)
  const master = masterOf(root)
  const base = eventOf(master ?? root.getAllSubcomponents('vevent')[0]!).startDate
  const original = timeIn(o.original, base.zone)
  const exception = findException(root, original)
  if (exception) root.removeSubcomponent(exception)
  if (!master) return root.getAllSubcomponents('vevent').length ? root.toString() + '\r\n' : null
  const p = new ICAL.Property('exdate')
  p.resetType(original.isDate ? 'date' : 'date-time')
  if (!original.isDate && original.zone !== ICAL.Timezone.utcTimezone && original.zone !== ICAL.Timezone.localTimezone) p.setParameter('tzid', original.zone.tzid)
  p.setValue(original)
  master.addProperty(p)
  touch(master)
  return root.toString() + '\r\n'
}
