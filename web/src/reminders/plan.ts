import type { Question } from '../cards/parse.ts'
import { addDays, daysBetween } from '../cards/schedule.ts'
import type { CardSettings } from '../cards/settings.ts'
import { cardsText, notesText, t, tasksText } from '../i18n.ts'
import { dueNotes } from '../learn/notes.ts'
import { progressOf } from '../learn/plans.ts'
import type { Settings } from '../settings/schema.ts'
import { openTasks } from '../tasks/tasks.ts'
import { byPerson, namesText } from '../tasks/people.ts'
import { isNight, isQuietDay, type Quiet } from './quiet.ts'

export interface Reminder {
  at: number; tag: string; title: string; body: string; url: string
  /** What it is about. The server looks whether these events are still the same before it sends the reminder, and otherwise adds `changed`. */
  events?: { calendar: string; id: string; etag: string }[]
  changed?: string
}
interface NoteText { path: string; text: string }
export type Wanted = Pick<Settings, 'remindTime' | 'remindEvening' | 'remindCards' | 'remindExams' | 'remindTasks' | 'remindEvents' | 'remindLessons' | 'reviewDay' | 'plans' | 'examStart' | 'ignoreTaskFolders' | 'boardTasks' | 'myNames'> & Quiet

/** The server gets this many days in advance. Whoever does not open Topaz for longer is left in peace. */
export const AHEAD = 14

/** What comes on a day anyway. `events` answers with lines for the morning, `lessons` are those of today that have notes. */
export interface Around { events?: (day: string) => string[]; lessons?: string[] }
/** What to say on the next days, if nothing gets done until then. */
export function planReminders(notes: NoteText[], questions: Question[], cards: CardSettings | null, want: Wanted, now: Date, templates?: string, around: Around = {}): Reminder[] {
  const today = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-')
  const last = addDays(today, AHEAD - 1)
  const due = questions.flatMap(q => q.cards.flatMap(c => (!c.locked && c.schedule && c.schedule.due <= last ? [c.schedule.due] : [])))
  const read = want.remindCards && cards ? dueNotes(notes, cards, last, templates).map(n => n.due ?? today) : []
  const groups = want.remindTasks ? openTasks(notes, today, templates, { ignore: want.ignoreTaskFolders, boards: want.boardTasks, me: want.myNames }) : null
  const tasks = groups ? [...groups.overdue, ...groups.today, ...groups.later].flatMap(x => x.due ?? []) : []
  const until = (days: string[], day: string) => days.reduce((n, d) => n + (d <= day ? 1 : 0), 0)
  const out: Reminder[] = []
  // An overview is still useful a little later. In the evening it would only be about a day that is over.
  const morning = isNight(want.remindTime, want) ? want.quietTo : want.remindTime
  const evening = isNight(want.remindEvening, want) ? 'off' : want.remindEvening
  for (let i = 0; i < AHEAD; i++) {
    const day = addDays(today, i)
    if (isQuietDay(day, want)) continue
    // By the clock of this device, also when it changes to summer time.
    const at = (time: string) => { const [h, m] = time.split(':').map(Number); return new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, h, m).getTime() }
    const n = until(due, day)
    if (want.remindTime !== 'off' && at(morning) > now.getTime()) {
      const events = want.remindEvents ? around.events?.(day) ?? [] : []
      const lines = [...events]
      if (want.remindExams) for (const p of want.plans) {
        const days = daysBetween(day, p.date)
        if (days < 0) continue
        // Today some may be learned already.
        const { left: perDay } = progressOf(p, questions, day, want.examStart)
        const when = days === 0 ? t`${p.name}: exam today. Good luck!` : days === 1 ? t`${p.name}: exam tomorrow` : perDay || days <= 7 ? t`${p.name}: exam in ${days} days` : ''
        if (when) lines.push(when + (days && perDay ? ', ' + t`${cardsText(perDay)} to learn` : ''))
      }
      if (want.remindCards && n) lines.push(t`${cardsText(n)} to repeat`)
      const again = until(read, day)
      if (again) lines.push(t`${notesText(again)} to read again`)
      const todo = until(tasks, day)
      if (todo) lines.push(t`${tasksText(todo)} due`)
      const others = byPerson((groups?.waiting ?? []).filter(x => x.due && x.due <= day))
      if (others.length) lines.push(t`Due from others: ${namesText(others.map(o => o.name))}`)
      const body = lines.length > 7 ? [...lines.slice(0, 6), '…'] : lines
      if (lines.length) out.push({ at: at(morning), tag: 'daily', title: t`Your day`, body: body.join('\n').slice(0, 1000), url: events.length ? '#home' : lines.length === 1 && (todo || others.length) ? '#tasks' : '#learn' })
    }
    const lessons = i === 0 && want.remindLessons ? around.lessons ?? [] : []
    if (evening !== 'off' && (n || lessons.length) && at(evening) > now.getTime()) {
      const cards = !n ? '' : n === 1 ? t`One flashcard is still due today.` : t`${n} flashcards are still due today.`
      const repeat = lessons.length ? t`Repeat what you learned today: ${lessons.join(', ')}.` : ''
      out.push({ at: at(evening), tag: 'evening', title: t`A few minutes left?`, body: [repeat, cards].filter(Boolean).join('\n').slice(0, 1000), url: repeat ? '#learn' : '#review/' })
    }
    // Without a time for the evening, it comes at six.
    const review = evening === 'off' ? '18:00' : evening
    if (want.reviewDay !== 'off' && new Date(day + 'T00:00:00Z').getUTCDay() === { friday: 5, saturday: 6, sunday: 0 }[want.reviewDay] && at(review) > now.getTime()) {
      out.push({ at: at(review), tag: 'week', title: t`Weekly review`, body: t`What did you get done, and what comes next week?`, url: '#weekly' })
    }
  }
  return out
}
