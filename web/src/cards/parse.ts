/**
 * Finds flashcards in notes by the rules of the Obsidian Spaced Repetition plugin, and writes
 * schedules back into its <!--SR:...--> comments.
 * Parsing rules adapted from https://github.com/st3v3nmw/obsidian-spaced-repetition, MIT License,
 * Copyright (c) 2021 - 2024 Stephen Mwangi.
 */
import { ClozeCrafter, ClozeTypeEnum } from 'clozecraft'
import { folderOf } from '../links.ts'
import { frontmatterLines, frontmatterTags, inlineTags } from '../meta.ts'
import { maskMath, withoutMath } from './math.ts'
import { readFsrs, writeFsrs } from './fsrs.ts'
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

/** An id of Obsidian at the end of a paragraph. */
const BLOCK_ID = / \^[a-zA-Z0-9-]+$/
export const blockId = (key: string) => BLOCK_ID.exec(key)?.[0].slice(2) ?? ''
export const withoutId = (key: string) => key.replace(BLOCK_ID, '')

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
  const textOnly = withoutMath(lines.join('\n'))
  const noMath = textOnly.split('\n')
  const out: Raw[] = []
  let text = ''
  let type: QuestionType | null = null
  let first = 0
  /** The last line that belongs to the question. A comment after it does not, or the schedule could end up in there. */
  let last = 0
  const finish = () => {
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
      finish()
      type = null
      text = ''
      first = i + 1
      continue
    }
    if (text) text += '\n'
    text += line.trimEnd()
    last = i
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
      // The next one may follow without an empty line.
      first = i + 1
    } else if (trimmed === s.multilineCardSeparator) {
      if (text.length > 1) type = 'multi'
    } else if (trimmed === s.multilineReversedCardSeparator) {
      if (text.length > 1) type = 'multi-reversed'
    } else if (line.startsWith('```') || line.startsWith('~~~')) {
      const close = /`+|~+/.exec(line)![0]
      while (i + 1 < lines.length && !lines[i + 1]!.startsWith(close)) text += '\n' + lines[++i]!
      text += '\n' + close
      i++
      last = Math.min(i, lines.length - 1)
    } else if (type === null && (crafter(s).isClozeNote(noMath[i]!) || MATH_CLOZE.test(line))) type = 'cloze'
  }
  if (type && text) finish()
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

/** A sentence with blanks in which each blank is written by `mark`, with its number from 1 on. Null if one blank belongs to several cards. */
export function markClozes(key: string, s: CardSettings, mark: (n: number, answer: string, hint: string) => string): { text: string; numbers: number[] } | null {
  const { text, restore } = maskMath(withoutId(key).replace(/^\s*#[^\s#]+\s*/, ''))
  const note = crafter(s).createClozeNote(text)
  if (!note || note.clozeType === ClozeTypeEnum.OVERLAPPING) return null
  const blanks = (note as unknown as { _clozeDeletions: { raw: string; answer: string; hint?: string; seq: number }[] })._clozeDeletions
  // Numbers may have gaps here, but not in Anki.
  const numbers = [...new Set(blanks.map(b => b.seq))].sort((a, b) => a - b)
  return { text: restore(blanks.reduce((x, b) => x.replace(b.raw, () => mark(numbers.indexOf(b.seq) + 1, b.answer, b.hint ?? '')), text)), numbers }
}

const segments = (comment: string) => comment.split('!').map(x => x.trim()).filter(Boolean)

function readSegment(segment: string | undefined, s: CardSettings): Pick<Card, 'schedule' | 'locked'> {
  if (segment === undefined) return { schedule: null, locked: null }
  const suspended = segment.endsWith(',suspended')
  const own = suspended ? segment.slice(0, -',suspended'.length) : segment
  const fsrs = own.startsWith('fsrs,') ? readFsrs(own, s.startOfDay) : null
  if (fsrs) return { schedule: fsrs, locked: suspended ? 'suspended' : null }
  const m = /^(\d{4}-\d\d-\d\d),(\d+(?:\.\d+)?),(\d+)$/.exec(own)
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
  const headingsAt = headingsOf(lines)
  const out: Question[] = []
  /** Those without a tag of their own. */
  const inChapters: Question[] = []
  for (const r of raws) {
    const key = withoutSchedule(r.text)
    let body = withoutId(key)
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
      path, type: r.type, key, nth, decks, headings: headingsAt(r.first),
      from: starts[r.first]!, to: starts[r.last]! + lines[r.last]!.length + (r.last === 0 && text.startsWith('\uFEFF') ? 1 : 0),
      cards: expand(r.type, body, s).map((c, i) => ({ ...c, ...readSegment(found[i], s), ...(foreign && { locked: 'unknown' as const }) })),
    })
    if (!tagged) inChapters.push(out.at(-1)!)
  }
  if (!s.convertFoldersToDecks) addChapters(inChapters, s)
  return out
}

/** Where the tags of decks are: in the properties, and in lines of the text, which count for the cards below them. */
export function deckTags(path: string, text: string, s: CardSettings): { note: string[]; lines: { at: number; tags: string[] }[] } {
  if (s.convertFoldersToDecks) return { note: [], lines: [] }
  const lines = text.split('\n').map(l => (l.endsWith('\r') ? l.slice(0, -1) : l))
  const fm = frontmatterLines(lines.map((l, i) => (i ? l : l.replace(/^\uFEFF/, ''))))
  const starts: number[] = []
  let at = 0
  for (const l of text.split('\n')) { starts.push(at); at += l.length + 1 }
  const questions = parseNote(path, text, s)
  const byLine = new Map<number, string[]>()
  for (const t of inlineTags(lines, fm)) {
    if (tagMatches(s.flashcardTags, t.tag) && !questions.some(q => starts[t.line]! >= q.from && starts[t.line]! <= q.to)) byLine.set(t.line, [...byLine.get(t.line) ?? [], t.tag])
  }
  return { note: frontmatterTags(lines.slice(0, fm)).filter(t => tagMatches(s.flashcardTags, t)), lines: [...byLine].map(([line, tags]) => ({ at: starts[line]!, tags })) }
}

/** Asked for lines from top to bottom, it reads each line only once. */
function headingsOf(lines: string[]) {
  const open: { level: number; text: string }[] = []
  let i = 0
  return (line: number): string[] => {
    for (; i < line; i++) {
      const m = /^(#{1,6})\s+(.+)$/.exec(lines[i]!)
      if (!m) continue
      while (open.length && open.at(-1)!.level >= m[1]!.length) open.pop()
      open.push({ level: m[1]!.length, text: m[2]! })
    }
    return open.map(h => h.text)
  }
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

/** The text of a question with the comment that holds its schedules, where the settings of the plugin want it. `after` is what follows it in the note. */
function addComment(raw: string, comment: string, after: string, nl: string, s: CardSettings): string {
  const body = raw.trimEnd()
  const afterCode = body.endsWith('```')
  if (s.useCalloutsForSchedulingComments) {
    const below = after.split(/\r?\n/)[1]
    const gap = below?.trim() && !body.trimStart().startsWith('>') ? nl : ''
    return `${body}${nl}${CALLOUT} ${nl}> ${comment}${gap}`
  }
  if (s.cardCommentOnSameLine && !afterCode) {
    const id = BLOCK_ID.exec(body)
    return id ? `${body.slice(0, id.index)} ${comment}${id[0]}` : `${body} ${comment}`
  }
  return `${body}${nl}${comment}`
}

