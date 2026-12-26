/** Notes for events: one for each lesson or meeting, in a folder for each subject, and each with a link to the one before. */
import { fillTemplate, type TemplateFormats } from '../../../shared/daily.ts'
import { fileName } from '../capture.ts'
import { t } from '../i18n.ts'
import { nameOf } from '../links.ts'
import { readProperties, setProperty, splitFrontmatter } from '../properties.ts'
import { formatDate } from '../../../shared/dates.ts'
import type { Settings } from '../settings/schema.ts'
import { replaceLine, tasksOf, type Task } from '../tasks/tasks.ts'
import type { Occurrence } from './events.ts'

type Event = Pick<Occurrence, 'title' | 'firstDay' | 'allDay' | 'start' | 'end' | 'location' | 'description'> & { people?: string[] }
export type NoteKind = 'lesson' | 'meeting'
/** What the user chose for the calendar. Otherwise, an event with guests is a meeting. */
export const kindOf = (o: Pick<Occurrence, 'guests' | 'file'>, kinds: Settings['noteKinds']): NoteKind => kinds[o.file.calendar] ?? (o.guests ? 'meeting' : 'lesson')
interface Vaultlike { notes: ReadonlyMap<string, unknown>; links: { resolve(target: string, source: string): string | null } }

export const subjectOf = (o: Pick<Event, 'title'>) => fileName(o.title.replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[. ]+$/, '') || t`Untitled`, '')
const clean = (folder: string) => folder.trim().replace(/^\/+|\/+$/g, '')
/** What finds the note of an event. */
type Named = Pick<Event, 'title' | 'firstDay'>
export const lessonPath = (folder: string, o: Named) => [clean(folder), subjectOf(o), `${o.firstDay} ${subjectOf(o)}.md`].filter(Boolean).join('/')
/** The note for this event, also if it was moved to another folder. Two lessons on the same day share it. */
export const findLesson = (vault: Vaultlike, o: Named): string | null => vault.links.resolve(`${o.firstDay} ${subjectOf(o)}`, '')

/** The newest note of the same subject from an earlier day. */
export function lessonBefore(paths: Iterable<string>, o: Named): string | null {
  const subject = subjectOf(o).toLowerCase()
  let best: string | null = null
  for (const p of paths) {
    const name = nameOf(p)
    if (/^\d{4}-\d\d-\d\d /.test(name) && name.slice(11).toLowerCase() === subject && name.slice(0, 10) < o.firstDay && (!best || name > nameOf(best))) best = p
  }
  return best
}

/** The text of a new note. A template can say where things go with {{subject}}, {{place}}, {{previous}}, {{about}}, {{participants}} and {{tasks}}, and what it leaves out is added as a property. */
function noteText(o: Event, path: string, previous: string | null, tasks: string[], template: string | null, formats: TemplateFormats, body: (link: string, about: string) => string): string {
  const time = o.allDay ? '' : `${formatDate(o.start, 'HH:mm')} – ${formatDate(o.end, 'HH:mm')}`
  // Calendars of schools often send whole web pages here.
  const about = o.description.replace(/<br\s*\/?>|<\/(p|div|li)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\n{3,}/g, '\n\n').trim()
  const link = previous ? `[[${previous}]]` : ''
  const people = o.people ?? []
  const values: Record<string, string> = { subject: o.title.trim(), place: o.location.trim(), previous: link, about, participants: people.join(', '), tasks: tasks.join('\n') }
  const props = (text: string) => {
    const has = new Set(readProperties(text)?.map(p => p.key.toLowerCase()))
    for (const [key, value] of [['subject', o.title.trim()], ['date', o.firstDay], ['time', time], ['place', o.location.trim()], ['participants', people]] as const) if (value.length && !has.has(key)) text = setProperty(text, key, value as string | string[])
    return text
  }
  if (template !== null) {
    const text = fillTemplate(template.replace(/\{\{\s*(subject|place|previous|about|participants|tasks)\s*\}\}/gi, (_, k: string) => values[k.toLowerCase()]!), path, formats, o.start)
    // Nothing that is still open may get lost, also if the template has no place for it.
    return props(tasks.length && !/\{\{\s*tasks\s*\}\}/i.test(template) ? `${text.trimEnd()}\n\n${tasks.join('\n')}\n` : text)
  }
  return splitFrontmatter(props('')).head.trimEnd() + '\n\n' + body(link, about)
}
const quoted = (about: string) => about && about.split('\n').map(l => `> ${l}`.trimEnd()).join('\n')

