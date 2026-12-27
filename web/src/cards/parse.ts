/**
 * Finds flashcards in notes by the rules of the Obsidian Spaced Repetition plugin, and writes
 * schedules back into its <!--SR:...--> comments.
 * Parsing rules adapted from https://github.com/st3v3nmw/obsidian-spaced-repetition, MIT License,
 * Copyright (c) 2021 - 2024 Stephen Mwangi.
 */
import { ClozeCrafter } from 'clozecraft'
import { folderOf } from '../links.ts'
import { frontmatterLines, frontmatterTags, inlineTags } from '../meta.ts'
import { maskMath, splitMath } from './math.ts'
import type { Schedule } from './schedule.ts'
import type { CardSettings } from './settings.ts'

export type QuestionType = 'basic' | 'reversed' | 'multi' | 'multi-reversed' | 'cloze'
export interface Card {
  front: string
  back: string
  /** Null for a new card. */
  schedule: Schedule | null
  /** Suspended, or scheduled in a way Topaz does not know. Such cards are never touched. */
  locked: 'suspended' | 'unknown' | null
}
export interface Question {
  path: string
  type: QuestionType
  /** Exact place in the note. */
  from: number
  to: number
  /** Question text without schedule. With `nth` it finds the question again after the note changed. */
  key: string
  nth: number
  decks: string[]
  headings: string[]
  cards: Card[]
}

/** Marks clozes in card text. The Markdown renderer turns them into styled spans. */
export const CLOZE = { ask: '\uE000', answer: '\uE001', hidden: '\uE002', end: '\uE003' }
const clozeFormat = {
  asking: (_?: string, hint?: string) => `${CLOZE.ask}[${hint || '...'}]${CLOZE.end}`,
  showingAnswer: (answer: string) => `${CLOZE.answer}${answer}${CLOZE.end}`,
  hiding: (_?: string, hint?: string) => `${CLOZE.hidden}[${hint || '...'}]${CLOZE.end}`,
}