/**
 * Gives questions of a note another text. The schedules of their cards stay, also of those that Topaz does not know.
 * Null if something else than the text of a question would change.
 */
export function rewriteQuestions(path: string, text: string, changes: { q: Question; body: string }[], s: CardSettings): string | null {
  const nl = text.includes('\r\n') ? '\r\n' : '\n'
  let next = text
  for (const { q, body } of [...changes].sort((a, b) => b.q.from - a.q.from)) {
    const raw = text.slice(q.from, q.to).replaceAll('\r\n', '\n')
    // Something in between, such as a comment, is not part of the question. It must not get lost.
    if (withoutSchedule(raw.split('\n').map(l => l.trimEnd()).join('\n')).replace(/^\uFEFF/, '') !== q.key.split('\n').map(l => l.trimEnd()).join('\n')) return null
    const comment = COMMENT.exec(raw)?.[0]
    const put = body.replaceAll('\n', nl)
    next = next.slice(0, q.from) + (comment ? addComment(put, comment, text.slice(q.to), nl, s) : put) + next.slice(q.to)
  }
  const read = parseNote(path, next, s)
  const before = parseNote(path, text, s)
  const wanted = new Map(changes.map(c => [before.findIndex(q => q.from === c.q.from), c.body]))
  return read.length === before.length && read.every((q, i) => q.key === (wanted.get(i) ?? before[i]!.key)) ? next : null
}

/**
 * Gives a question other cards. `was` says for each new card which one it was before, or null, so that each keeps its schedule.
 * Null if something in between would get lost.
 */
export function replaceQuestion(path: string, text: string, q: Question, body: string, was: (number | null)[], s: CardSettings): string | null {
  const nl = text.includes('\r\n') ? '\r\n' : '\n'
  const raw = text.slice(q.from, q.to).replaceAll('\r\n', '\n')
  if (withoutSchedule(raw.split('\n').map(l => l.trimEnd()).join('\n')).replace(/^\uFEFF/, '') !== q.key.split('\n').map(l => l.trimEnd()).join('\n')) return null
  const old = segments(COMMENT.exec(raw)?.[1] ?? '')
  const all = was.map(i => (i === null ? undefined : old[i]) ?? `${NEW_DATE},1,${s.baseEase}`)
  const put = body.replaceAll('\n', nl)
  const next = text.slice(0, q.from) + (old.length ? addComment(put, `<!--SR:${all.map(x => '!' + x).join('')}-->`, text.slice(q.to), nl, s) : put) + text.slice(q.to)
  return parseNote(path, next, s).length === parseNote(path, text, s).length ? next : null
}

/** Puts the new schedule of one card into the note. Everything else stays exactly as it is. */
export const writeSchedule = (text: string, q: Question, index: number, next: Schedule, s: CardSettings): string =>
  writeSegment(text, q, index, () => (next.fsrs ? writeFsrs({ ...next, fsrs: next.fsrs }) : `${next.due},${next.interval},${next.ease}`), s)
/** Takes a card out of the reviews, or back in. When it comes back stays as it is. */
export const writePaused = (text: string, q: Question, index: number, paused: boolean, s: CardSettings): string =>
  writeSegment(text, q, index, old => old.replace(/,suspended$/, '') + (paused ? ',suspended' : ''), s)

function writeSegment(text: string, q: Question, index: number, change: (old: string) => string, s: CardSettings): string {
  const raw = text.slice(q.from, q.to)
  const all = segments(COMMENT.exec(raw)?.[1] ?? '')
  while (all.length < q.cards.length) all.push(`${NEW_DATE},1,${s.baseEase}`)
  all[index] = change(all[index]!)
  const comment = `<!--SR:${all.map(x => '!' + x).join('')}-->`
  const put = (r: string) => text.slice(0, q.from) + r + text.slice(q.to)
  if (COMMENT.test(raw)) return put(raw.replace(COMMENT, () => comment))

  return put(addComment(raw, comment, text.slice(q.to), /\r\n/.test(text) ? '\r\n' : '\n', s))
}
