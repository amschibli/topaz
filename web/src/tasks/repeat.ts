/** Rules like "every 2 weeks on Friday", as the Obsidian plugin Tasks reads them. */
interface Rule {
  n: number
  unit: 'day' | 'week' | 'month' | 'year'
  /** Monday is 0. */
  weekdays: number[]
  /** Days of the month. -1 is the last one. */
  monthDays: number[]
  /** Like the 2nd Tuesday, or with -1 the last one. */
  nth: { nth: number; weekday: number }[]
  whenDone: boolean
}
const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
const weekday = (s: string) => (s.length < 3 ? -1 : WEEKDAYS.findIndex(d => d === s || d === s.replace(/s$/, '') || d.slice(0, 3) === s))
const ordinal = (s: string) => (s === 'last' ? -1 : /^\d{1,2}(st|nd|rd|th)$/.test(s) ? parseInt(s) : 0)
const parts = (s: string) => s.split(/\s*,\s*(?:and\s+)?|\s+and\s+/).filter(Boolean)

/** Null for rules Topaz does not know. */
export function readRule(text: string): Rule | null {
  let s = text.trim().toLowerCase().replace(/\s+/g, ' ')
  const rule: Rule = { n: 1, unit: 'day', weekdays: [], monthDays: [], nth: [], whenDone: false }
  if (s.endsWith(' when done')) { rule.whenDone = true; s = s.slice(0, -10) }
  const m = /^every (?:(\d+|other) )?(day|week|month|year)s?(?: on (.+))?$/.exec(s)
  if (!m) {
    const days = /^every (.+)$/.exec(s)
    if (!days) return null
    rule.unit = 'week'
    rule.weekdays = /^weekdays?$/.test(days[1]!) ? [0, 1, 2, 3, 4] : parts(days[1]!).map(weekday)
    return rule.weekdays.length && !rule.weekdays.includes(-1) ? rule : null
  }
  rule.n = m[1] === 'other' ? 2 : Number(m[1] ?? 1)
  rule.unit = m[2] as Rule['unit']
  if (rule.n < 1 || rule.n > 1000) return null
  if (!m[3]) return rule
  if (rule.unit === 'week') {
    rule.weekdays = parts(m[3]).map(weekday)
    return rule.weekdays.length && !rule.weekdays.includes(-1) ? rule : null
  }
  if (rule.unit !== 'month') return null
  for (const p of parts(m[3].replace(/^the /, ''))) {
    const [first = '', second, ...rest] = p.replace(/^the /, '').split(' ')
    const nth = ordinal(first)
    if (!nth || rest.length) return null
    if (!second || second === 'day') { if (nth > 31) return null; rule.monthDays.push(nth); continue }
    const day = weekday(second)
    if (day < 0 || nth > 5) return null
    rule.nth.push({ nth, weekday: day })
  }
  return rule.monthDays.length || rule.nth.length ? rule : null
}

const DAY_MS = 86_400_000
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const mondayBased = (ms: number) => (new Date(ms).getUTCDay() + 6) % 7
const monthLength = (year: number, month: number) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate()

/** The first day after `from` that fits the rule. */
export function nextDay(rule: Rule, from: string): string | null {
  const start = Date.parse(from)
  if (Number.isNaN(start)) return null
  const d = new Date(start)
  const [year, month, day] = [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()]
  if (rule.unit === 'day') return iso(start + rule.n * DAY_MS)
  if (rule.unit === 'week') {
    if (!rule.weekdays.length) return iso(start + rule.n * 7 * DAY_MS)
    const monday = start - mondayBased(start) * DAY_MS
    for (let t = start + DAY_MS; t <= monday + (rule.n + 1) * 7 * DAY_MS; t += DAY_MS) {
      if (Math.floor((t - monday) / (7 * DAY_MS)) % rule.n === 0 && rule.weekdays.includes(mondayBased(t))) return iso(t)
    }
    return null
  }
  if (!rule.monthDays.length && !rule.nth.length) {
    const target = new Date(Date.UTC(year, month + (rule.unit === 'year' ? 12 : 1) * rule.n, 1))
    // The 31st becomes the last day of a shorter month.
    return iso(target.getTime() + (Math.min(day, monthLength(target.getUTCFullYear(), target.getUTCMonth())) - 1) * DAY_MS)
  }
  for (let k = 0; k <= 60; k++) {
    const first = Date.UTC(year, month + k * rule.n, 1)
    const at = new Date(first)
    const length = monthLength(at.getUTCFullYear(), at.getUTCMonth())
    const days = rule.monthDays.map(n => (n < 0 ? length : n))
    for (const { nth, weekday } of rule.nth) {
      const early = 1 + ((weekday - mondayBased(first) + 7) % 7)
      days.push(nth < 0 ? early + 7 * Math.floor((length - early) / 7) : early + 7 * (nth - 1))
    }
    const hit = days.filter(n => n <= length).map(n => first + (n - 1) * DAY_MS).filter(t => t > start).sort((a, b) => a - b)[0]
    if (hit !== undefined) return iso(hit)
  }
  return null
}

const DATE = String.raw`(\d{4}-\d\d-\d\d)`
const RULE = /🔁\uFE0F?\s*([a-z0-9, ]+)|[[(]repeat::\s*([^\])]*)[\])]/iu
/** In this order the plugin looks for the day to count from. */
const DATES = [String.raw`(?:📅|📆|🗓)\uFE0F?\s*${DATE}|[[(]due::\s*${DATE}|@\{${DATE}`, String.raw`(?:⏳|⌛)\uFE0F?\s*${DATE}|[[(]scheduled::\s*${DATE}`, String.raw`🛫\uFE0F?\s*${DATE}|[[(]start::\s*${DATE}`]

export function ruleOf(raw: string): Rule | null {
  const m = RULE.exec(raw)
  return m ? readRule(m[1] ?? m[2]!) : null
}

/** The open task that follows a repeating one, or null if its rule is not known. */
export function nextTask(raw: string, today: string): string | null {
  const rule = ruleOf(raw)
  if (!rule) return null
  let reference: string | undefined
  for (const d of DATES) reference ??= new RegExp(d, 'u').exec(raw)?.slice(1).find(Boolean)
  let next = raw.replace(/\[.\]/, '[ ]').replace(/\s+\^[\w-]+\s*$/, '')
    .replace(/\s*(?:✅|❌)\uFE0F?\s*\d{4}-\d\d-\d\d/gu, '').replace(/\s*[[(](?:completion|cancelled|id|dependsOn)::[^\])]*[\])]/g, '')
    .replace(/\s*(?:🆔|⛔)\uFE0F?\s*[\w-]+(?:\s*,\s*[\w-]+)*/gu, '')
    .replace(new RegExp(String.raw`(➕\uFE0F?\s*|[[(]created::\s*)${DATE}`, 'gu'), (_, mark: string) => mark + today)
  if (!reference) return next
  const day = nextDay(rule, rule.whenDone ? today : reference)
  if (!day) return null
  // All days keep their distance from each other.
  const shift = Date.parse(day) - Date.parse(reference)
  if (Number.isNaN(shift)) return null
  let broken = false
  next = next.replace(new RegExp(DATES.join('|'), 'gu'), all => all.replace(/\d{4}-\d\d-\d\d/, d => {
    const t = Date.parse(d)
    if (Number.isNaN(t)) { broken = true; return d }
    return iso(t + shift)
  }))
  return broken ? null : next
}