export const lessonText = (o: Event, path: string, previous: string | null, template: string | null, formats: TemplateFormats): string =>
  noteText({ ...o, people: [] }, path, previous, [], template, formats, (link, about) => {
    const body = [link && t`Last time: ${link}`, quoted(about)].filter(Boolean).join('\n\n')
    return body && body + '\n\n'
  })
/** Has a place for what was decided and what is to do. `tasks` are the lines that come along from the last time. */
export const meetingText = (o: Event, path: string, previous: string | null, tasks: string[], template: string | null, formats: TemplateFormats): string =>
  noteText(o, path, previous, tasks, template, formats, (link, about) => [
    ...(link ? [t`Last time: ${link}`] : []), `## ${t`Agenda`}`, about ? quoted(about) : '- ', `## ${t`Notes`}`, '', `## ${t`Decisions`}`, '- ', `## ${t`Tasks`}`, tasks.join('\n') || '- [ ] ',
  ].join('\n\n') + '\n')
/** Where one begins to write in a new note: under the notes of a meeting, otherwise at the end. */
export function writingPlace(text: string): number {
  const heading = `\n## ${t`Notes`}\n\n`
  const at = text.indexOf(heading)
  return at < 0 ? text.length : at + heading.length
}

/** Moves the open tasks of the last meeting. They stay readable in the old note, crossed out, with a link to where they went. */
export const openLines = (note: { path: string; text: string }): Task[] => tasksOf(note).filter(x => !x.done)
export const asNewLine = (x: Task) => x.raw.replace(/^(?:\s|>)*(?:[-*+]|\d+[.)])\s+\[.\]\s*/, '- [ ] ')
export function movedAway(text: string, tasks: Task[], link: string): string {
  for (const x of tasks) text = replaceLine(text, x.line, x.raw, `${x.raw.replace(/\[.\]/, '[-]')} → [[${link}]]`) ?? text
  return text
}

export const isMeeting = (text: string) => !!readProperties(text)?.some(p => p.key.toLowerCase() === 'participants')
export interface EventNote { path: string; subject: string; kind: NoteKind; /** When it was over, as "09:45", or empty. */ until: string; /** There is more in it than what the calendar knew. */ written: boolean }
/** Whether there is more in a note than what the calendar knew. */
export const isWritten = (text: string) => splitFrontmatter(text).body.split(/\r?\n/).filter(l => !/^\s*(?:>|#|\S[^[]{0,30}\[\[[^\]]*\]\]\s*$)/.test(l)).join(' ').replace(/[^\p{L}\p{N}]+/gu, '').length >= 30
/** The notes for lessons and meetings of a day. */
export function eventNotes(notes: Iterable<{ path: string; text: string }>, day: string): EventNote[] {
  const out: (EventNote & { from: string })[] = []
  for (const n of notes) {
    if (!nameOf(n.path).startsWith(day + ' ')) continue
    const props = new Map(readProperties(n.text)?.map(p => [p.key.toLowerCase(), p.value]))
    const subject = props.get('subject')
    if (typeof subject !== 'string' || !subject.trim()) continue
    const [from = '', until = ''] = String(props.get('time') ?? '').split(/\s*[–-]\s*/)
    out.push({ path: n.path, subject: subject.trim(), kind: props.has('participants') ? 'meeting' : 'lesson', from, until, written: isWritten(n.text) })
  }
  return out.sort((a, b) => a.from.localeCompare(b.from) || a.path.localeCompare(b.path)).map(({ from: _, ...n }) => n)
}
