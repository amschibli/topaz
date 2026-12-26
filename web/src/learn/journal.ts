/** What was learned and for how long. It is kept as lines in the daily notes, so it is also there in Obsidian and on every device. */
import { t } from '../i18n.ts'
import { dailyPath } from '../templates.ts'
import type { VaultSettings } from '../vaultSettings.ts'

export const learnedLine = (text: string) => { const [first, ...rest] = text.trim().split(/\r?\n/); return [`${first} #learned`, ...rest].join('\n') }
export const focusLine = (minutes: number, topic: string) => {
  // A tag or line break in the topic would confuse the reading below.
  topic = topic.replace(/[\s#]+/g, ' ').trim()
  return (topic ? t`Focus ${minutes} min: ${topic}` : t`Focus ${minutes} min`) + ' #focus'
}

export interface Day { day: string; path: string | null; minutes: number; topics: [topic: string, minutes: number][]; learned: string[] }
export function readDay(text: string): Pick<Day, 'minutes' | 'topics' | 'learned'> {
  const out: Pick<Day, 'minutes' | 'topics' | 'learned'> = { minutes: 0, topics: [], learned: [] }
  for (const line of text.split(/\r?\n/)) {
    const focus = /(\d{1,4}) min(?:: (.*?))? #focus(?![\w/-])/i.exec(line)
    if (focus) { out.minutes += Number(focus[1]); out.topics.push([focus[2] ?? '', Number(focus[1])]) }
    if (/(?:^|\s)#learned(?![\w/-])/.test(line)) {
      const what = line.replace(/^\s*(?:[-*+]|\d+\.)?\s*(?:\d\d:\d\d )?/, '').replace(/\s*#learned(?![\w/-])/, '').trim()
      if (what) out.learned.push(what)
    }
  }
  return out
}
/** The last days, the newest at the end. */
export function lastDays(notes: ReadonlyMap<string, { text: string }>, daily: VaultSettings['daily'], count: number, now = new Date()): Day[] {
  const paths = new Map([...notes.keys()].map(p => [p.toLowerCase(), p]))
  const days = Array.from({ length: count }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - count + 1 + i)
    const path = paths.get(dailyPath(daily, d).toLowerCase()) ?? null
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    return { day, path }
  })
  // A note for a whole week or month counts once, on its latest day.
  return days.map((d, i) => ({ ...d, ...readDay(d.path && d.path !== days[i + 1]?.path ? notes.get(d.path)!.text : '') }))
}
