/**
 * Flashcards that may no longer be right, because the note around them says something else than when they were written.
 * The versions that the server keeps say what that was. Whether a change is about a card shows in the words they share.
 */
import { allLines } from '../ai/diff.ts'
import { keyOf } from '../meaning.ts'
import { fold } from '../search.ts'
import { parseNote, type Question } from './parse.ts'
import type { CardSettings } from './settings.ts'

export interface Change { before: string[]; after: string[] }
export interface Outdated extends Change { q: Question; /** The same as long as the note says the same. */ key: string }

const COMMON = new Set(('about after also because been before between both could does done down each else even from give given have here into just like made make many more most much must need only other over same should some such than that their them then there these they this those through time under until used uses very were what when where which while will with without would your ' +
  'aber alle allem allen aller alles auch auf bei beim bis braucht dabei damit dann darf dass dazu dein deine denn der die dies diese diesem diesen dieser dieses doch durch eine einem einen einer eines etwas fuer hat haben hier ihre immer jede jeder jedes kann keine konnen macht mehr mit muss nach nicht noch nur oder ohne schon sehr sein seine sich sind soll sonst ueber uber und unter viel vom von vor war warum was welche welcher welches wenn wer werden wie wird wurde zum zur zwischen').split(' '))
const NOT = /^(not|no|never|none|cannot|nicht|kein\p{L}*|nie|niemals)$/u

/** Words that tell something: long ones, names in capitals and numbers. */
export function tellingWords(s: string): Set<string> {
  const out = new Set<string>()
  for (const [w] of s.matchAll(/[\p{L}\p{N}](?:[\p{L}\p{N}]|[.:/_-](?=[\p{L}\p{N}]))*/gu)) {
    const f = fold(w)
    if (/\d/.test(w) || (/^\p{Lu}{2,}$/u.test(w)) || (f.length >= 4 && !COMMON.has(f))) out.add(f)
  }
  return out
}
/** A corrected spelling changes nothing about the facts. */
function almost(a: string, b: string): boolean {
  if (/\d/.test(a + b) || Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false
  let from = 0
  while (from < a.length && a[from] === b[from]) from++
  const [x, y] = [a.slice(from), b.slice(from)]
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2))
}

/** The sentences of a note without its flashcards, properties and schedules. */
function sentences(path: string, text: string, s: CardSettings): string[] {
  let rest = ''
  let at = /^---\r?\n[\s\S]*?\n---[ \t]*(?:\r?\n|$)/.exec(text)?.[0].length ?? 0
  for (const q of parseNote(path, text, s)) if (q.from >= at) { rest += text.slice(at, q.from) + '\n'; at = q.to }
  return (rest + text.slice(at)).replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n|(?<=[.!?;]["')\]]?)\s+(?=\S)/).map(l => l.trim()).filter(l => /[\p{L}\p{N}]/u.test(l))
}
/** Bold text, links to the same and another list sign are no change. */
const essence = (l: string) => fold(l.replace(/\[\[(?:[^\]|]*\|)?([^\]|]*)\]\]/g, '$1')).replace(/[^\p{L}\p{N}.,:/%+=<>-]+/gu, ' ').replace(/[.,:]+(?=\s|$)/g, '').replace(/^[-+\s]+/, '').trim()

export interface Compared { hunks: (Change & { oldWords: Set<string>; lost: Set<string>; not: boolean })[] }
/** What a note said before and says now, piece by piece. New text alone makes no card wrong. */
export function compareNote(path: string, before: string, now: string, s: CardSettings): Compared {
  // Most notes, and splitting them all into sentences takes a while.
  if (before === now) return { hunks: [] }
  const [a, b] = [sentences(path, before, s), sentences(path, now, s)]
  const [there, was] = [new Set(b.map(essence)), new Set(a.map(essence))]
  const hunks: Compared['hunks'] = []
  let open: Change | null = null
  const close = () => {
    if (!open) return
    // Text that only moved is still in the note.
    const change = { before: open.before.filter(l => !there.has(essence(l))), after: open.after.filter(l => !was.has(essence(l))) }
    open = null
    if (!change.before.length) return
    const [oldWords, newWords] = [tellingWords(change.before.join('\n')), tellingWords(change.after.join('\n'))]
    const lost = new Set([...oldWords].filter(w => !newWords.has(w) && ![...newWords].some(n => almost(w, n))))
    const nots = (ls: string[]) => ls.join(' ').toLowerCase().split(/[^\p{L}]+/u).filter(w => NOT.test(w)).length
    const not = nots(change.before) !== nots(change.after)
    const added = [...newWords].some(w => !oldWords.has(w) && ![...oldWords].some(o => almost(w, o)))
    if (lost.size || not || added || !change.after.length) hunks.push({ ...change, oldWords, lost, not })
  }
  for (const l of allLines(a.join('\n'), b.join('\n'), essence)) {
    if (l.kind === 'same') close()
    else { open ??= { before: [], after: [] }; open[l.kind === 'old' ? 'before' : 'after'].push(l.text) }
  }
  close()
  return { hunks }
}
/** The changes that are about this card. Null if there is none. */
export function changeFor(q: Question, { hunks }: Compared): Change | null {
  const words = new Set(q.cards.flatMap(c => [...tellingWords(`${c.front}\n${c.back}`.replace(/[\uE000-\uE003]/g, ' '))]))
  if (!words.size) return null
  const mine = hunks.filter(h => {
    const shared = [...words].filter(w => h.oldWords.has(w))
    if (!shared.length) return false
    // Something the card says is gone from the text, or the text is about the same as the card.
    if (shared.some(w => h.lost.has(w)) && (shared.length >= 2 || words.size <= 2)) return true
    return shared.length >= 2 && (h.not || shared.length / words.size >= 0.6)
  })
  return mine.length ? { before: mine.flatMap(h => h.before), after: mine.flatMap(h => h.after) } : null
}
export const outdatedKey = (q: Question, c: Change) => keyOf([q.key, ...(c.after.length ? c.after : ['', ...c.before])].join('\n'))
/** The user has looked at a card. The list only holds the last ones, because the older versions of a note go away in time as well. */
export const stillRight = (list: string[], key: string) => [...list.filter(k => k !== key), key].slice(-300)
