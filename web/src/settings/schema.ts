/** Everything that can be set, with its default and how the settings window shows it. */
import { isExamStart, isPlan, type ExamStart, type Plan } from '../learn/plans.ts'
import { anyOn, type Area, type Part } from './areas.ts'
import type { NoteKind } from '../calendar/lessons.ts'
import { COLORINGS, type Coloring } from '../graphColors.ts'
import { phoneApp } from '../desktop.ts'
import { t } from '../i18n.ts'
import { isHoliday, type Holiday } from '../reminders/quiet.ts'
import { isSavedSearch, type SavedSearch } from '../queries.ts'
import { GROUPINGS, ORDERS, type Grouping, type Order } from '../tasks/tasks.ts'

/** Themes that bring all their colors, so that the accent color does nothing. */
export const hasOwnColors = (s: Pick<Settings, 'theme'>) => s.theme === 'sapphire' || s.theme.startsWith('plugin:')

export interface Settings {
  /** Read by i18n.ts when the app starts. */
  language: 'auto' | 'en' | 'de'
  /** "sapphire" is the design of the website. It is light or dark like the device. */
  theme: 'system' | 'light' | 'dark' | 'sapphire' | `plugin:${string}`
  accent: 'malachite' | 'lapis' | 'amethyst' | 'garnet' | 'amber' | 'slate'
  tinted: boolean
  uiSize: number
  density: 'comfortable' | 'compact'
  reduceMotion: boolean
  graphFloat: boolean
  textFont: 'atkinson' | 'system' | 'serif' | 'mono'
  textSize: number
  lineHeight: 'tight' | 'normal' | 'relaxed'
  textWidth: 'narrow' | 'normal' | 'wide' | 'full'
  markup: 'live' | 'source'
  propertiesInText: 'compact' | 'source'
  openReading: boolean
  lineNumbers: boolean
  spellcheck: boolean
  warnSecrets: boolean
  wordCount: boolean
  linkPreviews: boolean
  selectionBar: boolean
  startPage: 'home' | 'last' | 'list' | 'calendar' | 'tasks' | 'cards' | 'learn'
  sortOrder: 'az' | 'za'
  confirmDelete: boolean
  newNotePlace: 'same' | 'top' | 'folder'
  newNoteFolder: string
  capturePath: string
  captureTime: boolean
  scratchNote: string
  ownFolders: boolean
  dailyFolder: string
  dailyFormat: string
  dailyTemplate: string
  templateFolder: string
  attachmentFolder: string
  photoSize: '1600' | '2560' | '3840' | 'off'
  runFolder: string
  clipFolder: string
  lessonFolder: string
  lessonTemplate: string
  transcribeAi: string
  /** Which AI reads pictures and scanned pages, empty for none, and whether it does so by itself. */
  readAi: string; readModel: string; readNew: boolean
  /** Looks into PDF files on this device, so that the search finds them. */
  readPdfs: boolean
  /** Times of the week plan, as "17:00". */
  studyFrom: string; studyTo: string; studyWeekendFrom: string; studyWeekendTo: string
  studyMinutes: '15' | '30' | '45' | '60' | '90' | '120' | '180'
  transcribeModel: string
  weekStart: 'auto' | 'monday' | 'sunday' | 'saturday'
  timeFormat: 'auto' | '24' | '12'
  weekNumbers: boolean
  calendarTasks: boolean
  eventLength: '15' | '30' | '45' | '60' | '90' | '120'
  /** From when the overview of the day shows tomorrow, as "18:00", or "off". */
  tomorrowFrom: string
  /** The hours that are offered for appointments and tasks. */
  freeFrom: string; freeTo: string; freeWeekend: boolean
  meetingFolder: string
  meetingTemplate: string
  /** How the user is called in notes of meetings, separated by commas. */
  myNames: string
  /** Subjects that need no notes, separated by commas. */
  noNotesFor: string
  /** Single lessons that need no notes, as "2026-12-14 Maths". */
  lessonsDone: string[]
  /** Takes open tasks along to the note of the next meeting. */
  carryTasks: boolean
  reviewFolder: string
  /** The day of the weekly review. */
  reviewDay: 'off' | 'friday' | 'saturday' | 'sunday'
  doneDate: 'auto' | 'always' | 'never'
  undatedTasks: boolean
  boardTasks: boolean
  ignoreTaskFolders: string
  newCards: 'all' | '5' | '10' | '20' | '50'
  dueOrder: 'random' | 'oldest'
  cardSchedule: 'plugin' | 'fsrs'
  shuffleNew: boolean
  showIntervals: boolean
  typeAnswers: boolean
  cardSize: number
  goalKind: 'off' | 'cards' | 'minutes'
  goalCards: '5' | '10' | '20' | '30' | '50' | '75' | '100' | '150' | '200'
  goalMinutes: '5' | '10' | '15' | '20' | '30' | '45' | '60' | '90' | '120'
  /** "07:30", or "off". */
  remindTime: string
  remindEvening: string
  remindCards: boolean
  remindExams: boolean
  remindTasks: boolean
  remindEvents: boolean
  remindLessons: boolean
  remindFocus: boolean
  remindBackup: boolean
  remindExpiry: boolean
  expiryDays: '7' | '14' | '30' | '60' | '90'
  /** "22:00", or "off". */
  quietFrom: string
  quietTo: string
  quietDays: 'none' | 'sunday' | 'weekend'
  aiLength: 'short' | 'normal' | 'detailed'
  aiEffort: 'low' | 'medium' | 'high'
  aiLanguage: string
  aiInstructions: string
  aiContext: boolean
  aiHideSecrets: boolean
  aiKeepChats: boolean
  /** For the search by meaning. Both empty if it is off. */
  meaningAi: string
  meaningModel: string
  voiceLang: 'auto' | 'en-US' | 'en-GB' | 'de-DE' | 'de-CH' | 'fr-FR' | 'es-ES' | 'it-IT' | 'pt-PT' | 'pt-BR' | 'nl-NL' | 'pl-PL' | 'sv-SE' | 'tr-TR' | 'ja-JP'
  voiceAnswers: boolean
  /** Notes about servers and the like, which get old: their tags, and after how many months to look at them again. "0" is never. */
  checkTags: string
  checkMonths: '0' | '3' | '6' | '12'
  pollSeconds: '15' | '30' | '60' | '300'
  /** Read by server/src/nextcloud.ts. */
  nextcloudUrl: string
  /** Where mails become notes. */
  mailFolder: string
  grammar: boolean
  /** Read by server/src/connected.ts. */
  grammarUrl: string
  grammarGerman: 'de-CH' | 'de-DE' | 'de-AT'
  grammarEnglish: 'en-GB' | 'en-US' | 'en-AU' | 'en-CA'
  grammarPicky: boolean
  /** Words that are right, and rules that the user does not want. */
  grammarWords: string[]
  grammarOff: string[]
  /** Read by server/src/store.ts. */
  versionDays: '30' | '90' | '365' | 'off'
  /** Read by server/src/backup.ts. */
  backup: 'all' | 'notes' | 'off'
  /** What the user does not need, see areas.ts. */
  areasOff: Area[]
  /** What the user shows or hides by hand, whatever the simple mode or a ready-made choice says, see areas.ts. */
  display: Partial<Record<Area | Part, boolean>>
  /** Shows only notes, flashcards and the calendar, with few buttons and settings, see areas.ts. Set by server/src/store.ts for a new account. */
  simple: boolean
  /** Set by server/src/store.ts for a new account, until it has been greeted. */
  welcome: boolean
  /** In the words of the user. Empty is as in the Obsidian plugin, see ownCardSettings. */
  cardTags: string; cardReviewTags: string; cardLeaveOut: string
  cardInline: string; cardInlineBoth: string; cardLines: string; cardLinesBoth: string
  cardFolders: 'auto' | 'on' | 'off'
  cardBury: 'auto' | 'on' | 'off'
  /** Not in the settings window, but kept and synced the same way. */
  pins: string[]
  searches: SavedSearch[]
  plans: Plan[]
  /** Flashcards that the user has looked at after their note changed, see cards/outdated.ts. */
  cardsStillRight: string[]
  holidays: Holiday[]
  /** By the id of the calendar: how many minutes before an event to remind of it, and what kind of note its events get. */
  eventReminders: Record<string, number>
  noteKinds: Record<string, NoteKind>
  examStart: ExamStart
  taskGroup: Grouping
  graphColors: Coloring
  taskOrder: Order
  focusMinutes: '15' | '25' | '45' | '60' | '90'
  keys: Record<string, string>
}
export const DEFAULTS: Settings = {
  areasOff: [], display: {}, simple: false, welcome: false, cardTags: '', cardReviewTags: '', cardLeaveOut: '', cardInline: '', cardInlineBoth: '', cardLines: '', cardLinesBoth: '', cardFolders: 'auto', cardBury: 'auto',
  language: 'auto', theme: 'system', accent: 'malachite', tinted: true, uiSize: 15, density: 'comfortable', reduceMotion: false, graphFloat: true,
  textFont: 'atkinson', textSize: 17, lineHeight: 'normal', textWidth: 'normal', markup: 'live', propertiesInText: 'compact', openReading: false,
  lineNumbers: false, spellcheck: true, warnSecrets: true, wordCount: true, linkPreviews: true, selectionBar: true,
  startPage: 'home', sortOrder: 'az', confirmDelete: true, newNotePlace: 'same', newNoteFolder: '', capturePath: '', captureTime: true, scratchNote: 'Scratchpad',
  clipFolder: 'Clippings', lessonFolder: 'Lessons', lessonTemplate: '', transcribeAi: '', readAi: '', readModel: '', readNew: false, readPdfs: true, studyFrom: '17:00', studyTo: '21:00', studyWeekendFrom: '10:00', studyWeekendTo: '18:00', studyMinutes: '60', transcribeModel: '', ownFolders: false, dailyFolder: '', dailyFormat: 'YYYY-MM-DD', dailyTemplate: '', templateFolder: 'Templates', attachmentFolder: '', runFolder: 'Runs',
  weekStart: 'auto', timeFormat: 'auto', weekNumbers: false, calendarTasks: true, eventLength: '60', tomorrowFrom: '18:00', freeFrom: '08:00', freeTo: '18:00', freeWeekend: false,
  meetingFolder: 'Meetings', meetingTemplate: '', carryTasks: true, myNames: '', noNotesFor: '', lessonsDone: [], reviewFolder: 'Reviews', reviewDay: 'sunday', eventReminders: {}, noteKinds: {},
  doneDate: 'auto', undatedTasks: true, boardTasks: true, ignoreTaskFolders: '',
  newCards: 'all', dueOrder: 'random', cardSchedule: 'plugin', shuffleNew: false, showIntervals: true, typeAnswers: false, cardSize: 20,
  goalKind: 'cards', goalCards: '20', goalMinutes: '20',
  remindTime: '07:30', remindEvening: 'off', remindCards: true, remindExams: true, remindTasks: true, remindEvents: true, remindLessons: true, remindFocus: true, remindBackup: true, remindExpiry: true, expiryDays: '30',
  quietFrom: '22:00', quietTo: '06:00', quietDays: 'none',
  aiLength: 'normal', aiEffort: 'medium', aiLanguage: '', aiInstructions: '', aiContext: true, aiHideSecrets: true, aiKeepChats: true, meaningAi: '', meaningModel: '', photoSize: '2560', voiceLang: 'auto', voiceAnswers: true, checkTags: 'runbook, server', checkMonths: '6',
  pollSeconds: '30', nextcloudUrl: '', mailFolder: 'Mail', grammar: true, grammarUrl: '', grammarGerman: 'de-CH', grammarEnglish: 'en-GB', grammarPicky: false, grammarWords: [], grammarOff: [], versionDays: '90', backup: 'all', pins: [], searches: [], plans: [], cardsStillRight: [], holidays: [], examStart: { day: '', fresh: {} }, taskGroup: 'date', graphColors: 'folder', taskOrder: 'date', focusMinutes: '25', keys: {},
}
export type Key = keyof Settings

