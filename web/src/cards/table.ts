/** Flashcards from tables, as card2brain, Quizlet, Excel and others give them out, and back. */
import { t } from '../i18n.ts'
import type { AnkiNote } from './convert.ts'
import { readOcclusion } from './occlusion.ts'
import { CLOZE, type Card, type Question } from './parse.ts'

export const SEPARATORS = ['\t', ';', ',', '|'] as const
export type Separator = typeof SEPARATORS[number]
/** Larger ones are surely no flashcards. */
export const MAX_TABLE = 20_000_000

/** Excel still writes the old encoding of Windows, in which an "ü" is no valid UTF-8. */
export function tableText(data: Uint8Array): string {
  const [a, b] = data
  if ((a === 0xff && b === 0xfe) || (a === 0xfe && b === 0xff)) return new TextDecoder(a === 0xff ? 'utf-16le' : 'utf-16be').decode(data)
  try { return new TextDecoder('utf-8', { fatal: true }).decode(data) } catch { return new TextDecoder('windows-1252').decode(data) }
}

/** Rows without any text are left out. */
export function readTable(text: string, separator: Separator): string[][] {
  const s = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/^sep=.\n/i, '')
  const rows: string[][] = []
  let row: string[] = []
  const endRow = () => { if (row.some(c => c.trim())) rows.push(row); row = [] }
  for (let at = 0; at <= s.length;) {
    let cell: string | null = null
    if (s[at] === '"') {
      let end = at + 1
      while (end < s.length && (s[end] !== '"' || s[end + 1] === '"')) end += s[end] === '"' ? 2 : 1
      const next = s[end + 1]
      // Otherwise the quotation mark is only a part of the text, as in: "Hello" means hi
      if (end < s.length && (next === undefined || next === separator || next === '\n')) {
        cell = s.slice(at + 1, end).replaceAll('""', '"')
        at = end + 1
      }
    }
    if (cell === null) {
      const start = at
      while (at < s.length && s[at] !== separator && s[at] !== '\n') at++
      cell = s.slice(start, at)
    }
    row.push(cell.trim())
    if (s[at] !== separator) endRow()
    at++
  }
  return rows
}

/** The one with which most rows get the same number of columns. */
export function findSeparator(text: string): Separator {
  let [best, most]: [Separator, number] = ['\t', 0]
  for (const separator of SEPARATORS) {
    const rows = readTable(text.slice(0, 200_000), separator)
    const counts = new Map<number, number>()
    for (const r of rows) if (r.length > 1) counts.set(r.length, (counts.get(r.length) ?? 0) + 1)
    const share = Math.max(0, ...counts.values()) / (rows.length || 1)
    if (share > most) [best, most] = [separator, share]
  }
  return best
}

const QUESTION = /^(?:frage|question|front|vorderseite|begriff|term|wort|word|q)$/i
const ANSWER = /^(?:antwort|answer|back|r(?:ü|ue)ckseite|definition|(?:ü|ue)bersetzung|translation|a)$/i
export interface Columns { question: number; answer: number; /** Whether the first row only names the columns. */ titles: boolean }
export function findColumns(rows: string[][]): Columns {
  const first = rows[0] ?? []
  const [q, a] = [first.findIndex(c => QUESTION.test(c)), first.findIndex(c => ANSWER.test(c))]
  // One alone can be a card about the word "question".
  return q >= 0 && a >= 0 ? { question: q, answer: a, titles: true } : { question: 0, answer: 1, titles: false }
}

/** Whether the cells were formatted in a browser. Someone who learns HTML can turn it off. */
export const looksLikeHtml = (rows: string[][]) => rows.some(r => r.some(c => /<br\s*\/?>|<\/(?:p|div|b|strong|i|em|u|span|li|ul|ol)>/i.test(c)))

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')

