/** What of a note goes to the grammar server. Code, addresses and secrets stay here, and signs of Markdown are named as such. */
import { findSecrets } from '../../../shared/secrets.ts'

export type Piece = { text: string } | { markup: string; interpretAs?: string }
export interface Problem { from: number; to: number; message: string; short: string; rule: string; kind: 'spelling' | 'grammar' | 'style'; instead: string[] }
/** A paragraph, heading, point of a list or cell of a table. Its text does not depend on what is around it. */
export interface Block { from: number; text: string; /** Whole sentences can be expected. */ prose: boolean }
export interface Part { pieces: Piece[]; /** Places that were left out, or stand for something else. */ hidden: [from: number, to: number][] }

const FENCE = /^([ \t>]*(?:(?:[-*+]|\d+[.)])[ \t]+)*)(`{3,}|~{3,}|\$\$)(.*)$/
const START = /^[ \t]*(?:>[ \t]?)*[ \t]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[.\][ \t]+)?|#{1,6}[ \t]+|(?=\|))?/
/** The parts of a text that are checked, each by itself, so that a change needs only a little to be checked again. */
export function blocksOf(text: string): Block[] {
  const out: Block[] = []
  const head = /^---[ \t]*\n(?:[\s\S]*?\n)??(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(text)?.[0].length ?? 0
  let open: { from: number; to: number; prose: boolean } | null = null
  let fence = ''
  const close = () => { if (open && /\p{L}{2}/u.test(text.slice(open.from, open.to))) out.push({ from: open.from, text: text.slice(open.from, open.to), prose: open.prose }); open = null }
  for (let at = head; at < text.length;) {
    const next = text.indexOf('\n', at)
    const end = next < 0 ? text.length : next
    const line = text.slice(at, end)
    const f = FENCE.exec(line)
    if (fence) { if (f && f[2]!.startsWith(fence) && !f[3]!.trim()) fence = '' }
    else if (f && !(f[2] === '$$' && f[3]!.includes('$$'))) { close(); fence = f[2]! }
    else if (!line.replace(/^[ \t>]+/, '').trim() || /^[ \t]*(?:[-*_][ \t]*){3,}$/.test(line)) close()
    // Four spaces make code, but not below a point of a list.
    else if (/^(?: {4}|\t)/.test(line) && !open && !/^[ \t]*(?:[-*+]|\d+[.)])[ \t]/.test(line)) close()
    else {
      const sign = START.exec(line)![0]
      const rest = line.slice(sign.length)
      if (rest.startsWith('|')) {
        close()
        // The line under the head of a table.
        if (!/^[|:\- \t]+$/.test(rest)) for (const c of rest.matchAll(/(?:\\\||[^|\n])+/g)) { const lead = /^\s*/.exec(c[0])![0].length; open = { from: at + sign.length + c.index + lead, to: at + sign.length + c.index + c[0].trimEnd().length, prose: false }; if (open.to > open.from) close(); open = null }
      } else if (/[^> \t]/.test(sign) || !open) {
        close()
        open = { from: at + sign.length, to: end, prose: !sign.replace(/[> \t]/g, '') }
        // A heading ends with its line.
        if (sign.includes('#')) close()
      } else open.to = end
    }
    at = end + 1
  }
  close()
  return out
}

/** Stands for a word that is not shown. */
const THING = 'X1'
const SIGNS = new RegExp([
  String.raw`(?<code>(?<t>\x60+)(?!\x60)[\s\S]+?(?<!\x60)\k<t>(?!\x60))`, String.raw`(?<math>\$[^\s$](?:[^$\n]*[^\s$])?\$(?!\d))`,
  String.raw`(?<note><!--[\s\S]*?-->|%%[\s\S]*?%%)`, String.raw`(?<embed>!\[\[[^\]\n]*\]\]|!\[[^\]\n]*\]\([^)\n]*\))`,
  String.raw`(?<alias>\[\[[^\]|\n]*\|)(?=[^\]\n]*\]\])`, String.raw`(?<wiki>\[\[[^\]\n]*\]\])`, String.raw`(?<foot>\[\^[^\]\n]+\]:?)`, String.raw`(?<callout>\[![\w-]+\][+-]?)`,
  String.raw`(?<url>\b(?:https?|ftp|ssh|smb|mailto):[^\s<>)\]]+|\bwww\.[^\s<>)\]]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)`, String.raw`(?<target>\]\((?:[^()\n]|\([^()\n]*\))*\)|\]\[[^\]\n]*\])`,
  String.raw`(?<tag>(?<![\p{L}\p{N}/#])#[\p{L}\p{N}_/-]+)`, String.raw`(?<html></?[a-zA-Z][^<>\n]*>)`, String.raw`(?<field>[📅⏳🛫✅❌➕🔁🆔⛔🏁]️?\s*(?:\d{4}-\d{2}-\d{2})?|[🔺⏫🔼🔽⏬])`,
  String.raw`(?<cards>:::?)`, String.raw`(?<block>\s\^[\w-]+$)`, String.raw`(?<quote>\n[ \t]*(?:>[ \t]?)+)`,
  String.raw`(?<path>(?<![\p{L}\p{N}])(?:~|\.{1,2})?/[\w.@-]+(?:/[\w.@-]+)+/?|\b[\w-]+\.(?:md|txt|sh|js|ts|py|json|ya?ml|conf|cfg|ini|log|pdf|png|jpe?g|docx?|xlsx?|pptx?|zip|tar|gz|local|lan|home|internal)\b)`,
  String.raw`(?<sign>\*{1,3}|~~|==|\]\]|(?<![\p{L}\p{N}])_{1,3}(?=\S)|(?<=\S)_{1,3}(?![\p{L}\p{N}])|\\(?=[^\w\s])|[[\]])`,
].join('|'), 'gu')
/** Which of them are words in the sentence. The others are only signs. */
const WORDS = new Set(['code', 'math', 'wiki', 'url', 'path'])

export function partOf(text: string): Part {
  const cuts: { from: number; to: number; as?: string }[] = findSecrets(text).map(s => ({ ...s, as: THING }))
  for (const m of text.matchAll(SIGNS)) {
    const kind = Object.entries(m.groups!).find(([k, v]) => v !== undefined && k !== 't')![0]
    cuts.push({ from: m.index, to: m.index + m[0].length, ...(WORDS.has(kind) ? { as: THING } : kind === 'cards' ? { as: '\n\n' } : kind === 'quote' ? { as: '\n' } : {}) })
  }
  cuts.sort((a, b) => a.from - b.from || b.to - a.to)
  const pieces: Piece[] = []
  const hidden: Part['hidden'] = []
  let at = 0
  for (const c of cuts) {
    // A secret can begin in the middle of something that was left out already.
    if (c.to <= at) continue
    const from = Math.max(at, c.from)
    if (from > at) pieces.push({ text: text.slice(at, from) })
    pieces.push({ markup: c.as === THING ? ' '.repeat(c.to - from) : text.slice(from, c.to), ...(c.as && from === c.from && { interpretAs: c.as }) })
    if (c.as === THING) hidden.push([from, c.to])
    at = c.to
  }
  if (at < text.length) pieces.push({ text: text.slice(at) })
  return { pieces, hidden }
}

/** Several blocks in one request, and where each of them begins in it. */
export interface Batch { blocks: string[]; pieces: Piece[]; starts: number[]; hidden: Part['hidden'][] }
export function batchesOf(texts: string[], max = 12_000): Batch[] {
  const out: Batch[] = []
  let size = 0
  for (const text of texts) {
    // Nobody writes a paragraph as long as this. It is something else.
    if (text.length > max) continue
    let b = out.at(-1)
    if (!b || size + text.length > max) { out.push((b = { blocks: [], pieces: [], starts: [], hidden: [] })); size = 0 }
    if (b.blocks.length) { b.pieces.push({ markup: '\n\n', interpretAs: '\n\n' }); size += 2 }
    const { pieces, hidden } = partOf(text)
    b.blocks.push(text)
    b.starts.push(size)
    b.hidden.push(hidden)
    b.pieces.push(...pieces)
    size += text.length
  }
  return out
}
/** What was found in each block, with places counted from its beginning. */
export function sortOut(b: Batch, problems: Problem[]): Problem[][] {
  return b.blocks.map((text, i) => {
    const start = b.starts[i]!
    return problems.flatMap(p => {
      const [from, to] = [p.from - start, p.to - start]
      if (from < 0 || to > text.length || !text.slice(from, to).trim()) return []
      // Whatever it says about something it has not seen is a guess.
      if (b.hidden[i]!.some(([a, z]) => from < z && to > a)) return []
      return [{ ...p, from, to }]
    })
  })
}

/** Rules that expect whole sentences. */
const PROSE = /^(?:UPPERCASE_SENTENCE_START|PUNCTUATION_PARAGRAPH_END|SENTENCE_FRAGMENT|SENTENCE_WHITESPACE|.*_DOUBLE_PUNCTUATION|DOUBLE_PUNCTUATION|EN_QUOTES|WORD_REPEAT_BEGINNING_RULE|GERMAN_WORD_REPEAT_BEGINNING_RULE|ENGLISH_WORD_REPEAT_BEGINNING_RULE)$/
export const wanted = (p: Problem, word: string, block: Block, words: ReadonlySet<string>, off: ReadonlySet<string>) =>
  !off.has(p.rule) && !(p.kind === 'spelling' && (words.has(word) || words.has(word.toLowerCase()) || isName(word))) && (block.prose || !PROSE.test(p.rule)) && p.rule !== 'WHITESPACE_RULE' && p.rule !== 'COMMA_PARENTHESIS_WHITESPACE'
/** Names of programs, machines and variables, such as "eth0", "camelCase" or "NGINX". */
const isName = (w: string) => /\d|_|\p{Ll}\p{Lu}/u.test(w) || (/^\p{Lu}{2,6}s?$/u.test(w))