const COMMENT = /<!--SR:(.+?)-->/
const CALLOUT = '> [!sr|card-metadata]'
const NEW_DATE = '2000-01-01'
/** The plugin's cloze macro inside formulas. Topaz cannot show these cards yet, so it leaves them alone. */
const MATH_CLOZE = /\\cloze\s*[[{]/

const crafters = new Map<string, ClozeCrafter>()
function crafter(s: CardSettings): ClozeCrafter {
  const key = s.clozePatterns.join('\n')
  let c = crafters.get(key)
  if (!c) crafters.set(key, (c = new ClozeCrafter(s.clozePatterns)))
  return c
}

interface Raw { type: QuestionType; text: string; first: number; last: number }

function inInlineCode(line: string, marker: string, at: number) {
  const ticks = (s: string) => s.split('`').length - 1
  return ticks(line.slice(0, at)) % 2 === 1 && ticks(line.slice(at + marker.length)) % 2 === 1
}
const hasMarker = (line: string, marker: string) => {
  const at = marker ? line.indexOf(marker) : -1
  return at >= 0 && !inInlineCode(line, marker, at)
}

/** Lines must be without line breaks, and the frontmatter blanked out. */
export function findQuestions(lines: string[], s: CardSettings): Raw[] {
  const inline = ([[s.singleLineCardSeparator, 'basic'], [s.singleLineReversedCardSeparator, 'reversed']] as [string, QuestionType][])
    .sort((a, b) => b[0].length - a[0].length)
  const { textOnly } = splitMath(lines.join('\n'))
  const noMath = textOnly.split('\n')
  const out: Raw[] = []
  let text = ''
  let type: QuestionType | null = null
  let first = 0
  const finish = (last: number) => {
    if (!type) return
    if (type === 'multi' || type === 'multi-reversed') {
      const parts = text.split('\n')
      const sep = type === 'multi' ? s.multilineCardSeparator : s.multilineReversedCardSeparator
      const at = parts.findIndex(l => l.trim() === sep)
      if (parts.slice(at + 1).every(l => l.trim() === '')) return
    }
    out.push({ type, text: text.trimEnd(), first, last })
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const trimmed = line.trim()
    if (line.startsWith('<!--') && !line.startsWith('<!--SR:')) {
      while (i < lines.length && !lines[i]!.includes('-->')) i++
      if (!text) first = i + 1
      continue
    }
    const empty = trimmed === ''
    if ((empty && (!s.multilineCardEndMarker || type === null)) || (s.multilineCardEndMarker && trimmed === s.multilineCardEndMarker)) {
      finish(i - 1)
      type = null
      text = ''
      first = i + 1
      continue
    }
    if (text) text += '\n'
    text += line.trimEnd()
    if (type === null) type = inline.find(([marker]) => hasMarker(line, marker))?.[1] ?? null

    if (type === 'basic' || type === 'reversed') {
      text = line
      first = i
      if (lines[i + 1]?.startsWith('<!--SR:')) text += '\n' + lines[++i]!
      else if (lines[i + 1]?.startsWith(CALLOUT)) {
        while (i + 1 < lines.length) {
          text += '\n' + lines[++i]!
          if (lines[i]!.includes('<!--SR:')) break
        }
      }
      out.push({ type, text, first, last: i })
      type = null
      text = ''
    } else if (trimmed === s.multilineCardSeparator) {
      if (text.length > 1) type = 'multi'
    } else if (trimmed === s.multilineReversedCardSeparator) {
      if (text.length > 1) type = 'multi-reversed'
    } else if (line.startsWith('```') || line.startsWith('~~~')) {
      const close = /`+|~+/.exec(line)![0]
      while (i + 1 < lines.length && !lines[i + 1]!.startsWith(close)) text += '\n' + lines[++i]!
      text += '\n' + close
      i++
    } else if (type === null && (crafter(s).isClozeNote(noMath[i]!) || MATH_CLOZE.test(line))) type = 'cloze'
  }
  if (type && text) finish(lines.length - 1)
  return out
}

function expand(type: QuestionType, question: string, s: CardSettings): { front: string; back: string }[] {
  if (type === 'cloze') {
    const { text, restore } = maskMath(question)
    const note = crafter(s).createClozeNote(text)
    if (!note) return []
    return Array.from({ length: note.numCards }, (_, i) => ({
      front: restore(note.getCardFront(i, clozeFormat)), back: restore(note.getCardBack(i, clozeFormat)),
    }))
  }
  let front: string
  let back: string
  if (type === 'basic' || type === 'reversed') {
    const sep = type === 'basic' ? s.singleLineCardSeparator : s.singleLineReversedCardSeparator
    const at = question.indexOf(sep)
    front = question.slice(0, at)
    back = question.slice(at + sep.length)
  } else {
    const sep = type === 'multi' ? s.multilineCardSeparator : s.multilineReversedCardSeparator
    const lines = question.split('\n')
    const at = lines.findIndex(l => l.trim() === sep)
    front = lines.slice(0, at).join('\n')
    back = lines.slice(at + 1).join('\n')
  }
  front = front.trim()
  back = back.trim()
  return type.endsWith('reversed') ? [{ front, back }, { front: back, back: front }] : [{ front, back }]
}

const segments = (comment: string) => comment.split('!').map(x => x.trim()).filter(Boolean)

function readSegment(segment: string | undefined): Pick<Card, 'schedule' | 'locked'> {
  if (segment === undefined) return { schedule: null, locked: null }
  const suspended = segment.endsWith(',suspended')
  const m = /^(\d{4}-\d\d-\d\d),(\d+(?:\.\d+)?),(\d+)$/.exec(suspended ? segment.slice(0, -',suspended'.length) : segment)
  if (!m) return { schedule: null, locked: suspended ? 'suspended' : 'unknown' }
  return {
    schedule: m[1] === NEW_DATE ? null : { due: m[1]!, interval: Number(m[2]), ease: Number(m[3]) },
    locked: suspended ? 'suspended' : null,
  }
}

const withoutSchedule = (text: string) => text.split('\n').filter(l => !l.startsWith(CALLOUT)).join('\n')
  .replace(/(?:\n> |\s)?<!--SR:.+?-->/g, '').trimEnd()

// ---- Tags ----

export const tagMatches = (list: string[], tag: string) => list.some(t => tag === t || tag.startsWith(t + '/'))
const deckOf = (tag: string) => tag.replace('#', '').split('/').filter(Boolean).join('/')

/** The name of a deck as part of a tag. */
export const deckTag = (name: string) => name.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '') || 'deck'

/**
 * The deck of a note if folders are decks. Notes that were imported from Anki name their own deck in their tag.
 * Several of them can be in one folder, and each stays a deck of its own there.
 */
function folderDeck(path: string, folder: string, noteTags: string[]): string {
  const file = path.slice(folder.length + 1).replace(/\.md$/i, '')
  // A second note of the same deck has a number.
  const name = [file, file.replace(/ \d+$/, '')].find(n => noteTags.some(t => t.includes('/') && t.split('/').at(-1) === deckTag(n)))
  return !name || folder.split('/').at(-1) === name ? folder : `${folder}/${name}`
}

function globMatches(path: string, pattern: string): boolean {
  if (path.startsWith(pattern)) return true
  const re = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\/|\*\*|\*|\?/g, m => ({ '**/': '(?:.*/)?', '**': '.*', '*': '[^/]*', '?': '[^/]' })[m]!)
  return new RegExp(`^${re}$`).test(path)
}

/** A heading as the name of a deck. A "/" would start another subdeck, and so would "::" in Anki. */
const chapterName = (heading: string) => heading.replace(/\s+#+\s*$/, '').replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/\*\*|==|`/g, '').replaceAll('/', '\u2215').replace(/:{2,}/g, ':').trim()

/**
 * The headings of a note are subdecks of its deck, if cards are below two of them or more. Only the first level at which they
 * differ counts, so the title of the note is none. A bare #flashcards names no topic, and would mix the chapters of all notes.
 */
function addChapters(questions: Question[], s: CardSettings) {
  const byDeck = new Map<string, Question[]>()
  for (const q of questions) {
    const key = q.decks.join('\n')
    const list = byDeck.get(key)
    if (list) list.push(q)
    else byDeck.set(key, [q])
  }
  const bare = new Set(s.flashcardTags.map(deckOf))
  for (const list of byDeck.values()) {
    if (list[0]!.decks.some(d => bare.has(d))) continue
    const longest = Math.max(...list.map(q => q.headings.length))
    let level = 0
    while (level < longest && list.every(q => q.headings[level] === list[0]!.headings[level])) level++
    const names = list.map(q => chapterName(q.headings[level] ?? ''))
    if (new Set(names.filter(Boolean)).size < 2) continue
    list.forEach((q, i) => { if (names[i]) q.decks = q.decks.map(d => `${d}/${names[i]}`) })
  }
}

/** All questions of one note. Empty if the note has no flashcard tag. */
export function parseNote(path: string, text: string, s: CardSettings): Question[] {
  // Cheap check first: most notes have no flashcards.
  if (!s.convertFoldersToDecks && !s.flashcardTags.some(t => text.includes(t.replace('#', '')))) return []
  if (s.flashcardFoldersToIgnore.some(p => globMatches(path, p))) return []

  const starts = [0]
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1)
  const rawLines = text.split('\n')
  const lines = rawLines.map(l => (l.endsWith('\r') ? l.slice(0, -1) : l))
  if (lines[0]!.startsWith('\uFEFF')) lines[0] = lines[0]!.slice(1)
  const fm = frontmatterLines(lines)
  const fmTags = frontmatterTags(lines.slice(0, fm))
  for (let i = 0; i < fm; i++) lines[i] = ''

  const tags = inlineTags(lines)
  const allTags = [...fmTags, ...tags.map(t => t.tag)]
  if (allTags.some(t => tagMatches(s.flashcardTagsToIgnore, t))) return []
  const cardTags = tags.filter(t => tagMatches(s.flashcardTags, t.tag))
  const noteTags = fmTags.filter(t => tagMatches(s.flashcardTags, t))
  const folder = folderOf(path)
  if (s.convertFoldersToDecks ? !folder : !cardTags.length && !noteTags.length) return []

  const raws = findQuestions(lines, s)
  // Tags inside a question belong to that question only.
  const inQuestion = new Set(raws.flatMap(r => Array.from({ length: r.last - r.first + 1 }, (_, i) => r.first + i)))
  const sectionTags = cardTags.filter(t => !inQuestion.has(t.line))
  const seen = new Map<string, number>()
  const out: Question[] = []
  /** Those without a tag of their own. */
  const inChapters: Question[] = []
  for (const r of raws) {
    const key = withoutSchedule(r.text)
    let body = key.replace(/ \^[a-zA-Z0-9-]+$/, '')
    let decks: string[] = []
    const own = /^\s*(#[^\s#]+)/.exec(body)
    if (own) {
      body = body.trimStart().slice(own[1]!.length).trimStart()
      if (own[1]!.replace(/[#/]/g, '')) decks = [deckOf(own[1]!)]
    }
    const tagged = decks.length > 0
    if (s.convertFoldersToDecks) decks = [folderDeck(path, folder, noteTags)]
    else if (!decks.length) {
      const line = sectionTags.filter(t => t.line < r.first).at(-1)?.line
      const section = line === undefined ? noteTags : sectionTags.filter(t => t.line === line).map(t => t.tag)
      decks = [...new Set((section.length ? section : [(noteTags[0] ?? cardTags[0]!.tag)]).map(deckOf))]
    }
    const found = segments(COMMENT.exec(r.text)?.[1] ?? '')
    const nth = seen.get(key) ?? 0
    seen.set(key, nth + 1)
    const foreign = r.type === 'cloze' && MATH_CLOZE.test(body)
    out.push({
      path, type: r.type, key, nth, decks, headings: headingsAt(lines, r.first),
      from: starts[r.first]!, to: starts[r.last]! + lines[r.last]!.length + (r.last === 0 && text.startsWith('\uFEFF') ? 1 : 0),
      cards: expand(r.type, body, s).map((c, i) => ({ ...c, ...readSegment(found[i]), ...(foreign && { locked: 'unknown' as const }) })),
    })
    if (!tagged) inChapters.push(out.at(-1)!)
  }
  if (!s.convertFoldersToDecks) addChapters(inChapters, s)
  return out
}

function headingsAt(lines: string[], line: number): string[] {
  const out: string[] = []
  let level = 7
  for (let i = line - 1; i >= 0 && level > 1; i--) {
    const m = /^(#{1,6})\s+(.+)$/.exec(lines[i]!)
    if (m && m[1]!.length < level) { level = m[1]!.length; out.unshift(m[2]!) }
  }
  return out
}

export function noteEase(text: string): number | null {
  const m = /^---\r?\n[\s\S]*?^sr-ease:\s*(\d+)/m.exec(text)
  return m && text.startsWith('---') ? Number(m[1]) : null
}

/** A sentence with blanks, with all of them filled in. */
export function clozeText(question: string, s: CardSettings): string {
  const { text, restore } = maskMath(question)
  const answer = (a?: string) => a ?? ''
  const note = crafter(s).createClozeNote(text)
  return restore(note ? note.getCardBack(0, { asking: answer, showingAnswer: answer, hiding: answer }) : text)
}

/** Finds a question again in the current text of its note. */
export function locate(text: string, q: Pick<Question, 'path' | 'key' | 'nth'>, s: CardSettings): Question | null {
  return parseNote(q.path, text, s).find(x => x.key === q.key && x.nth === q.nth) ?? null
}

/** Puts the new schedule of one card into the note. Everything else stays exactly as it is. */
export function writeSchedule(text: string, q: Question, index: number, next: Schedule, s: CardSettings): string {
  const raw = text.slice(q.from, q.to)
  const all = segments(COMMENT.exec(raw)?.[1] ?? '')
  while (all.length < q.cards.length) all.push(`${NEW_DATE},1,${s.baseEase}`)
  all[index] = `${next.due},${next.interval},${next.ease}`
  const comment = `<!--SR:${all.map(x => '!' + x).join('')}-->`
  const put = (r: string) => text.slice(0, q.from) + r + text.slice(q.to)
  if (COMMENT.test(raw)) return put(raw.replace(COMMENT, () => comment))

  const nl = /\r\n/.test(text) ? '\r\n' : '\n'
  const body = raw.trimEnd()
  const afterCode = body.endsWith('```')
  if (s.useCalloutsForSchedulingComments) {
    const below = text.slice(q.to).split(/\r?\n/)[1]
    const gap = below?.trim() && !body.trimStart().startsWith('>') ? nl : ''
    return put(`${body}${nl}${CALLOUT} ${nl}> ${comment}${gap}`)
  }
  if (s.cardCommentOnSameLine && !afterCode) {
    const id = / \^[a-zA-Z0-9-]+$/.exec(body)
    return put(id ? `${body.slice(0, id.index)} ${comment}${id[0]}` : `${body} ${comment}`)
  }
  return put(`${body}${nl}${comment}`)
}