export interface TableOptions extends Columns { deck: string; both: boolean; html: boolean }
/** Rows without a question or an answer are counted, not guessed at. */
export function tableNotes(rows: string[][], o: TableOptions): { notes: AnkiNote[]; incomplete: number } {
  const notes: AnkiNote[] = []
  let incomplete = 0
  for (const r of o.titles ? rows.slice(1) : rows) {
    const [front, back] = [r[o.question] ?? '', r[o.answer] ?? '']
    if (!front || !back) { incomplete++; continue }
    const html = o.html ? (s: string) => s : escape
    notes.push({ deck: o.deck, kind: o.both ? 'reversed' : 'basic', front: html(front), back: html(back), schedules: o.both ? [null, null] : [null] })
  }
  return { notes, incomplete }
}

/** The signs of Markdown mean nothing to other programs. Formulas and code stay as they are, and pictures cannot go along. */
function plain(md: string): string {
  // A sign after "\" is no Markdown. It gets a place of its own until the end.
  const back = (s: string, before: string) => s.replace(/[\uE100-\uE17F]/g, c => before + String.fromCharCode(c.charCodeAt(0) - 0xe100))
  const parts = md.replace(/\\([\\*`$~_#[\]])/g, (_, c: string) => String.fromCharCode(0xe100 + c.charCodeAt(0)))
    .split(/(```[\s\S]*?```|`[^`\n]+`|\$\$[\s\S]+?\$\$|\$[^$\n]+\$)/)
  return parts.map((part, i) => {
    if (i % 2) return back(part.replace(/^```.*\n|\n?```$/g, '').replace(/^`(.*)`$/, '$1'), '\\')
    const text = part.replace(/!\[\[[^\]\n]*\]\]|!\[[^\]\n]*\]\([^)\n]*\)/g, ' ').replace(/<br\s*\/?>/gi, '\n')
      .replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, '$1').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/(\*\*|==|~~)(?=\S)(.+?)(?<=\S)\1/g, '$2').replace(/\*(?=\S)([^*\n]+?)(?<=\S)\*/g, '$1')
      .replace(/&(?:#(\d+)|lt|gt|amp|nbsp);/g, (m, code?: string) => (code ? String.fromCodePoint(Math.min(Number(code), 0x10ffff)) : { '&lt;': '<', '&gt;': '>', '&amp;': '&' }[m] ?? ' '))
    return back(text, '')
  }).join('').replace(/ *\n */g, '\n').trim()
}
/** Of a sentence with gaps, the answer is only what is in the gap. */
function sides(c: Card): [string, string] {
  const hidden = [...c.back.matchAll(new RegExp(`${CLOZE.answer}([^${CLOZE.end}]*)${CLOZE.end}`, 'g'))].map(m => m[1]!)
  const marks = new RegExp(`[${Object.values(CLOZE).join('')}]`, 'g')
  return [plain(c.front.replace(marks, '')), plain((hidden.length ? hidden.join(', ') : c.back).replace(marks, ''))]
}
/** Question and answer in two columns, without titles, because others would make a card of them. */
export function writeTable(questions: Question[], separator: ',' | ';' | '\t'): { text: string; cards: number; skipped: number } {
  const cell = (s: string) => (s.includes(separator) || /["\n\r]/.test(s) || s !== s.trim() ? `"${s.replaceAll('"', '""')}"` : s)
  const lines: string[] = []
  let skipped = 0
  for (const q of questions) {
    q.cards.forEach((c, index) => {
      // The other direction of a card can be asked by the other program.
      if (q.type.endsWith('reversed') && index) return
      const [front, back] = readOcclusion(c.front) ? ['', ''] : sides(c)
      if (front && back) lines.push([front, back].map(cell).join(separator)); else skipped++
    })
  }
  // The mark at the beginning tells Excel that it is UTF-8.
  return { text: `\uFEFF${lines.join('\r\n')}\r\n`, cards: lines.length, skipped }
}

export const separatorName = (s: Separator) => ({ '\t': t`Tab`, ';': t`Semicolon`, ',': t`Comma`, '|': t`Vertical bar` })[s]
