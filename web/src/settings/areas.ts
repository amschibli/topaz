import { t } from '../i18n.ts'
import type { Settings } from './schema.ts'

/** Parts of Topaz that not everyone needs. Switching one off hides it. Nothing is deleted, and what is in the notes stays there. */
export type Area = 'cards' | 'learn' | 'graph' | 'meetings' | 'runbooks' | 'upkeep' | 'issues' | 'mail' | 'tools'
export const AREAS: Record<Area, [name: string, about: string]> = {
  cards: [t`Flashcards`, t`Write questions in your notes and be asked again at the right time.`],
  learn: [t`Learn`, t`Exams, a plan for the week, focus timer, notes for lessons and notes to read again.`],
  graph: [t`Graph`, t`Your notes as a map of points and lines.`],
  meetings: [t`Meetings`, t`Notes with participants, decisions and tasks, and minutes with the AI.`],
  runbooks: [t`Runbooks and commands`, t`Instructions to tick off step by step, templates for servers, and a search for commands and code.`],
  upkeep: [t`Checks and expiry dates`, t`Reminds you of notes that get old, and of certificates, domains and contracts that run out.`],
  issues: [t`Issues`, t`Those from GitHub, GitLab and Forgejo, beside your tasks.`],
  mail: [t`Mail`, t`Mails become notes or tasks. As long as this is off, Topaz fetches none.`],
  tools: [t`Extensions`, t`Plugins, scripts of your own, and tools for the AI.`],
}
export const ALL_AREAS = Object.keys(AREAS) as Area[]
/** Ready-made choices, with what they switch off. */
export const PACKS: { name: string; about: string; off: Area[]; simple?: true }[] = [
  { name: t`Simple`, about: t`Only notes, flashcards and your calendar, with few buttons`, off: ['issues', 'mail', 'runbooks'], simple: true },
  { name: t`School and studies`, about: t`Flashcards, exams and notes for lessons`, off: ['meetings', 'runbooks', 'upkeep', 'issues', 'mail', 'tools'] },
  { name: t`IT and work`, about: t`Runbooks, expiry dates, meetings and issues`, off: ['cards', 'learn'] },
  { name: t`Everything`, about: t`All of it, to look around`, off: [] },
]

type Off = Pick<Settings, 'areasOff'>
export const isOn = (s: Off, area: Area) => !s.areasOff.includes(area)
/** Whether at least one of them is on. */
export const anyOn = (s: Off, area?: Area | Area[]) => !area || [area].flat().some(a => isOn(s, a))

/** The settings as they work with the areas that are on: what belongs to another one is off as well. */
export function withAreas(s: Settings): Settings {
  if (s.simple) s = { ...s, areasOff: ALL_AREAS.filter(a => a !== 'cards'), calendarTasks: false, reviewDay: 'off' }
  if (!s.areasOff.length) return s
  const [cards, learn, upkeep] = [isOn(s, 'cards'), isOn(s, 'learn'), isOn(s, 'upkeep')]
  return {
    ...s,
    goalKind: cards || (learn && s.goalKind === 'minutes') ? s.goalKind : 'off',
    remindCards: s.remindCards && (cards || learn),
    remindExams: s.remindExams && learn,
    remindLessons: s.remindLessons && learn,
    checkMonths: upkeep ? s.checkMonths : '0',
    remindExpiry: s.remindExpiry && upkeep,
  }
}

/** The areas of commands, by their ids. */
const COMMANDS: Record<Area, string[]> = {
  cards: ['cards', 'review', 'exam', 'listen', 'picture-cards', 'draft-cards'],
  learn: ['learn', 'repeat-today', 'summary', 'objectives', 'read-again', 'test-me', 'explain'],
  graph: ['graph', 'note-graph'], meetings: ['minutes'], runbooks: ['snippets', 'runbook', 'run', 'starters'], upkeep: ['checked', 'expiries'],
  issues: [], mail: [], tools: ['own-tools'],
}
export const commandOn = (s: Off, id: string) => !s.areasOff.some(a => COMMANDS[a]?.includes(id) || (a === 'tools' && id.startsWith('own-tool-')))
