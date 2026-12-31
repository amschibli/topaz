/** An old exam that is solved again: its tasks, the time, the answers and what the AI thinks of them. */
import type { PaperCheck } from '../api.ts'
import { appendCards, cardText } from '../cards/convert.ts'
import { deckTag } from '../cards/parse.ts'
import type { CardSettings } from '../cards/settings.ts'
import { onForget } from '../forget.ts'
import { t } from '../i18n.ts'

export interface Task { number: string; text: string; points: number; solution: string }
export interface Paper {
  title: string
  files: string[]
  /** Null if there is no limit. */
  minutes: number | null
  tasks: Task[]
  answers: string[]
  started: number | null
  /** When it was handed in. */
  ended: number | null
  /** One for each task, or null for those that nobody has assessed. */
  checks: (PaperCheck | null)[] | null
}

const PREFIX = 'topaz-paper:'
/** Also here, in case the device has no room. */
const running = new Map<string, Paper>()
onForget(() => running.clear())

/** Kept on this device, so that neither a look into a note nor a restart ends the exam. False if it is only kept until the app closes. */
export function setPaper(dbName: string, paper: Paper | null): boolean {
  if (!paper) { running.delete(dbName); localStorage.removeItem(PREFIX + dbName); return true }
  running.set(dbName, paper)
  try { localStorage.setItem(PREFIX + dbName, JSON.stringify(paper)); return true } catch { return false }
}
export function paperOf(dbName: string): Paper | null {
  const here = running.get(dbName)
  if (here) return here
  try {
    const p = JSON.parse(localStorage.getItem(PREFIX + dbName) ?? 'null') as Paper | null
    return p && Array.isArray(p.tasks) && p.tasks.length && Array.isArray(p.answers) && p.answers.length === p.tasks.length && Array.isArray(p.files) && (p.checks === null || Array.isArray(p.checks)) ? p : null
  } catch { return null }
}

/** Milliseconds, below 0 when the time is over. Null without a limit or before the start. */
export const timeLeft = (p: Paper, now = Date.now()) => (p.minutes === null || p.started === null ? null : p.started + p.minutes * 60_000 - now)
/** "1:05:09" or "5:09". */
export function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  const two = (n: number) => String(n).padStart(2, '0')
  const h = Math.floor(s / 3600)
  return `${h ? `${h}:${two(Math.floor(s / 60) % 60)}` : Math.floor(s / 60)}:${two(s % 60)}`
}
export const usedMinutes = (p: Paper) => (p.started === null || p.ended === null ? 0 : Math.max(1, Math.round((p.ended - p.started) / 60_000)))
export const again = (p: Paper): Paper => ({ ...p, answers: p.tasks.map(() => ''), started: null, ended: null, checks: null })
export const nameOfTask = (x: Task, i: number) => t`Task ${x.number || i + 1}`

const rounded = (n: number) => Math.round(n * 100) / 100
/** Only tasks that were assessed count. The others are `open`. */
export function scoreOf(p: Paper): { points: number; most: number; open: number } {
  const known = p.tasks.flatMap((x, i) => { const c = p.checks?.[i]; return c ? [{ got: c.points, most: x.points }] : [] })
  return { points: rounded(known.reduce((n, k) => n + k.got, 0)), most: rounded(known.reduce((n, k) => n + k.most, 0)), open: p.tasks.length - known.length }
}

const quote = (s: string) => s.trim().split(/\r?\n/).map(l => `> ${l}`.trimEnd()).join('\n')
/** Everything as a note, to compare with the next time. */
export function paperText(p: Paper, o: { about: string; files: string[] }): string {
  const parts = p.tasks.map((x, i) => {
    const c = p.checks?.[i]
    return [
      `## ${nameOfTask(x, i)} (${c ? t`${c.points} of ${x.points} points` : t`Not checked`})`,
      x.text,
      p.answers[i]!.trim() ? `**${t`My answer`}**\n\n${quote(p.answers[i]!)}` : `**${t`No answer`}**`,
      ...(c?.good ? [`**${t`Right`}:** ${c.good}`] : []),
      ...(c?.missing ? [`**${t`Missing`}:** ${c.missing}`] : []),
      ...(x.solution ? [`**${t`Solution`}**\n\n${quote(x.solution)}`] : []),
    ].join('\n\n')
  })
  return [`# ${titleOf(p)}`, `*${o.about}*`, ...(o.files.length ? [o.files.join(', ')] : []), ...parts].join('\n\n') + '\n'
}
export const titleOf = (p: Pick<Paper, 'title'>) => p.title.replace(/\s+/g, ' ').trim() || t`Old exam`

/** A note of its own for the cards. In the one with the answers, code such as "a::b" would become a card, too. */
export function cardsNote(path: string, title: string, link: string, cards: { front: string; back: string }[], s: CardSettings): string {
  const texts = cards.map(c => {
    const text = cardText('basic', c.front, c.back, [], s)
    if (text === null) throw new Error(t`This card cannot be saved as a flashcard: “${c.front || t`without a question`}”. Change or deselect it.`)
    return text
  })
  const tag = [s.flashcardTags[0]!, deckTag(title)].join('/')
  return appendCards(path, `# ${title.replaceAll(':', ' ').replace(/\s+/g, ' ')}\n\n${link}\n`, texts, { ...s, flashcardTags: [tag, ...s.flashcardTags] })
}
