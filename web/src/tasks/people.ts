/** Whose task it is. Minutes name a person in front of the text, as in "Ana: Ask for an offer", and the tag #waiting marks any other task that somebody else has to do. */
import { t } from '../i18n.ts'
import { plain } from './plain.ts'

export interface Person { name: string; /** Marked with the tag, so there is no doubt. */ tagged: boolean }
const TAG = /(?:^|\s)#(?:waiting|warten)(?:\/([\p{L}\p{N}_-]+))?(?![\p{L}\p{N}_/-])/iu
const PREFIX = /^@?([\p{L}][^:#\n]{0,79}?):\s+(?=\S)/u
const AND = /\s*[,&+/]\s*|\s+(?:and|und|et)\s+/iu
const words = (s: string) => (s.includes('@') ? s.slice(0, s.indexOf('@')) : s).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 1)
const within = (a: string[], b: string[]) => a.length > 0 && a.every(w => b.includes(w))

/** The full name of a participant that this is short for. */
function match(name: string, people: string[]): string | null {
  const found = people.filter(p => within(words(name), words(p)))
  // "Ana" may be two people. Then the name stays as it is written.
  return !found.length ? null : found.length === 1 && !found[0]!.includes('@') ? found[0]! : name.trim()
}
/** Null if nobody is named. `people` are those who took part in the meeting. */
export function personOf(text: string, people: string[]): Person | null {
  const tag = TAG.exec(text)
  const names = PREFIX.exec(plain(text))?.[1]?.split(AND).filter(Boolean) ?? []
  const known = names.map(n => match(n, people))
  if (known.length && known.every(n => n !== null)) return { name: known.join(', '), tagged: !!tag }
  if (!tag) return null
  return { name: tag[1] ? tag[1].replace(/[_-]+/g, ' ').trim() : names.length === 1 && words(names[0]!).length <= 3 ? names[0]!.trim() : '', tagged: true }
}
/** Your own names, as in the settings: "Sam, Sam Example". */
export const namesIn = (setting: string) => setting.split(',').map(n => n.trim()).filter(Boolean)
const SELF = ['me', 'myself', 'ich', 'moi']
/** Whether you are one of them. */
export const isMe = (name: string, me: string[]) => name.split(AND).some(n => { const w = words(n); return SELF.includes(n.trim().toLowerCase()) || me.some(m => within(w, words(m)) || within(words(m), w)) })

/** The text without the person and the tag, for a list where the name is above it. */
export const withoutPerson = (text: string, person: Person) => {
  const bare = plain(text).replace(TAG, ' ').replace(/\s+/g, ' ').trim()
  const m = PREFIX.exec(bare)
  return m && person.name && within(words(m[1]!.split(AND)[0]!), words(person.name)) ? bare.slice(m[0].length) : bare
}
/** What to write for a task of a person. Whoever is not a participant needs the tag, or it could be any word. */
export const tagFor = (who: string, people: string[], me: string) => (who.trim() && me.trim() && !isMe(who, namesIn(me)) && !who.split(AND).every(n => match(n, people) !== null) ? ` #${t`waiting`}` : '')

/** At most three names in one line. */
export const namesText = (names: string[]) => names.slice(0, 3).map(n => n || t`someone`).join(', ') + (names.length > 3 ? ', …' : '')
/** By person. The same person under a short and a full name comes together, if there is only one it can be. */
export function byPerson<T extends { who?: Person }>(tasks: T[]): { name: string; tasks: T[] }[] {
  const all = new Map<string, { name: string; tasks: T[] }>()
  const names = [...new Set(tasks.map(x => x.who!.name))]
  for (const x of tasks) {
    const own = words(x.who!.name)
    const longer = names.filter(n => words(n).length > own.length && within(own, words(n)))
    const name = longer.length === 1 ? longer[0]! : x.who!.name
    const key = name.toLowerCase()
    if (!all.has(key)) all.set(key, { name, tasks: [] })
    all.get(key)!.tasks.push(x)
  }
  // Those without a name come last.
  return [...all.values()].sort((a, b) => Number(!a.name) - Number(!b.name) || a.name.localeCompare(b.name))
}
