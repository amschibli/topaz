import { readApkg, writeApkg } from '../../server/src/apkg.ts'
import { exportNotes, planImport, type AnkiNote } from '../src/cards/convert.ts'
import { editCard, fieldsOf } from '../src/cards/edit.ts'
import { parseNote } from '../src/cards/parse.ts'
import { DEFAULTS, type CardSettings } from '../src/cards/settings.ts'
import { readTable, tableNotes, writeTable } from '../src/cards/table.ts'
import { bad, random, type Dice } from './dice.ts'

const S: CardSettings = { ...DEFAULTS }
const WORDS = ['Haus', 'die **Zelle**', '*schräg*', '`x = 1`', '$a^2$', 'ä 😀', '3 < 4 & 5', 'a_b_c', '\\*Stern', '#rot', '[[Notiz]]', '[Link](https://example.org/a_(b))', '1. Punkt', '- Strich', 'C:\\Ordner', '100 %', '"Zitat"', '<b>fett</b>', 'a:b', 'x = y', '{{klammer}}', '~~weg~~', 'Preis 5$ und 6$', '&amp;', '&#58;', 'f(x)=2', '> zitiert', '|x|', '^hoch']
const phrase = (d: Dice) => Array.from({ length: 1 + d.below(3) }, () => d.of(WORDS)).join(' ')
const when = (d: Dice) => ({ due: `2027-0${1 + d.below(9)}-1${d.below(9)}`, interval: 1 + d.below(60), ease: 200 + d.below(80) })
const sr = (d: Dice, n: number) => (d.chance(0.5) ? '\n<!--SR:' + Array.from({ length: n }, () => { const w = when(d); return `!${w.due},${w.interval},${w.ease}` }).join('') + '-->' : '')
const card = (d: Dice, i: number) => {
  const [a, b] = [`K${i} ${phrase(d)}`, phrase(d)]
  return d.of([() => `${a}::${b}${sr(d, 1)}`, () => `${a}:::${b}${sr(d, 2)}`, () => `${a}\n?\n${b}\n${phrase(d)}${sr(d, 1)}`, () => `${a}\n??\n${b}${sr(d, 2)}`, () => `K${i} mit ==Lücke ${i}== und ==noch ${d.below(9)}== drin${sr(d, 2)}`, () => `${a}\n?\n\`\`\`js\nlet x::y\n\n\`\`\`${sr(d, 1)}`])()
}
const note = (d: Dice) => `---\ntags:\n  - flashcards/${d.of(['Bio', 'Bio/Zelle', 'Ä-1'])}\n---\n# Titel\n\n` + Array.from({ length: 1 + d.below(6) }, (_, i) => card(d, i)).join('\n\n') + '\n'
/** How the cards look to whoever learns them, without the signs that are only there to make it so. */
const plans = (path: string, text: string) => parseNote(path, text, S).flatMap(q => q.cards.map((c, i) => `${/K\d+/.exec(q.key)?.[0]} ${i} ${c.schedule ? [c.schedule.due, c.schedule.interval, c.schedule.ease].join() : '-'}`)).sort()

random('to Anki and back', 60, d => {
  const text = note(d), questions = parseNote('Bio.md', text, S)
  const out = exportNotes(questions, S)
  if (out.notes.length < questions.length) bad('not all go out', { text })
  const back = readApkg(writeApkg(out.notes)).notes as AnkiNote[]
  const plan = planImport(back, { questions: [], textOf: () => undefined }, () => false, S)
  if (plan.skipped) bad('left out', { text, back, plan })
  const all = plan.files.flatMap(f => plans(f.path, f.text)).sort()
  if (all.join('\n') !== plans('Bio.md', text).join('\n')) bad('not the same cards', { text, back, files: plan.files, want: plans('Bio.md', text), got: all })
  // Once more, everything is known.
  const there = new Map(plan.files.map(f => [f.path, f.text]))
  const existing = () => ({ questions: [...there].flatMap(([p, x]) => parseNote(p, x, S)), textOf: (p: string) => there.get(p) })
  const again = planImport(back, existing(), p => there.has(p), S)
  if (again.files.length || again.changes.length || again.cards || again.updated) bad('added twice', { back, files: [...there], again })
  // One card is changed in Anki. Only that one may change here, and it keeps its schedule.
  const n = d.of(back)
  if (n.kind === 'cloze') return
  const next = planImport(back.map(x => (x === n ? { ...x, back: 'ganz neu' } : x)), existing(), p => there.has(p), S)
  const before = [...there].flatMap(([p, x]) => plans(p, x)).sort().join('\n')
  for (const c of next.changes) there.set(c.path, c.text)
  for (const f of next.files) there.set(f.path, f.text)
  if (next.updated && [...there].flatMap(([p, x]) => plans(p, x)).sort().join('\n') !== before) bad('schedules after a change', { next, before })
})

random('changing a card', 300, d => {
  const nl = d.of(['\n', '\r\n']), text = note(d).replaceAll('\n', nl)
  const list = parseNote('A.md', text, S), i = d.below(list.length), q = list[i]!
  const old = fieldsOf(q)!
  const rest = (x: string, skip: number) => parseNote('A.md', x, S).filter((_, k) => k !== skip).map(y => y.key + JSON.stringify(y.cards.map(c => c.schedule))).join('\n')
  const same = editCard(text, q, old, S)
  if (same?.text !== text) bad('not touched, but changed', { text, old, now: same?.text })
  const fields = 'text' in old ? { text: old.text.replace('drin', phrase(d)) } : { front: d.chance(0.5) ? old.front : `K9 ${phrase(d)}`, back: phrase(d) + d.of(['', '\nzweite Zeile', '\n\nmit Lücke']) }
  let r: ReturnType<typeof editCard>
  // It may refuse, and says so.
  try { r = editCard(text, q, fields, S) } catch { return }
  if (!r) return bad('not found', { text, q })
  if (rest(r.text, i) !== rest(text, i)) bad('other cards changed', { text, fields, now: r.text })
  if (JSON.stringify(r.q.cards.map(c => c.schedule)) !== JSON.stringify(q.cards.map(c => c.schedule))) bad('schedule changed', { text, fields, now: r.text })
  if (nl === '\r\n' && /[^\r]\n/.test(r.text)) bad('line ends', { now: r.text })
})

random('cards as a table', 300, d => {
  const cell = () => d.of(['Haus', 'a;b', 'c,d', '"Zitat"', 'x "y" z', '"', 'zwei\nZeilen', 'ä', '""', "it's", 'a\tb', '3', '5" lang', '"a" und "b"'])
  const separator = d.of([',', ';', '\t'] as const)
  const rows = Array.from({ length: 1 + d.below(5) }, (_, i) => [`F${i} ${cell()}`, cell()])
  const { notes } = tableNotes(rows, { question: 0, answer: 1, titles: false, deck: 'T', both: d.chance(0.3), html: false })
  const plan = planImport(notes, { questions: [], textOf: () => undefined }, () => false, S)
  const questions = plan.files.flatMap(f => parseNote(f.path, f.text, S))
  if (plan.skipped || questions.length !== rows.length) bad('cards from a table', { rows, plan })
  const read = readTable(writeTable(questions, separator).text, separator)
  const flat = (x: string[][]) => JSON.stringify(x.map(r => r.map(c => c.replace(/\s+/g, ' ').trim())))
  if (flat(read) !== flat(rows)) bad('table and back', { rows, read, files: plan.files })
})
