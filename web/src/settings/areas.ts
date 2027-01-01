import { t } from '../i18n.ts'
import type { Settings } from './schema.ts'

/** Parts of Topaz that not everyone needs. Switching one off hides it. Nothing is deleted, and what is in the notes stays there. */
export type Area = 'cards' | 'learn' | 'graph' | 'meetings' | 'runbooks' | 'upkeep' | 'issues' | 'mail' | 'tools'
export const AREAS: Record<Area, [name: string, about: string]> = {
  cards: [t`Flashcards`, t`Write questions in your notes and be asked again at the right time.`],
  learn: [t`Learn`, t`Exams, a plan for the week, focus timer, notes for lessons and notes to read again.`],
  graph: [t`Graph`, t`Your notes as a map of points and lines.`],
  meetings: [t`Meetings`, t`Notes with participants, decisions and tasks, and minutes with the AI.`],
  runbooks: [t`Runbooks and commands`, t`Give a note the tag #runbook to tick off its steps each time. Also templates for servers, and a search for commands and code.`],
  upkeep: [t`Checks and expiry dates`, t`Reminds you of notes that get old, and of certificates, domains and contracts that run out.`],
  issues: [t`Issues`, t`Those from GitHub, GitLab and Forgejo, beside your tasks.`],
  mail: [t`Mail`, t`Mails become notes or tasks. As long as this is off, Topaz fetches none.`],
  tools: [t`Extensions`, t`Plugins, scripts of your own, and tools for the AI.`],
}
export const ALL_AREAS = Object.keys(AREAS) as Area[]
/** Ready-made choices, with what they switch off. */
export const PACKS: { name: string; about: string; off: Area[]; simple?: true; /** Marked for those who start. */ recommended?: true }[] = [
  { name: t`School and studies`, about: t`Flashcards, exams and notes for lessons`, off: ['meetings', 'runbooks', 'upkeep', 'issues', 'mail', 'tools'], recommended: true },
  { name: t`Simple`, about: t`Only notes, flashcards and your calendar, with few buttons`, off: ['issues', 'mail', 'runbooks'], simple: true },
  { name: t`IT and work`, about: t`Runbooks, expiry dates, meetings and issues`, off: ['cards', 'learn'] },
  { name: t`Everything`, about: t`All of it, to look around`, off: [] },
]

/** Single buttons and blocks. Hiding one only takes it off the screen: menus and the search for commands still lead there. */
export type Part = 'calendar' | 'tasks' | 'ai' | 'scratch' | 'quick' | 'day' | 'due' | 'goal' | 'homeTasks' | 'pins' | 'recent' | 'read' | 'draw' | 'width' | 'beside' | 'details'
export const PARTS: { title: string; parts: [id: Part, name: string, about?: string][] }[] = [
  { title: t`Main bar`, parts: [
    ['calendar', t`Calendar`], ['tasks', t`Tasks`, t`Also hides them on the home page and in the calendar. They stay in your notes.`],
    ['ai', t`Ask AI`], ['scratch', t`Scratchpad`, t`One page for what has no place yet.`],
  ] },
  { title: t`Home page`, parts: [
    ['quick', t`Quick capture`, t`The field at the top, for a thought that should not get lost.`], ['day', t`Your day`, t`Today’s events at a glance.`],
    ['due', t`Flashcards that are due`], ['goal', t`Daily goal`], ['homeTasks', t`Tasks for today`], ['pins', t`Pinned notes`], ['recent', t`Recent notes`],
  ] },
  { title: t`Buttons above a note`, parts: [
    ['read', t`Reading view`], ['draw', t`Write by hand`], ['width', t`Full width`, t`Only on a computer.`],
    ['beside', t`Open another note beside this one`, t`Only on a computer.`], ['details', t`Details`, t`Outline, properties and links`],
  ] },
]
/** What the simple mode leaves out, unless the user wants it. Of the areas it only has flashcards. */
const NOT_SIMPLE = new Set<Part>(['tasks', 'ai', 'scratch', 'draw', 'width', 'beside', 'details'])

type Look = Pick<Settings, 'areasOff'> & Partial<Pick<Settings, 'simple' | 'display'>>
/** What the user chose comes first, then what the simple mode or a ready-made choice says. */
export const isOn = (s: Look, area: Area) => s.display?.[area] ?? (s.simple ? area === 'cards' : !s.areasOff.includes(area))
export const isShown = (s: Look, part: Part) => s.display?.[part] ?? !(s.simple && NOT_SIMPLE.has(part))
type Off = Pick<Settings, 'areasOff'>
/** Whether at least one of them is on. */
export const anyOn = (s: Look, area?: Area | Area[]) => !area || [area].flat().some(a => isOn(s, a))

/** The settings as they work with the areas that are on: what belongs to another one is off as well. */
export function withAreas(s: Settings): Settings {
  if (s.simple) s = { ...s, reviewDay: 'off' }
  if (!isShown(s, 'tasks')) s = { ...s, calendarTasks: false }
  if (!isShown(s, 'goal')) s = { ...s, goalKind: 'off' }
  if (ALL_AREAS.every(a => isOn(s, a) === !s.areasOff.includes(a))) { if (!s.areasOff.length) return s } else s = { ...s, areasOff: ALL_AREAS.filter(a => !isOn(s, a)) }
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
  learn: ['learn', 'repeat-today', 'summary', 'objectives', 'old-exam', 'read-again', 'test-me', 'explain'],
  graph: ['graph', 'note-graph'], meetings: ['minutes'], runbooks: ['snippets', 'runbook', 'run', 'starters'], upkeep: ['checked', 'expiries'],
  issues: [], mail: [], tools: ['own-tools'],
}
export const commandOn = (s: Off, id: string) => !s.areasOff.some(a => COMMANDS[a]?.includes(id) || (a === 'tools' && id.startsWith('own-tool-')))