export type Item = {
  key: Key; label: string; hint?: string
  /** Stays on this device, because a phone and a PC need different values. */
  device?: boolean
  /** Rarely needed, so it is under “Advanced”. */
  advanced?: true
  area?: Area | Area[]
  /** Only shown if this holds. */
  when?: (s: Settings) => boolean
} & (
  | { type: 'select'; options: [value: string, label: string][] }
  | { type: 'range'; min: number; max: number; unit: string }
  | { type: 'toggle' | 'accent' }
  | { type: 'text' | 'long'; placeholder?: string }
)
export type SectionId = 'appearance' | 'areas' | 'editor' | 'notes' | 'calendar' | 'cards' | 'reminders' | 'ai' | 'connect' | 'plugins' | 'sync' | 'keys' | 'account'
export interface Group { title: string; note?: string; items: Item[]; /** Shown if one of these is on. */ area?: Area | Area[] }
export interface Section { id: SectionId; title: string; groups: Group[]; area?: Area }

const own = (s: Settings) => s.ownFolders
export const TIMES = Array.from({ length: 38 }, (_, i): [string, string] => { const time = `${String(5 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`; return [time, time] })
const numbers = (list: string[]) => list.map((n): [string, string] => [n, n])
export const SECTIONS: Section[] = [
  { id: 'appearance', title: t`Appearance`, groups: [
    { title: t`Language`, items: [
      { key: 'language', label: t`Language of Topaz`, hint: t`Topaz starts again when you change it.`, type: 'select', options: [['auto', t`Same as the browser`], ['en', 'English'], ['de', 'Deutsch (Schweiz)']] },
    ] },
    { title: t`Colors`, items: [
      { key: 'theme', label: t`Theme`, type: 'select', options: [['system', t`Same as the device`], ['light', t`Light`], ['dark', t`Dark`], ['sapphire', t`Sapphire`]] },
      { key: 'accent', label: t`Accent color`, type: 'accent', when: s => !hasOwnColors(s) },
      { key: 'tinted', advanced: true, label: t`Tint the whole interface`, hint: t`Gives backgrounds and lines a trace of the accent color.`, type: 'toggle', when: s => !hasOwnColors(s) },
    ] },
    { title: t`Size and motion`, items: [
      { key: 'uiSize', label: t`Interface size`, type: 'range', min: 13, max: 20, unit: 'px', device: true },
      { key: 'density', label: t`Spacing`, type: 'select', options: [['comfortable', t`Comfortable`], ['compact', t`Compact`]], device: true },
      { key: 'reduceMotion', label: t`Reduce motion`, hint: t`Always on if your device asks for less motion.`, type: 'toggle' },
      { key: 'graphFloat', advanced: true, label: t`Let the graph float`, hint: t`The notes in the graph keep moving gently. Without it, the graph rests until you touch it, which saves battery.`, type: 'toggle' },
    ] },
  ] },
  { id: 'areas', title: t`What you see`, groups: [] },
  { id: 'editor', title: t`Editor`, groups: [
    { title: t`Text`, items: [
      { key: 'textFont', label: t`Font of notes`, type: 'select', options: [['atkinson', 'Atkinson Hyperlegible'], ['serif', 'Source Serif'], ['system', t`Font of the device`], ['mono', t`Monospace`]] },
      { key: 'textSize', label: t`Text size`, type: 'range', min: 13, max: 28, unit: 'px', device: true },
      { key: 'lineHeight', label: t`Line spacing`, type: 'select', options: [['tight', t`Tight`], ['normal', t`Normal`], ['relaxed', t`Relaxed`]] },
      { key: 'textWidth', label: t`Width of the text`, type: 'select', options: [['narrow', t`Narrow`], ['normal', t`Normal`], ['wide', t`Wide`], ['full', t`Full window`]] },
    ] },
    { title: t`Display`, items: [
      { key: 'markup', advanced: true, label: t`Markdown`, type: 'select', options: [['live', t`Formatted while writing`], ['source', t`Plain source text`]] },
      { key: 'propertiesInText', advanced: true, label: t`Properties at the top of a note`, type: 'select', options: [['compact', t`Compact line`], ['source', t`YAML text`]] },
      { key: 'openReading', label: t`Open notes in reading view`, hint: t`Practical on a phone, because tapping does not open the keyboard.`, type: 'toggle', device: true },
      { key: 'lineNumbers', advanced: true, label: t`Line numbers`, type: 'toggle' },
      { key: 'wordCount', label: t`Word count`, type: 'toggle' },
      { key: 'linkPreviews', advanced: true, label: t`Show the start of a note when the mouse rests on a link`, type: 'toggle' },
    ] },
    { title: t`Writing`, items: [
      { key: 'selectionBar', advanced: true, label: t`Show buttons above text selected with the mouse`, type: 'toggle' },
      { key: 'spellcheck', label: t`Check spelling`, hint: t`Uses the languages set in your browser.`, type: 'toggle' },
      { key: 'warnSecrets', label: t`Warn about passwords and keys in notes`, type: 'toggle' },
    ] },
  ] },
  { id: 'notes', title: t`Notes`, groups: [
    { title: t`Starting and browsing`, items: [
      { key: 'startPage', label: t`Start with`, type: 'select', device: true, options: [['home', t`Home page`], ['last', t`Last open note`], ['list', t`List of notes`], ['calendar', t`Calendar`], ['tasks', t`Tasks`], ['cards', t`Flashcards`], ['learn', t`Learn`]] },
      { key: 'sortOrder', label: t`Order of notes`, type: 'select', options: [['az', t`A to Z`], ['za', t`Z to A`]] },
      { key: 'confirmDelete', label: t`Ask before deleting a note`, type: 'toggle' },
    ] },
    { title: t`New notes`, items: [
      { key: 'newNotePlace', label: t`Place of new notes`, type: 'select', options: [['same', t`Folder of the open note`], ['top', t`Top folder`], ['folder', t`A certain folder`]] },
      { key: 'newNoteFolder', label: t`Folder for new notes`, type: 'text', placeholder: t`Inbox`, when: s => s.newNotePlace === 'folder' },
    ] },
    { title: t`Quick capture`, items: [
      { key: 'capturePath', label: t`Note for quick capture`, hint: t`Leave empty to use the daily note.`, type: 'text', placeholder: t`Daily note` },
      { key: 'captureTime', advanced: true, label: t`Add the time`, type: 'toggle' },
    ] },
    { title: t`Scratchpad`, note: t`One page for what has no place yet. It opens above everything else, and any part of it can become a task or a note.`, items: [
      { key: 'scratchNote', advanced: true, label: t`Note for the scratchpad`, type: 'text', placeholder: 'Scratchpad' },
    ] },
    { title: t`Runbooks`, area: 'runbooks', note: t`A note with steps and the tag #runbook. Each time you start it, you get a new note with a log of what was done when.`, items: [
      { key: 'runFolder', label: t`Folder for runs`, type: 'text', placeholder: t`Top folder` },
    ] },
    { title: t`Notes that get old`, area: 'upkeep', note: t`Topaz reminds you to look at your documentation again. The day of the last check is the property “checked” in the note, and “check-every”, such as “3 months”, sets another time for one note.`, items: [
      { key: 'checkMonths', label: t`Check them after`, type: 'select', options: [['0', t`Never`], ['3', t`3 months`], ['6', t`6 months`], ['12', t`1 year`]] },
      { key: 'checkTags', label: t`Notes with these tags`, hint: t`Separate several with commas.`, type: 'text', placeholder: 'runbook, server', when: s => s.checkMonths !== '0' },
    ] },
    { title: t`Expiry dates`, area: 'upkeep', note: t`For certificates, domains, licences and contracts: write the property “expires” into a note, such as 2027-03-01. Topaz lists what runs out next and reminds you. “notice”, such as “3 months”, sets another time for one note, for example to cancel a contract.`, items: [
      { key: 'expiryDays', label: t`Warn me`, type: 'select', options: [['7', t`7 days before`], ['14', t`14 days before`], ['30', t`30 days before`], ['60', t`60 days before`], ['90', t`90 days before`]] },
    ] },
    { title: t`Saved web pages`, items: [
      { key: 'clipFolder', advanced: true, label: t`Folder for saved web pages`, type: 'text', placeholder: t`Top folder` },
    ] },
    { title: t`Photos`, items: [
      { key: 'photoSize', advanced: true, label: t`Size of photos you add to notes`, hint: t`A photo of a phone often has 5 MB and more. Files that you drag into the sidebar always stay as they are.`, type: 'select', options: [['1600', t`Small (1600 pixels)`], ['2560', t`Good to read (2560 pixels)`], ['3840', t`Large (3840 pixels)`], ['off', t`Original`]] },
    ] },
    { title: t`Daily notes, templates and files`, note: t`Topaz follows the settings of Obsidian in your vault, unless you set your own here. It never changes those of Obsidian.`, items: [
      { key: 'ownFolders', label: t`Use my own settings`, type: 'toggle' },
      { key: 'dailyFolder', label: t`Folder for daily notes`, type: 'text', placeholder: t`Top folder`, when: own },
      { key: 'dailyFormat', label: t`Name of daily notes`, hint: t`Date format as in Obsidian, for example YYYY/MM-MMMM/YYYY-MM-DD.`, type: 'text', placeholder: 'YYYY-MM-DD', when: own },
      { key: 'dailyTemplate', label: t`Template for daily notes`, type: 'text', placeholder: t`None`, when: own },
      { key: 'templateFolder', label: t`Folder of templates`, type: 'text', placeholder: 'Templates', when: own },
      { key: 'attachmentFolder', label: t`Folder for images and files`, hint: t`Start with ./ for a folder next to the note.`, type: 'text', placeholder: t`Top folder`, when: own },
    ] },
  ] },
  { id: 'calendar', title: t`Calendar and tasks`, groups: [
    { title: t`Calendar`, items: [
      { key: 'weekStart', label: t`First day of the week`, type: 'select', options: [['auto', t`As in your region`], ['monday', t`Monday`], ['sunday', t`Sunday`], ['saturday', t`Saturday`]] },
      { key: 'timeFormat', label: t`Time`, type: 'select', options: [['auto', t`As in your region`], ['24', t`24 hours`], ['12', t`12 hours`]] },
      { key: 'weekNumbers', label: t`Week numbers`, type: 'toggle' },
      { key: 'calendarTasks', label: t`Show tasks in the calendar`, type: 'toggle' },
      { key: 'eventLength', advanced: true, label: t`Length of new events`, type: 'select', options: [['15', t`15 minutes`], ['30', t`30 minutes`], ['45', t`45 minutes`], ['60', t`1 hour`], ['90', t`1½ hours`], ['120', t`2 hours`]] },
      { key: 'tomorrowFrom', advanced: true, label: t`Show tomorrow on the home page from`, hint: t`Once the last event of today is over.`, type: 'select', options: [['off', t`Never`], ...TIMES.filter(([time]) => time >= '12:00')] },
    ] },
    { title: t`Free times`, note: t`Topaz looks here for time for your tasks, and for the answer to “When am I free?”.`, items: [
      { key: 'freeFrom', label: t`Free times from`, type: 'select', options: TIMES },
      { key: 'freeTo', label: t`until`, type: 'select', options: TIMES },
      { key: 'freeWeekend', label: t`Also on Saturday and Sunday`, type: 'toggle' },
    ] },
    { title: t`Notes for lessons`, area: 'learn', note: t`At each event, the button with the pencil creates a note with the subject and the date, and a link to the one before. A template can use {{subject}}, {{date}}, {{place}}, {{previous}} and {{about}}.`, items: [
      { key: 'lessonFolder', label: t`Folder for these notes`, hint: t`Each subject gets its own folder in it.`, type: 'text', placeholder: t`Top folder` },
      { key: 'lessonTemplate', label: t`Template for these notes`, type: 'text', placeholder: t`None` },
      { key: 'noNotesFor', label: t`Subjects that need no notes`, hint: t`Learn lists the lessons of the last two weeks without notes. These are left out. Separate several with commas.`, type: 'text', placeholder: t`Sport, Lunch` },
    ] },
    { title: t`Notes for meetings`, area: 'meetings', note: t`An event with guests is a meeting. Its note also has the participants, an agenda, decisions and tasks. A template can use {{participants}} and {{tasks}} as well.`, items: [
      { key: 'meetingFolder', label: t`Folder for notes of meetings`, hint: t`Each meeting that repeats gets its own folder in it.`, type: 'text', placeholder: t`Top folder` },
      { key: 'meetingTemplate', label: t`Template for notes of meetings`, type: 'text', placeholder: t`None` },
      { key: 'carryTasks', label: t`Take open tasks along to the next meeting`, hint: t`In the old note they are crossed out, with a link to the new one.`, type: 'toggle' },
    ] },
    { title: t`Weekly review`, items: [
      { key: 'reviewDay', label: t`Day of the review`, hint: t`On this day the home page offers it, and a reminder comes in the evening.`, type: 'select', options: [['off', t`None`], ['friday', t`Friday`], ['saturday', t`Saturday`], ['sunday', t`Sunday`]] },
      { key: 'reviewFolder', advanced: true, label: t`Folder for reviews`, type: 'text', placeholder: t`Top folder` },
    ] },
    { title: t`Tasks`, items: [
      { key: 'doneDate', advanced: true, label: t`Add the date when a task is done`, type: 'select', options: [['auto', t`If the task has dates`], ['always', t`Always`], ['never', t`Never`]] },
      { key: 'myNames', label: t`Your name in notes of meetings`, hint: t`Tasks with the names of others are listed under “Waiting for others”, and yours stay with your own. Separate several names with commas. The tag #waiting marks other tasks that you wait for.`, type: 'text', placeholder: t`Sam, Sam Example` },
      { key: 'undatedTasks', label: t`Show tasks without a date`, type: 'toggle' },
      { key: 'boardTasks', advanced: true, label: t`Show cards of Kanban boards as tasks`, type: 'toggle' },
      { key: 'ignoreTaskFolders', advanced: true, label: t`Folders to leave out`, hint: t`Separate several with commas. The folder of templates is always left out.`, type: 'text', placeholder: t`Archive, Recipes` },
    ] },
  ] },
  { id: 'cards', title: t`Flashcards`, groups: [
    { title: t`Reviewing`, area: 'cards', items: [
      { key: 'newCards', label: t`New cards per session`, type: 'select', options: [['all', t`All`], ['5', '5'], ['10', '10'], ['20', '20'], ['50', '50']] },
      { key: 'dueOrder', advanced: true, label: t`Order of due cards`, type: 'select', options: [['random', t`Random`], ['oldest', t`Longest overdue first`]] },
      { key: 'shuffleNew', advanced: true, label: t`Shuffle new cards`, type: 'toggle' },
      { key: 'cardSchedule', advanced: true, label: t`Calculation of intervals`, hint: t`FSRS is newer and needs fewer reviews for the same result. Each card changes over at its next answer, and its schedule so far counts. If you also review in Obsidian, choose FSRS in the plugin too. It needs version 1.15.4 or newer; older ones cannot read these schedules.`, type: 'select', options: [['plugin', t`As in the Obsidian plugin`], ['fsrs', 'FSRS']] },
      { key: 'showIntervals', label: t`Show the next interval on the buttons`, type: 'toggle' },
      { key: 'typeAnswers', label: t`Type the answers`, hint: t`Shows what differs from the answer on the card. You still rate it yourself.`, type: 'toggle' },
      { key: 'cardSize', label: t`Text size of cards`, type: 'range', min: 15, max: 32, unit: 'px', device: true },
    ] },
    { title: t`How cards are written`, area: ['cards', 'learn'], note: t`An empty field means: as in the Obsidian plugin Spaced Repetition, or as in the grey example. If you also review in Obsidian, change it only there, so that both agree. Cards that are already written another way are no longer found.`, items: [
      { key: 'cardTags', advanced: true, label: t`Tags of notes with cards`, hint: t`Separate several with commas.`, type: 'text', placeholder: '#flashcards' },
      { key: 'cardInline', advanced: true, label: t`Between question and answer`, type: 'text', placeholder: '::' },
      { key: 'cardInlineBoth', advanced: true, label: t`Between them, if asked both ways`, type: 'text', placeholder: ':::' },
      { key: 'cardLines', advanced: true, label: t`On a line of its own, between longer texts`, type: 'text', placeholder: '?' },
      { key: 'cardLinesBoth', advanced: true, label: t`On a line of its own, if asked both ways`, type: 'text', placeholder: '??' },
      { key: 'cardFolders', advanced: true, label: t`Folders are decks`, hint: t`Every note then counts, also without the tag.`, type: 'select', options: [['auto', t`Default`], ['on', t`Yes`], ['off', t`No`]] },
      { key: 'cardBury', advanced: true, label: t`Only one card of a question per session`, hint: t`For questions that are asked both ways or have several gaps.`, type: 'select', options: [['auto', t`Default`], ['on', t`Yes`], ['off', t`No`]] },
      { key: 'cardLeaveOut', advanced: true, label: t`Folders without cards`, hint: t`Separate several with commas.`, type: 'text', placeholder: t`Archive, Recipes` },
      { key: 'cardReviewTags', advanced: true, area: 'learn', label: t`Tags of notes to read again`, hint: t`Separate several with commas.`, type: 'text', placeholder: '#review' },
    ] },
    { title: t`Daily goal`, area: ['cards', 'learn'], note: t`The home page shows how far you are. It also counts as reached when no cards are left.`, items: [
      { key: 'goalKind', label: t`Goal for each day`, type: 'select', options: [['off', t`None`], ['cards', t`A number of cards`], ['minutes', t`A number of minutes`]] },
      { key: 'goalCards', label: t`Cards per day`, type: 'select', options: numbers(['5', '10', '20', '30', '50', '75', '100', '150', '200']), when: s => s.goalKind === 'cards' },
      { key: 'goalMinutes', label: t`Minutes per day`, hint: t`Counts the focus timer and the time you spend on flashcards.`, type: 'select', options: numbers(['5', '10', '15', '20', '30', '45', '60', '90', '120']), when: s => s.goalKind === 'minutes' },
    ] },
    { title: t`Your week`, area: 'learn', note: t`Learn spreads due cards, exams and notes to read again over your free time. It leaves out your events, and the days on which you want no reminders.`, items: [
      { key: 'studyFrom', label: t`Monday to Friday from`, type: 'select', options: TIMES },
      { key: 'studyTo', label: t`until`, type: 'select', options: TIMES },
      { key: 'studyWeekendFrom', label: t`Saturday and Sunday from`, type: 'select', options: TIMES },
      { key: 'studyWeekendTo', label: t`until`, type: 'select', options: TIMES },
      { key: 'studyMinutes', label: t`At most each day`, type: 'select', options: ['15', '30', '45', '60', '90', '120', '180'].map(n => [n, `${n} min`]) },
    ] },
  ] },
  { id: 'reminders', title: t`Reminders`, groups: [
    { title: t`When`, items: [
      { key: 'remindTime', label: t`Overview of the day`, hint: t`Comes only if there is something to do.`, type: 'select', options: [['off', t`Never`], ...TIMES] },
      { key: 'remindEvening', label: t`Once more in the evening`, hint: t`Comes only if flashcards are still due, or to repeat the lessons of the day.`, type: 'select', options: [['off', t`Never`], ...TIMES] },
      { key: 'remindFocus', label: t`When the focus timer is over`, type: 'toggle' },
      { key: 'remindExpiry', area: 'upkeep', label: t`When something runs out`, hint: t`At the time you set, a week before, the day before, and on the day itself.`, type: 'toggle' },
      { key: 'remindBackup', advanced: true, label: t`If there was no good backup for two days`, type: 'toggle' },
    ] },
    { title: t`What the overview tells`, items: [
      { key: 'remindCards', area: ['cards', 'learn'], label: t`Flashcards and notes to read again`, type: 'toggle' },
      { key: 'remindExams', area: 'learn', label: t`Exams`, type: 'toggle' },
      { key: 'remindTasks', label: t`Tasks`, type: 'toggle' },
      { key: 'remindEvents', label: t`The first event of the day`, type: 'toggle' },
    ] },
    { title: t`What the evening asks for`, area: 'learn', items: [
      { key: 'remindLessons', label: t`Repeat the lessons of the day`, hint: t`If you wrote notes for them.`, type: 'toggle' },
    ] },
    { title: t`Quiet times`, note: t`No reminders come in these times. Only the focus timer always rings, and events at night are still announced.`, items: [
      { key: 'quietFrom', label: t`Quiet at night from`, type: 'select', options: [['off', t`Never`], ...TIMES.filter(([time]) => time >= '18:00')] },
      { key: 'quietTo', label: t`until`, type: 'select', options: TIMES.filter(([time]) => time <= '12:00'), when: s => s.quietFrom !== 'off' },
      { key: 'quietDays', label: t`Quiet days`, type: 'select', options: [['none', t`None`], ['sunday', t`Sunday`], ['weekend', t`Saturday and Sunday`]] },
    ] },
  ] },
  { id: 'ai', title: t`AI`, groups: [
    { title: t`Answers`, note: t`Changes apply to new chats.`, items: [
      { key: 'aiLength', label: t`Length`, type: 'select', options: [['short', t`Short`], ['normal', t`Normal`], ['detailed', t`Detailed`]] },
      { key: 'aiLanguage', label: t`Language`, type: 'text', placeholder: t`Same as your question` },
      { key: 'aiEffort', advanced: true, label: t`Thoroughness`, hint: t`Higher is slower and costs more. Current Claude models and Gemini use this.`, type: 'select', options: [['low', t`Low`], ['medium', t`Medium`], ['high', t`High`]] },
      { key: 'aiInstructions', label: t`Your own instructions`, type: 'long', placeholder: t`For example: I study biology. Explain with examples from plants.` },
      { key: 'aiContext', advanced: true, label: t`Tell the chat which note is open`, hint: t`Sends the name of the open note and the text you selected with each message.`, type: 'toggle' },
      { key: 'aiHideSecrets', label: t`Hide passwords and keys from the AI`, hint: t`Blacks out what looks like a password, key or token in your notes. It cannot find everything.`, type: 'toggle' },
    ] },
    { title: t`Chats`, items: [
      { key: 'aiKeepChats', label: t`Keep the last 30 chats`, hint: t`They contain text of your notes, so they are deleted when you turn this off or log out.`, type: 'toggle', device: true },
    ] },
    { title: t`Talking`, note: t`Your browser turns speech into text. Chrome sends the recording to Google for that, Safari may send it to Apple. Topaz never stores it.`, items: [
      { key: 'voiceLang', label: t`Language you speak`, type: 'select', options: [['auto', t`Same as the browser`], ['en-US', 'English (US)'], ['en-GB', 'English (UK)'], ['de-DE', 'Deutsch'], ['de-CH', 'Deutsch (Schweiz)'], ['fr-FR', 'Français'], ['es-ES', 'Español'], ['it-IT', 'Italiano'], ['pt-PT', 'Português'], ['pt-BR', 'Português (Brasil)'], ['nl-NL', 'Nederlands'], ['pl-PL', 'Polski'], ['sv-SE', 'Svenska'], ['tr-TR', 'Türkçe'], ['ja-JP', '日本語']] },
      { key: 'voiceAnswers', label: t`Read answers aloud`, hint: t`If off, you talk and read the answers.`, type: 'toggle' },
    ] },
  ] },
  { id: 'connect', title: t`Connections`, groups: [
    { title: t`Grammar and style`, note: t`Topaz underlines mistakes in German, English and other languages while you write. It needs a LanguageTool server of your own, so your notes stay with you. Code, addresses and what looks like a password are never sent there.`, items: [
      { key: 'grammarUrl', label: t`Address of LanguageTool`, hint: t`As the server of Topaz reaches it.`, type: 'text', placeholder: 'http://languagetool:8010' },
      { key: 'grammar', label: t`Check while writing`, type: 'toggle', when: s => s.grammarUrl.trim() !== '' },
      { key: 'grammarGerman', label: t`German of`, type: 'select', options: [['de-CH', t`Switzerland`], ['de-DE', t`Germany`], ['de-AT', t`Austria`]], when: s => s.grammarUrl.trim() !== '' },
      { key: 'grammarEnglish', label: t`English of`, type: 'select', options: [['en-GB', t`Great Britain`], ['en-US', t`the United States`], ['en-AU', t`Australia`], ['en-CA', t`Canada`]], when: s => s.grammarUrl.trim() !== '' },
      { key: 'grammarPicky', label: t`Be strict`, hint: t`Also comments on style, for formal texts.`, type: 'toggle', when: s => s.grammarUrl.trim() !== '' },
    ] },
    { title: 'Nextcloud', note: t`Word, Excel and PowerPoint files open in Nextcloud to change them, for example with OnlyOffice.`, items: [
      { key: 'nextcloudUrl', advanced: true, label: t`Address of Nextcloud in the browser`, hint: t`Only needed if the server of Topaz reaches Nextcloud by another address than you do.`, type: 'text', placeholder: 'https://cloud.example.com' },
    ] },
    { title: t`Mail`, area: 'mail', items: [
      { key: 'mailFolder', label: t`Folder for mails`, hint: t`Notes made from mails go here. You connect a mailbox further below.`, type: 'text', placeholder: 'Mail' },
    ] },
  ] },
  { id: 'plugins', title: t`Extensions`, area: 'tools', groups: [] },
  { id: 'sync', title: t`Sync`, groups: [
    { title: t`Updates`, items: [
      { key: 'pollSeconds', advanced: true, label: t`Look for changes`, type: 'select', options: [['15', t`Every 15 seconds`], ['30', t`Every 30 seconds`], ['60', t`Every minute`], ['300', t`Every 5 minutes`]], device: true },
    ] },
    { title: t`Version history`, note: t`Before you change or delete a note, its old text is kept, encrypted, on the server of Topaz.`, items: [
      { key: 'versionDays', label: t`Keep old versions`, hint: t`A shorter time removes older versions at once.`, type: 'select', options: [['30', t`30 days`], ['90', t`90 days`], ['365', t`1 year`], ['off', t`Never`]] },
    ] },
    ...(phoneApp ? [] : [{ title: t`Nightly backup`, note: t`Each night the server of Topaz copies your notes, accounts and settings, and reads the copy back to be sure that it works.`, items: [
      { key: 'backup', label: t`What to copy`, type: 'select', options: [['all', t`Notes and all other files`], ['notes', t`Only notes`], ['off', t`Nothing`]] },
    ] } satisfies Group]),
  ] },
  { id: 'keys', title: t`Shortcuts`, groups: [] },
  { id: 'account', title: t`Account`, groups: [] },
]
/** The sections for these settings, with what is rarely needed apart. Plugins that are there keep running, so their section stays too. */
export function sectionsFor(s: Settings, hasPlugins = false): (Section & { more: Group[] })[] {
  const part = (x: Section, advanced: boolean) => x.groups.filter(g => anyOn(s, g.area)).map(g => ({ ...g, items: g.items.filter(i => !!i.advanced === advanced && anyOn(s, i.area) && (!i.when || i.when(s))) })).filter(g => g.items.length)
  return SECTIONS.filter(x => anyOn(s, x.area) || (x.id === 'plugins' && hasPlugins)).map(x => ({ ...x, groups: part(x, false), more: part(x, true) })).filter(x => x.id !== 'cards' || x.groups.length)
}
/** What the simple mode shows. The rest is behind “Show more settings”. */
const FEW = new Set<Key>(['language', 'theme', 'accent', 'uiSize', 'textSize', 'spellcheck', 'weekStart', 'newCards', 'cardSize', 'goalKind', 'goalCards', 'goalMinutes', 'remindTime', 'remindCards', 'remindEvents'])
const ALONE: SectionId[] = ['areas', 'calendar', 'account', ...(phoneApp ? ['sync' as const] : [])]
export const fewSections = (all: ReturnType<typeof sectionsFor>) => all.map(x => ({ ...x, more: [], groups: x.groups.map(g => ({ ...g, items: g.items.filter(i => FEW.has(i.key)) })).filter(g => g.items.length) })).filter(x => x.groups.length || ALONE.includes(x.id))
export const ITEMS = SECTIONS.flatMap(s => s.groups.flatMap(g => g.items))
export const DEVICE_KEYS = new Set<string>(ITEMS.filter(i => i.device).map(i => i.key))
const byKey = new Map(ITEMS.map(i => [i.key as string, i]))

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
/** Takes over what is valid. Another version of Topaz may have stored something else. */
export function clean(raw: unknown): Partial<Settings> {
  const out: Record<string, unknown> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [key, fallback] of Object.entries(DEFAULTS)) {
    const v = (raw as Record<string, unknown>)[key]
    const item = byKey.get(key)
    const ok = key === 'areasOff' || key === 'pins' || key === 'cardsStillRight' || key === 'lessonsDone' || key === 'grammarWords' || key === 'grammarOff' ? Array.isArray(v) && v.every(x => typeof x === 'string')
      : key === 'searches' ? Array.isArray(v) && v.every(isSavedSearch)
      : key === 'plans' ? Array.isArray(v) && v.every(isPlan)
      : key === 'holidays' ? Array.isArray(v) && v.every(isHoliday)
      : key === 'examStart' ? isExamStart(v)
      : key === 'eventReminders' ? isRecord(v) && Object.values(v).every(x => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 1440)
      : key === 'noteKinds' ? isRecord(v) && Object.values(v).every(x => x === 'lesson' || x === 'meeting')
      : key === 'display' ? isRecord(v) && Object.values(v).every(x => typeof x === 'boolean')
      : key === 'focusMinutes' ? ['15', '25', '45', '60', '90'].includes(v as string)
      : key === 'taskGroup' ? GROUPINGS.includes(v as Grouping)
      : key === 'graphColors' ? COLORINGS.includes(v as Coloring)
      : key === 'taskOrder' ? ORDERS.includes(v as Order)
      : key === 'keys' ? isRecord(v) && Object.values(v).every(x => typeof x === 'string')
      // Whether the plugin is there is not known yet at this point.
      : key === 'theme' && typeof v === 'string' && v.startsWith('plugin:') ? /^plugin:[a-z0-9-]{1,40}:[a-z0-9-]{1,40}$/.test(v)
      : key === 'accent' ? typeof v === 'string' && Object.hasOwn(ACCENTS, v)
      : item?.type === 'select' ? item.options.some(([x]) => x === v)
      : item?.type === 'range' ? typeof v === 'number' && v >= item.min && v <= item.max
      : typeof v === typeof fallback
    if (ok) out[key] = v
  }
  return out
}

/** Named after minerals. The first color is for light, the second for dark backgrounds. */
export const ACCENTS: Record<Settings['accent'], [name: string, light: string, dark: string]> = {
  malachite: [t`Malachite`, '#12695a', '#6ccab5'], lapis: [t`Lapis`, '#2a50a8', '#98b6f8'], amethyst: [t`Amethyst`, '#6a3ea6', '#c6a8f4'],
  garnet: [t`Garnet`, '#9b2743', '#f39aad'], amber: [t`Amber`, '#875000', '#ecb65f'], slate: [t`Slate`, '#47535d', '#b7c5cf'],
}
/** The accent of the website. Its backgrounds and shapes are in styles.css. */
export const SAPPHIRE = ['#3044e4', '#98a7ff'] as const
