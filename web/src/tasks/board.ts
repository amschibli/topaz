import { t } from '../i18n.ts'
import { frontmatterLines } from '../meta.ts'
import { splitFrontmatter } from '../properties.ts'

/** Boards are notes in the format of the Obsidian plugin Kanban. Only the lines of a changed card are touched. */
export interface Card { text: string; done: boolean; from: number; to: number }
export interface Lane { title: string; line: number; end: number; cards: Card[]; /** Cards moved here are done. */ complete: boolean }
/** A card, and its text, to notice if the board has changed in the meantime. */
export interface CardRef { lane: number; index: number; text: string }

export const isBoard = (text: string) => /^kanban-plugin\s*:/m.test(splitFrontmatter(text).head)
export const NEW_BOARD = '---\nkanban-plugin: board\n---\n\n## ' + t`To do` + '\n\n\n## ' + t`Doing` + '\n\n\n## ' + t`Done` + '\n\n**Complete**\n'

const COMPLETE = /^\*\*Complete\*\*\s*$/
const split = (text: string) => ({ lines: text.split(/\r?\n/), eol: text.includes('\r\n') ? '\r\n' : '\n' })

export function readBoard(text: string): Lane[] {
  const { lines } = split(text)
  const lanes: Lane[] = []
  let stop = lines.length
  for (let i = frontmatterLines([lines[0]!.replace(/^\uFEFF/, ''), ...lines.slice(1)]); i < lines.length; i++) {
    const l = lines[i]!
    // After this come the archive and the settings of the plugin.
    if (/^\*\*\*\s*$/.test(l) || l.startsWith('%% kanban:settings')) { stop = i; break }
    const title = /^##\s+(.*\S)/.exec(l)?.[1]
    if (title) { lanes.at(-1) && (lanes.at(-1)!.end = i); lanes.push({ title, line: i, end: lines.length, cards: [], complete: false }); continue }
    const lane = lanes.at(-1)
    if (!lane) continue
    if (COMPLETE.test(l)) lane.complete = true
    const m = /^[-*+] \[(.)\](?: (.*))?$/.exec(l)
    if (!m) continue
    let to = i + 1
    for (let j = to; j < lines.length && /^(\s*$|\t| {2,})/.test(lines[j]!); j++) if (lines[j]!.trim()) to = j + 1
    lane.cards.push({ from: i, to, done: m[1] !== ' ', text: [m[2] ?? '', ...lines.slice(i + 1, to).map(x => x.replace(/^(\t| {1,4})/, ''))].join('\n') })
    i = to - 1
  }
  if (lanes.length) lanes.at(-1)!.end = stop
  return lanes
}

const cardLines = (text: string, mark: string) => text.trim().split(/\r?\n/).map((l, i) => (i ? (l.trim() ? '\t' + l : '') : `- [${mark}] ${l}`))
function find(text: string, ref: CardRef): Card {
  const card = readBoard(text)[ref.lane]?.cards[ref.index]
  if (!card || card.text !== ref.text) throw new Error(t`The board has just changed. Try again`)
  return card
}
function insert(text: string, laneIndex: number, index: number, add: string[]): string {
  const { lines, eol } = split(text)
  const lane = readBoard(text)[laneIndex]
  if (!lane) throw new Error(t`The board has just changed. Try again`)
  let at = lane.cards[index]?.from ?? lane.cards.at(-1)?.to
  if (at === undefined) {
    at = lane.line + 1
    if (at < lane.end && !lines[at]!.trim()) at++
    if (at < lane.end && COMPLETE.test(lines[at]!)) at++
  }
  const next = lines.slice(at)
  // A heading right after a card would still work, but the plugin leaves a blank line.
  lines.splice(at, 0, ...add, ...(next.length && next[0]!.trim() && !/^[-*+] \[/.test(next[0]!) ? [''] : []))
  return lines.join(eol)
}

export const addCard = (text: string, lane: number, card: string) =>
  (card.trim() ? insert(text, lane, Infinity, cardLines(card, readBoard(text)[lane]?.complete ? 'x' : ' ')) : text)
export function changeCard(text: string, ref: CardRef, card: string): string {
  const { from, to } = find(text, ref)
  const { lines, eol } = split(text)
  if (!card.trim()) return text
  lines.splice(from, to - from, ...cardLines(card, /\[(.)\]/.exec(lines[from]!)![1]!))
  return lines.join(eol)
}
export function removeCard(text: string, ref: CardRef): string {
  const { from, to } = find(text, ref)
  const { lines, eol } = split(text)
  lines.splice(from, to - from)
  return lines.join(eol)
}
/** `index` is the place among the cards of the other lane, before the card is taken away. */
export function moveCard(text: string, ref: CardRef, toLane: number, index: number): string {
  const { from, to } = find(text, ref)
  const board = readBoard(text)
  const { lines } = split(text)
  const moved = lines.slice(from, to)
  if (toLane !== ref.lane) {
    const mark = board[toLane]?.complete ? 'x' : board[ref.lane]!.complete ? ' ' : null
    if (mark) moved[0] = moved[0]!.replace(/\[.\]/, `[${mark}]`)
  } else if (index === ref.index || index === ref.index + 1) return text
  return insert(removeCard(text, ref), toLane, toLane === ref.lane && index > ref.index ? index - 1 : index, moved)
}
