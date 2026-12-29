/** Reads an event from one line such as "Maths exam Friday 10:00 room 204", in English and German. The user sees the result before it is saved. */
import { addDays, dayDate, dayKey, timeKey, type EventForm, type Repeat } from './events.ts'

export interface Quick extends Partial<Pick<EventForm, 'allDay' | 'start' | 'end' | 'repeat' | 'location'>> { title: string }

// \b knows no umlauts.
const word = (s: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${s})(?![\\p{L}\\p{N}])`, 'iu')
const DAYS = ['sunday|sonntag', 'monday|montag', 'tuesday|dienstag', 'wednesday|mittwoch', 'thursday|donnerstag', 'friday|freitag', 'saturday|samstag|sonnabend']
// Short forms are also words, such as "do" and "sun", so they count only next to a number, or alone at the end.
const SHORT = ['sun|so', 'mon|mo', 'tues?|di', 'wed|mi', 'thu(?:rs?)?|do', 'fri|fr', 'sat|sa']
const MONTHS = ['jan(?:uar|uary)?|jänner', 'feb(?:ruar|ruary)?', 'mar(?:ch)?|märz?|maerz', 'apr(?:il)?', 'may|mai', 'june?|juni', 'july?|juli', 'aug(?:ust)?', 'sept?(?:ember)?', 'o[ck]t(?:ober)?', 'nov(?:ember)?', 'de[cz](?:ember)?']
const NEXT = 'next|nächste[nrsm]?|kommende[nrsm]?'
const EVERY = 'every|each|jede[nrsm]?'
const UNITS: [Repeat, string][] = [['DAILY', 'day|tag'], ['WEEKLY', 'week|woche'], ['MONTHLY', 'month|monat'], ['YEARLY', 'year|jahr']]
const ALWAYS: [Repeat, string][] = [['DAILY', 'daily|täglich'], ['WEEKLY', 'weekly|wöchentlich'], ['MONTHLY', 'monthly|monatlich'], ['YEARLY', 'yearly|annually|jährlich']]
const ROOM = 'room|zimmer|raum|saal|hörsaal|hall|halle|aula|lab|labor|building|gebäude'

/** Parts of the day, with the hour that is meant if there is no other. */
const PARTS: [Part, string, number][] = [
  ['morning', 'morgen|früh|vormittag|morning', 9], ['noon', 'mittag|noon', 12], ['afternoon', 'nachmittag|afternoon', 14], ['evening', 'abend|nacht|evening|night', 19],
]
type Part = 'morning' | 'noon' | 'afternoon' | 'evening'
const NUMBERS = ['ein(?:s|e[rmn]?)?|one|an?', 'zwei|two', 'drei|three', 'vier|four', 'fünf|five', 'sechs|six', 'sieben|seven', 'acht|eight', 'neun|nine', 'zehn|ten', 'elf|eleven', 'zwölf|twelve']
const NUMBER = NUMBERS.join('|')
const numberOf = (s: string) => (/^\d/.test(s) ? Number(s) : NUMBERS.findIndex(n => new RegExp(`^(?:${n})$`, 'i').test(s)) + 1)

const pad = (n: number) => String(n).padStart(2, '0')
/** Null for days such as the 31st of February. */
function dateOf(y: number, m: number, d: number): string | null {
  const key = `${y}-${pad(m)}-${pad(d)}`
  return m >= 1 && m <= 12 && d >= 1 && dayKey(dayDate(key)) === key ? key : null
}

/** What the line says. `length` is how long events are usually, in minutes. `monthFirst` is for dates like 12/31. */
export function readQuick(line: string, now: Date, length: number, monthFirst = false): Quick {
  let s = ` ${line.replace(/\s+/g, ' ')} `
  const today = dayKey(now)
  const out: Quick = { title: '' }
  let day: string | null = null
  /** The last day, if it is more than one. */
  let lastDay: string | null = null
  let part = null as Part | null
  /** Takes the first match out of the line for which `use` does not say that it means something else. With 'kept', `use` has changed the line itself. */
  const take = (r: RegExp, use: (m: RegExpExecArray) => unknown) => {
    for (const m of s.matchAll(new RegExp(r, r.flags + 'g'))) {
      const used = use(m)
      if (used === false) continue
      if (used === 'kept') return true
      s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length)
      return true
    }
    return false
  }
  const comingYear = (y: string | undefined, m: number, d: number) => {
    if (y) return dateOf(Number(y.length === 2 ? '20' + y : y), m, d)
    const key = dateOf(now.getFullYear(), m, d)
    return key && key < today ? dateOf(now.getFullYear() + 1, m, d) : key ?? dateOf(now.getFullYear() + 1, m, d)
  }
  const setDay = (key: string | null) => { if (!key) return false; day = key; return true }
  const weekday = (i: number, never = false) => { const n = (i - now.getDay() + 7) % 7; return { key: addDays(today, n || (never ? 7 : 0)), today: n === 0 && !never } }

  // "Halb acht" is half past seven. As 7:30, it is read like any other time.
  const clockAt = (h: number, m: number) => ` ${h > 0 ? h : 12}:${pad(m)}`
  const hour = `(\\d{1,2}|${NUMBER})(?: uhr| o'clock)?`
  const spoken = (r: string, say: (h: number) => string) => { s = s.replace(word(`(?:(?:um|at) )?(?:${r}) ${hour}`), (all, h: string) => (numberOf(h) <= 24 ? say(numberOf(h)) : all)) }
  spoken('halb', h => clockAt(h - 1, 30))
  spoken('dreiviertel', h => clockAt(h - 1, 45))
  spoken('viertel vor|(?:a )?quarter to', h => clockAt(h - 1, 45))
  spoken('viertel (?:nach|ab)|(?:a )?quarter past', h => clockAt(h, 15))
  spoken('half past', h => clockAt(h, 30))
  s = s.replace(word(`(um|at) (${NUMBER})(?! \\p{L}+(?:er|en|e)(?!\\p{L}))`), (all, at: string, n: string) => (/^an?$/i.test(n) ? all : `${at} ${numberOf(n)}`))
  s = s.replace(word(`(in|für|for) (${NUMBER}) (tag(?:en?)?|days?|wochen?|weeks?|stunden?|hours?|minuten?|minutes?)`), (_, at: string, n: string, unit: string) => `${at} ${numberOf(n)} ${unit}`)

  // The part of the day behind a day, as in "Freitagabend", "morgen früh" and "tomorrow evening".
  const known = `${DAYS.join('|')}|today|tomorrow|heute|morgen|übermorgen|this`
  PARTS.some(([p, names]) => take(new RegExp(`(?<![\\p{L}\\p{N}])(${known})(?: |(?<=tag|woch))(?:${names})(?![\\p{L}\\p{N}])`, 'iu'), m => { part = p; s = `${s.slice(0, m.index)}${/^this$/i.test(m[1]!) ? 'today' : m[1]}${s.slice(m.index + m[0].length)}`; return 'kept' })
    || take(word(`(?:am|in the) (?:${names})`), () => { part = p }))

  // How often. "Every Monday" also says when the first one is.
  let mayBeOver = false
  DAYS.some((d, i) => take(word(`(?:${EVERY}) (?:${d})s?|(?:${d})s`), () => { out.repeat = 'WEEKLY'; const w = weekday(i); day = w.key; mayBeOver = w.today }))
  if (!out.repeat) UNITS.some(([r, u]) => take(word(`(?:${EVERY}) (?:${u})`), () => { out.repeat = r })) || ALWAYS.some(([r, w]) => take(word(w), () => { out.repeat = r }))

  // A room is a word with a number or a single letter behind it. It goes first, so that "room 10" is no time.
  take(new RegExp(`(?<![\\p{L}\\p{N}])(?:(?:in|im) )?((?:${ROOM}) (?:\\p{L}{0,3}[-.]?\\d[\\p{L}\\p{N}./-]*|\\p{Lu}))(?![\\p{L}\\p{N}])`, 'iu'), m => {
    // With the flag above, a single letter may be small, as in "room a bit larger".
    if (/ \p{Ll}$/u.test(m[1]!)) return false
    out.location = m[1]!.replace(/[.,]+$/, '')
  })

  // Several days. They may have begun already.
  const TO = ' ?(?:-|–|—|bis(?: zum)?|to|until|till) ?'
  const monthOf = (name: string) => MONTHS.findIndex(m => new RegExp(`^(?:${m})$`, 'i').test(name)) + 1
  const setDays = (d1: number, m1: number, d2: number, m2: number, y?: string) => {
    if (!m1 || !m2) return false
    const over = m2 < m1 || (m1 === m2 && d2 < d1) ? 1 : 0
    let year = y ? Number(y.length === 2 ? '20' + y : y) - over : now.getFullYear()
    if (!y && (dateOf(year + over, m2, d2) ?? '') < today) year++
    const [a, b] = [dateOf(year, m1, d1), dateOf(year + over, m2, d2)]
    if (!a || !b) return false
    day = a
    lastDay = b
  }
  const M = `(${MONTHS.join('|')})\\.?`
  const several = take(new RegExp(`(?<![\\d.:])(?:vom |von )?(\\d{1,2})\\.(?: ?(\\d{1,2})\\.(?:\\d{4}|\\d\\d)?)?${TO}(\\d{1,2})\\. ?(\\d{1,2})\\.(?: ?(\\d{4}|\\d\\d)(?![\\d:.]))?`, 'iu'), m => setDays(Number(m[1]), Number(m[2] ?? m[4]), Number(m[3]), Number(m[4]), m[5]))
    || take(word(`(?:vom |von |from )?(\\d{1,2})(?:st|nd|rd|th|\\.)?(?: ${M})?${TO}(\\d{1,2})(?:st|nd|rd|th|\\.)? ${M}(?: (\\d{4}))?`), m => setDays(Number(m[1]), monthOf(m[2] ?? m[4]!), Number(m[3]), monthOf(m[4]!), m[5]))
    || take(word(`(?:from )?${M} (\\d{1,2})(?:st|nd|rd|th)?${TO}(?:${M} )?(\\d{1,2})(?:st|nd|rd|th)?(?![:.]\\d)(?:,? (\\d{4}))?`), m => setDays(Number(m[2]), monthOf(m[1]!), Number(m[4]), monthOf(m[3] ?? m[1]!), m[5]))
    || take(word(`(?:von |from )?(${DAYS.join('|')})${TO}(${DAYS.join('|')})`), m => {
      const [a, b] = [m[1]!, m[2]!].map(x => DAYS.findIndex(d => new RegExp(`^(?:${d})$`, 'i').test(x))) as [number, number]
      day = weekday(a).key
      lastDay = addDays(day, (b - a + 7) % 7)
    })

  // The day.
  const found = several || take(/(?<!\d)(\d{4})-(\d\d)-(\d\d)(?!\d)/, m => setDay(dateOf(Number(m[1]), Number(m[2]), Number(m[3]))))
    || take(/(?<![\d.:])(?:(?:am|on|den) )?(\d{1,2})\. ?(\d{1,2})\.(?: ?(\d{4}|\d\d)(?![\d:.]))?/i, m => setDay(comingYear(m[3], Number(m[2]), Number(m[1]))))
    || take(/(?<![\d/])(?:on )?(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d\d))?(?![\d/])/i, m => { const [a, b] = [Number(m[1]), Number(m[2])]; return setDay(monthFirst || b > 12 ? comingYear(m[3], a, b) : comingYear(m[3], b, a)) })
    // "31.12" without the last dot is a day if it can be no time, or if there is a time as well.
    || take(/(?<![\d.:–-])(?:(?:am|on|den) )?(\d{1,2})\.(\d\d)(?![\d.:]| ?(?:uhr|-|–|bis|to))/i, m => (Number(m[1]) > 24 || /\d ?uhr|\d:\d\d|\d ?[ap]m/i.test(s.replace(m[0], '')) ? setDay(comingYear(undefined, Number(m[2]), Number(m[1]))) : false))
    || MONTHS.some((name, i) => take(word(`(?:(?:am|on|den) )?(\\d{1,2})(?:st|nd|rd|th|\\.)? (?:of )?(?:${name})\\.?(?: (\\d{4}))?`), m => setDay(comingYear(m[2], i + 1, Number(m[1]))))
      || take(word(`(?:on )?(?:${name})\\.? (\\d{1,2})(?:st|nd|rd|th)?(?![:.]\\d)(?:,? (\\d{4}))?`), m => setDay(comingYear(m[2], i + 1, Number(m[1])))))
    || take(word('the day after tomorrow|day after tomorrow|übermorgen'), () => { day = addDays(today, 2) })
    || take(word('tonight'), () => { day = today; part = 'evening' })
    || take(word('tomorrow|morgen'), () => { day = addDays(today, 1) })
    || take(word('today|heute'), () => { day = today })
    || take(word('in (\\d{1,2}) (?:(days?|tagen?)|weeks?|wochen?)'), m => { day = addDays(today, Number(m[1]) * (m[2] ? 1 : 7)) })
    // "Am 5." is the next fifth.
    || take(/(?<![\p{L}\p{N}])(?:am|den) (\d{1,2})\.(?= (?:um|ab|von) | \d| $)/iu, m => {
      for (let i = 0; i < 12; i++) {
        const first = new Date(now.getFullYear(), now.getMonth() + i, 1)
        const key = dateOf(first.getFullYear(), first.getMonth() + 1, Number(m[1]))
        if (key && key >= today) return setDay(key)
      }
      return false
    })
  if (!found && !out.repeat) {
    let later = take(word(`(?:${NEXT}) (?:week|woche)`), () => {})
    DAYS.some((d, i) => take(word(`(?:(?:on|am) )?((?:${NEXT}) |this |diese[nr]? |kommenden )?(?:${d}|(?:${SHORT[i]})\\.?,?(?= (?:at |um |from |von )?\\d| $))`), m => {
      const w = weekday(i, new RegExp(NEXT, 'i').test(m[1] ?? ''))
      // "Friday next week" is counted from the Monday of that week.
      day = later ? addDays(today, 7 - (now.getDay() + 6) % 7 + (i + 6) % 7) : w.key
      later = false
      mayBeOver = w.today
    }))
    if (later) day = addDays(today, 7)
  }

  // The time. It is counted in minutes from the start of the day.
  let from: number | null = null
  let to: number | null = null
  const minutes = (h: string, min: string | undefined, half: string | undefined, guess: boolean): number | null => {
    let n = Number(h)
    const m = Number(min ?? 0)
    if (n > 24 || m > 59) return null
    if (/^p/i.test(half ?? '') && n < 12) n += 12
    else if (/^a/i.test(half ?? '') && n === 12) n = 0
    else if ((!half || /uhr/i.test(half)) && part === 'evening' && n >= 4 && n < 12) n += 12
    else if ((!half || /uhr/i.test(half)) && part === 'afternoon' && n < 12) n += 12
    // "Morgen früh um 6" is what it says.
    else if (part === 'morning') return n * 60 + m
    // "At 3" is hardly ever at night. "03:00" is.
    else if (!half && guess && n >= 1 && n <= 6 && h.length === 1) n += 12
    return n * 60 + m
  }
  const TIME = '(\\d{1,2})(?:[:.h](\\d\\d))? ?(am|pm|a\\.m\\.|p\\.m\\.|uhr)?'
  const range = (r: RegExp, sure: boolean) => take(r, m => {
    const [h1, m1, half1, h2, m2, half2] = m.slice(1) as (string | undefined)[]
    // "Chapter 3-5" is no time.
    if (!sure && !m1 && !m2 && !half1 && !half2 && Number(h1) < 7) return false
    const half = half1 ?? (/^[ap]/i.test(half2 ?? '') && Number(h1) <= Number(h2) ? half2 : undefined)
    const [a, b] = [minutes(h1!, m1, half, true), minutes(h2!, m2, half2, true)]
    if (a === null || b === null) return false
    from = a
    to = b > a ? b : b + 720 > a && b < 720 && !half2 ? b + 720 : b + 1440
  })
  const single = (r: RegExp) => take(r, m => { from = minutes(m[1]!, m[2], m[3], true); return from !== null })
  let span: number | null = null
  const takeLength = () => {
    const number = (x: string) => Number(x.replace(',', '.'))
    return take(word('(?:for |für |während )?(\\d{1,2}) ?(?:h|hours?|std\\.?|stunden?) (?:and |und )?(\\d{1,2}) ?(?:min|mins|minutes|minuten)'), m => { span = Number(m[1]) * 60 + Number(m[2]) })
      || take(word('(for |für |während )?(\\d{1,2}(?:[.,]\\d{1,2})?) ?(h|hrs?|hours?|std\\.?|stunden?)'), m => {
        // "10h" is a time, "2h" is a length.
        if (!m[1] && /^h$/i.test(m[3]!) && number(m[2]!) >= 7) return false
        span = Math.round(number(m[2]!) * 60)
      })
      || take(word('(?:for |für |während )?(\\d{1,3}) ?(?:min|mins|minutes?|minuten?)\\.?'), m => { span = Number(m[1]) })
      || take(word('(?:for )?half an hour|(?:für )?(?:eine )?halbe stunde'), () => { span = 30 })
      || take(word('(?:for )?an hour|(?:für )?eine stunde'), () => { span = 60 })
  }
  takeLength()
  const some = range(word(`(?:from |von |between |zwischen )${TIME} ?(?:-|–|—|to|until|till|bis|and|und) ?${TIME}`), true)
    || range(word(`(?:at |um |ab )?${TIME} ?(?:-|–|—|to|until|till|bis) ?${TIME}`), false)
    || single(/(?<![\p{L}\p{N}.:/])(?:(?:at|um|ab|from|von) )?(\d{1,2}):(\d\d) ?(am|pm|a\.m\.|p\.m\.|uhr)?(?![\p{L}\p{N}])/iu)
    || single(word('(?:(?:at|um|ab|from|von) )?(\\d{1,2})(?:[.:h](\\d\\d))? ?(am|pm|a\\.m\\.|p\\.m\\.|uhr)'))
    || single(word('(?:at|um|ab) (\\d{1,2})(?:[.h](\\d\\d))?'))
    || single(word('(\\d{1,2})h(\\d\\d)?'))
    || take(/(?<![\p{L}\p{N}.])([6-9]|1\d|2[0-3])\.([0-5]\d)(?![\p{L}\p{N}.])/u, m => { from = Number(m[1]) * 60 + Number(m[2]) })
    || take(word('at noon|(?:um |am )mittag'), () => { from = 720 })
  if (!some && part && !lastDay) from = PARTS.find(([p]) => p === part)![2] * 60
  if (from !== null) {
    const start = from as number
    // A time that is over today is meant for tomorrow, and a weekday for next week.
    const over = start <= now.getHours() * 60 + now.getMinutes()
    day ??= addDays(today, over ? 1 : 0)
    if (mayBeOver && over && day === today) day = addDays(day, 7)
    const end = to ?? start + (span ?? length)
    const at = (n: number, on = day!) => { const d = dayDate(on); d.setMinutes(n); return timeKey(d) }
    Object.assign(out, { allDay: false, start: at(start), end: lastDay && (lastDay as string) > day ? at(end, lastDay) : at(end) })
  } else if (day ?? out.repeat) {
    day ??= today
    Object.assign(out, { allDay: true, start: day, end: lastDay ?? day })
  }

  take(/(?<!\S)@ ?([^,@]+?)(?=,| $)/u, m => { out.location ??= m[1]!.trim() })
  // Small words that belonged to what is gone.
  const loose = 'at|on|in|um|am|im|ab|den|der|from|von|vom|bis|to|until|for|für|and|und|the'
  out.title = s.replace(/\s+/g, ' ').replace(/\s+([,;])/g, '$1').trim()
  for (let old = ''; old !== out.title;) {
    old = out.title
    out.title = old.replace(/^[\s,;:–—-]+|[\s,;:–—-]+$/g, '').replace(new RegExp(`\\s(?:${loose})$`, 'i'), '')
  }
  return out
}
