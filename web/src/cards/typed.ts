import { CLOZE, type Card } from './parse.ts'

export interface Piece { text: string; ok: boolean }
export interface Comparison {
  /** "part" means one of several answers, like "car" for "car, automobile". "none" means only reading can tell. */
  verdict: 'right' | 'part' | 'different' | 'none'
  typed: Piece[]
  expected: Piece[]
}

/** The answer as plain text. Of a cloze only the hidden words. */
export function expectedAnswer(card: Pick<Card, 'back'>): string {
  // The link to the page of a PDF is not part of the answer.
  const back = card.back.replace(/\s*\[\[[^\]|#]*\.pdf#page=\d[^\]]*\]\]\s*$/i, '')
  const hidden = [...back.matchAll(new RegExp(`${CLOZE.answer}([^${CLOZE.end}]*)${CLOZE.end}`, 'g'))].map(m => m[1]!)
  return (hidden.length ? hidden.join(', ') : back)
    .replace(/!?\[\[(?:[^\]|]*\|)?([^\]|]*)\]\]/g, '$1').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<br\s*\/?>/gi, ' ')
    .replace(/(\*\*|__|==|~~|`)/g, '').replace(/(^|\W)[*_](\S(?:.*?\S)?)[*_](?=\W|$)/g, '$1$2').trim()
}

const same = (s: string) => s.normalize('NFC').toLowerCase().replace(/[’‘`´]/g, "'").replace(/\s+/g, ' ').replace(/^[\s.,;:!?¡¿"„“”']+|[\s.,;:!?"„“”']+$/g, '')

export function compareAnswer(input: string, expected: string): Comparison {
  const whole = (text: string, ok: boolean): Piece[] => (text ? [{ text, ok }] : [])
  const typed = input.trim()
  if (same(typed) === same(expected) && same(typed)) return { verdict: 'right', typed: whole(typed, true), expected: whole(expected, true) }
  // Formulas and long explanations differ in wording even when they are right.
  if (!typed || expected.length > 120 || /[\n$]/.test(expected)) return { verdict: 'none', typed: whole(typed, true), expected: whole(expected, true) }
  if (expected.split(/[,;/]| or | oder /).some(p => same(p) && same(p) === same(typed))) return { verdict: 'part', typed: whole(typed, true), expected: whole(expected, true) }

  const a = [...typed.normalize('NFC')]
  const b = [...expected.normalize('NFC')]
  const eq = (i: number, j: number) => a[i]!.toLowerCase() === b[j]!.toLowerCase()
  const w = b.length + 1
  const t = new Uint16Array((a.length + 1) * w)
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) t[i * w + j] = eq(i, j) ? t[(i + 1) * w + j + 1]! + 1 : Math.max(t[(i + 1) * w + j]!, t[i * w + j + 1]!)
  const out = { typed: [] as Piece[], expected: [] as Piece[] }
  const add = (list: Piece[], text: string, ok: boolean) => { const last = list.at(-1); if (last?.ok === ok) last.text += text; else list.push({ text, ok }) }
  let [i, j] = [0, 0]
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && eq(i, j)) { add(out.typed, a[i++]!, true); add(out.expected, b[j++]!, true) }
    else if (j === b.length || (i < a.length && t[(i + 1) * w + j]! >= t[i * w + j + 1]!)) add(out.typed, a[i++]!, false)
    else add(out.expected, b[j++]!, false)
  }
  return { verdict: 'different', ...out }
}
