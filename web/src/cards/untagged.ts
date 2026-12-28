/** Notes that hold flashcards which never show up, because the tag for them is missing. */
import { frontmatterLines } from '../meta.ts'
import type { Note, Vault } from '../vault.ts'
import { parseNote } from './parse.ts'
import type { CardSettings } from './settings.ts'

export interface Untagged { path: string; count: number }

/** The note with the tag at the top, below its properties, so that it counts for all cards in it. */
export function withCardTag(text: string, s: CardSettings): string {
  const nl = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(/\r?\n/)
  const at = frontmatterLines(lines)
  return [...lines.slice(0, at), s.flashcardTags[0]!, '', ...lines.slice(at)].join(nl)
}

/** Addresses such as fe80::1 and properties such as "status:: done" look like cards as well. So one of them has to ask something. */
export function untaggedCards(path: string, text: string, s: CardSettings): number {
  if (s.convertFoldersToDecks || !text.includes('?')) return 0
  if (![s.singleLineCardSeparator, s.multilineCardSeparator].some(sep => sep && text.includes(sep))) return 0
  if (parseNote(path, text, s).length) return 0
  const found = parseNote(path, withCardTag(text, s), s)
  return found.some(q => q.type !== 'cloze' && /\?[*_\s]*$/.test(q.cards[0]?.front ?? '')) ? found.length : 0
}

/** Notes never change in place, so results can be kept per note object. */
let cache = new WeakMap<Note, number>()
let cachedFor: CardSettings | null = null
export function untaggedNotes(vault: Pick<Vault, 'notes'>, s: CardSettings): Untagged[] {
  if (cachedFor !== s) { cache = new WeakMap(); cachedFor = s }
  const out: Untagged[] = []
  for (const n of vault.notes.values()) {
    let count = cache.get(n)
    if (count === undefined) cache.set(n, (count = untaggedCards(n.path, n.text, s)))
    if (count) out.push({ path: n.path, count })
  }
  return out.sort((a, b) => a.path.localeCompare(b.path))
}
