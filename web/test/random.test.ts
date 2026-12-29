// @vitest-environment jsdom
import { merge } from '../../server/src/save.ts'
import { findPathLinks, findWikilinks, fromHere, isAttachment, LinkIndex, relink } from '../../shared/links.ts'
import { parseNote, writePaused, writeSchedule, locate } from '../src/cards/parse.ts'
import { DEFAULTS } from '../src/cards/settings.ts'
import { createState, getText, replaceText } from '../src/editor.ts'
import { inlineTags, frontmatterTags, frontmatterLines } from '../src/meta.ts'
import { readProperties, setProperty, splitFrontmatter } from '../src/properties.ts'
import { renameTag } from '../src/renameTag.ts'
import { findAll, replaced } from '../src/replaceAll.ts'
import { mergeNotes, partOf, splitNote, copyText } from '../src/reshape.ts'
import { layout, tableFrom } from '../src/table.ts'
import { addColumn, addRow, changeAlign, insertFootnote, insertTable, nextCell, previousCell, removeColumn, removeRow, tableAt } from '../src/tableEdit.ts'
import { addCard, changeCard, moveCard, readBoard, removeCard } from '../src/tasks/board.ts'
import { nextTask, readRule, nextDay } from '../src/tasks/repeat.ts'
import { tasksOf, ticked, replaceLine, withPriority } from '../src/tasks/tasks.ts'
import { toolbar } from '../src/toolbar.ts'
import { undo, undoDepth } from '@codemirror/commands'
import { EditorView, runScopeHandlers } from '@codemirror/view'
import { bad, random, type Dice as D } from './dice.ts'

// Whatever the text looks like, nothing that was written may get lost, and nothing else may change.
random('merge', 400, d => {
  let n = 0
  const base = Array.from({ length: d.below(12) }, () => (d.chance(0.2) ? '' : 'b' + ++n))
  const edit = (who: string) => { const l = [...base]; const added: string[] = [], gone: string[] = []
    for (let i = d.below(4); i >= 0; i--) { const at = d.below(l.length + 1); const k = d.below(3)
      if (k === 0) { const x = (d.chance(0.5) ? '- ' : '') + who + ++n; l.splice(at, 0, x); added.push(x) }
      else if (k === 1 && l[at]) { gone.push(l[at]!); l.splice(at, 1) }
      else if (l[at]) { const x = l[at] + who + ++n; gone.push(l[at]!); l[at] = x; added.push(x) } }
    return { text: l.join('\n'), added: added.filter(x => l.includes(x)), gone: gone.filter(x => !l.includes(x)) } }
  const [m, t] = [edit('m'), edit('t')]
  const r = merge(base.join('\n'), m.text, t.text)
  if (r === null) return
  const lines = r.split('\n')
  const lost = [...m.added, ...t.added].filter(x => !lines.includes(x))
  const back = [...m.gone, ...t.gone].filter(x => x && lines.includes(x))
  if (lost.length || back.length) bad('merge', { base, m: m.text.split('\n'), t: t.text.split('\n'), lines, lost, back })
})

random('relink', 400, d => {
  const F = ['', 'A', 'B', 'A/C', 'Ü b'], NM = ['one', 'two', 'One two', 'x (1)', 'v1.2', 'ü', 'a.b', '100% da']
  const join = (...p: string[]) => p.filter(Boolean).join('/')
  const uniq = (l: string[]) => [...new Map(l.map(p => [p.toLowerCase(), p])).values()]
  const paths = uniq(Array.from({ length: 2 + d.below(7) }, () => join(d.of(F), d.of(NM) + '.md')))
  const files = uniq(Array.from({ length: d.below(5) }, () => join(d.of(F), d.of(NM) + d.of(['.png', '.pdf', '.png']))))
  const enc = (s: string) => s.replace(/[ %()<>]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())
  const link = (src: string) => { const p = d.of([...paths, ...files]); const nm = p.split('/').at(-1)!; const bare = p.replace(/\.md$/, '')
    return d.of([`[[${nm.replace(/\.md$/, '')}]]`, `[[${bare}]]`, `[[${bare}#Head|alias]]`, `![[${nm.replace(/\.md$/, '')}]]`, `[t](${enc(p)})`, `[t](<${p}>)`, `[t](${enc(p)}#h)`, `| [[${nm.replace(/\.md$/, '')}\\|al]] |`, '`[[one]]`']) }
  const notes = paths.map(path => ({ path, text: Array.from({ length: d.below(5) }, () => 'x ' + link(path)).join('\n') }))
  const moves = new Map<string, string>(); const taken = new Set([...paths, ...files].map(p => p.toLowerCase()))
  for (const p of [...paths, ...files]) if (d.chance(0.35)) { const ext = p.slice(p.lastIndexOf('.')); const to = join(d.of(F), d.of(NM) + ext); if (!taken.has(to.toLowerCase())) { taken.add(to.toLowerCase()); moves.set(p, to) } }
  if (!moves.size) return
  const now = (p: string) => moves.get(p) ?? p
  const targets = (all: string[], fs: string[], src: string, text: string) => {
    const [ni, fi] = [new LinkIndex(all), new LinkIndex(fs)]
    return [...findWikilinks(text).map(l => ({ k: 'w', p: (isAttachment(l.target) ? fi : ni).resolve(l.target, src) })), ...findPathLinks(text).map(l => { const md = /\.md$/i.test(l.target); const ex = fromHere(l.target, src); return { k: 'p', p: ex !== null && (md ? all : fs).includes(ex) ? ex : (md ? ni : fi).resolve(l.target.replace(/^(\.\.?\/)+/, ''), src) } })].map(x => x.k + ' ' + x.p) }
  const out = relink(notes, moves, files)
  for (const n of notes) {
    const before = targets(paths, files, n.path, n.text).map(x => x.slice(0, 2) + (x.endsWith(' null') ? 'null' : now(x.slice(2))))
    const next = out.get(now(n.path)) ?? n.text
    const after = targets(paths.map(now), files.map(now), now(n.path), next)
    before.forEach((b, i) => { if (!b.endsWith('null') && b !== after[i]) bad('relink', { src: n.path, moves: [...moves], text: n.text, next, want: b, got: after[i] }) })
  }
})

random('cards', 400, d => {
  const nl = d.of(['\n', '\n', '\r\n'])
  const P = ['Frage :: Antwort', 'A::B', 'x ::: y', 'Vorne\n?\nHinten', 'Vorne\n??\nHinten\nzwei', 'Das ist ==wichtig== und ==das== auch', '- Liste :: Eintrag', '> Zitat :: ja', '`a::b` code', '```js\nx::y\n```', 'Text', '# Kapitel', '#flashcards/zwei', '| a | b |\n|---|---|\n| c::d | e |', '$a::b$ :: c', 'Frage\n?\n```\ncode\n\nmehr\n```', 'A::B ^abc123', '1. x :: y', '<!-- Kommentar -->', '<!-- mehr\nzeilig -->', '- [ ] Aufgabe', 'F :: ==c==', '**fett** :: *k*', 'Frage\n?\n- a\n- b', '---']
  const text = (d.of(['#flashcards\n\n', '---\ntags: [flashcards]\n---\n', '\uFEFF#flashcards\n\n']) + Array.from({ length: 1 + d.below(7) }, () => d.of(P) + d.of(['\n\n', '\n\n', '\n'])).join('') + d.of(['', 'Ende'])).replaceAll('\n', nl)
  const s = { ...DEFAULTS, cardCommentOnSameLine: d.chance(0.5), useCalloutsForSchedulingComments: d.chance(0.2) }
  const strip = (x: string) => x.replace(/> \[!sr\|card-metadata\] ?/g, '').replace(/(?:\n> )?<!--SR:.+?-->/g, '').replace(/\s+/g, '')
  let now = text
  const sig = (t: string) => parseNote('N.md', t, s).map(q => q.key + '|' + q.nth + '|' + q.type + '|' + q.cards.length)
  const start = sig(text)
  const want = new Map<string, string>()
  for (let i = 0; i < 6; i++) {
    const qs = parseNote('N.md', now, s); if (!qs.length) return
    const q = d.of(qs); if (!q.cards.length) continue; const at = d.below(q.cards.length)
    if (q.cards[at]!.locked === 'unknown') continue
    const due = `2027-0${1 + d.below(9)}-1${d.below(9)}`
    const old = now
    now = d.chance(0.8) ? (want.set(q.key + q.nth + ' ' + at, due), writeSchedule(now, q, at, { due, interval: 1 + d.below(9), ease: 250 }, s)) : writePaused(writePaused(now, q, at, true, s), locate(writePaused(now, q, at, true, s), q, s)!, at, false, s)
    if (strip(now) !== strip(old)) return bad('cards text', { old, now, key: q.key })
    if (JSON.stringify(sig(now)) !== JSON.stringify(start)) return bad('cards change', { same: s.cardCommentOnSameLine, call: s.useCalloutsForSchedulingComments, old, now, key: q.key, start, after: sig(now) })
    for (const [k, v] of want) { const f = parseNote('N.md', now, s).flatMap(x => x.cards.map((c, j) => [x.key + x.nth + ' ' + j, c.schedule?.due] as const)).find(x => x[0] === k); if (f?.[1] !== v) return bad('cards schedule', { now, k, v, f }) }
  }
})

random('properties', 400, d => {
  const nl = d.of(['\n', '\r\n'])
  const V: (string | number | boolean | null | string[])[] = ['a', 'a: b', '# x', '- x', "it's", '"q"', 'yes', 'null', '2026-12-25', '007', '1e3', 'ä 😀', '[[Link]]', 'x\ny', ' leading', 'trail ', '', '@me', '%', '{a}', '---', '...', '|', '>', 3, 1.5, true, null, ['a', 'b: c'], [], ['---'], ['#tag', '[[x]]'], 'a #b', 'https://a.b/c?d=e#f', 'a\n---\nb', '\t']
  const K = ['tags', 'a', 'b c', 'key', 'x:y', '#k', 'ä', 'true', '1']
  let text = d.of(['Body\n', '---\ntags: [x, y]\n# note\na: 1\nkey: |\n  viele\n  Zeilen\n---\nBody\n', '---\n---\nBody', '---\na: b # c\ntags:\n  - x\n  - y\n\nb c: "q"\n---\n\nBody\n---\nx', '\uFEFF---\na: 1\n---\nBody']).replaceAll('\n', nl)
  const body = (t: string) => splitFrontmatter(t).body.replace(/^\uFEFF/, '')
  const b0 = body(text); const want = new Map(readProperties(text)!.map(p => [p.key, JSON.stringify(p.value)]))
  for (let i = 0; i < 5; i++) {
    const k = d.of(K), v = d.chance(0.2) ? undefined : d.of(V), old = text
    text = setProperty(text, k, v)
    if (v === undefined) want.delete(k); else want.set(k, JSON.stringify(v))
    const r = readProperties(text)
    const got = r && Object.fromEntries(r.map(p => [p.key, JSON.stringify(p.value)]))
    const w = Object.fromEntries(want)
    if (body(text) !== b0) return bad('prop body', { k, v: v ?? 'undef', old, text })
    if (!got || JSON.stringify(Object.entries(got).sort()) !== JSON.stringify(Object.entries(w).sort())) return bad('prop value', { k, v: v ?? 'undef', old, text, got, w })
  }
})

random('tasks', 300, d => {
  const L = ['- [ ] a', '- [ ] a 📅 2026-12-25', '* [x] b', '1. [ ] c ^id', '\t- [ ] deep', '> - [ ] q', 'Text', '```', '- [ ] a', '- [ ]', '- [/] half 🔼', '- [ ] r 🔁 every day 📅 2026-12-25', '', '- [ ] [due:: 2026-12-25] d']
  const nl = d.of(['\n', '\r\n']); const text = d.of(['', '\uFEFF', '---\na: 1\n---\n']).replaceAll('\n', nl) + Array.from({ length: 1 + d.below(9) }, () => d.of(L)).join(nl)
  for (const t of tasksOf({ path: 'a', text })) {
    if (t.done) continue
    const next = replaceLine(text, t.line, t.raw, ticked(t.raw, '2026-12-29')); if (next === null) { bad('task gone', { text, t }); continue }
    const [a, b] = [text.split(nl), next.split(nl)]
    if (a.length !== b.length || a.filter((x, i) => x !== b[i]).length !== 1) bad('task lines', { text, next, t })
    if (tasksOf({ path: 'a', text: next }).filter(x => !x.done).length !== tasksOf({ path: 'a', text }).filter(x => !x.done).length - 1) bad('task done', { text, next, t })
    const pr = withPriority(t.raw, 1); const z = tasksOf({ path: 'a', text: pr })[0]; if (!z || z.priority !== 1 || z.text !== t.text || z.due !== t.due) bad('task prio', { raw: t.raw, pr, z })
  }
})

random('tables', 300, d => {
  const C = ['a', '', 'b c', 'x\\|y', '[[N\\|al]]', '😀', '**f**', '\\\\', 'ü', '$|x|$'.replaceAll('|', '\\|')]
  const w = 1 + d.below(4); const row = () => '| ' + Array.from({ length: w }, () => d.of(C)).join(' | ') + ' |'
  const lines = [row(), '|' + Array.from({ length: w }, () => d.of(['---', ':--', '--:', ':-:'])).join('|') + '|', ...Array.from({ length: d.below(4) }, row)]
  const t = tableFrom(lines, 0); if (!t) return bad('table none', lines)
  const once = layout(t.table).lines; const again = tableFrom(once, 0)
  if (!again || JSON.stringify(again.table) !== JSON.stringify(t.table)) return bad('table change', { lines, once, a: t.table, b: again?.table })
  if (JSON.stringify(layout(again.table).lines) !== JSON.stringify(once)) bad('table twice', { once })
})

Range.prototype.getClientRects = () => [] as unknown as DOMRectList
Range.prototype.getBoundingClientRect = () => ({ left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }) as DOMRect
const S = DEFAULTS
let k = 0
const P = [() => `Text ${++k} mit [[B]] und [^1]`, () => `# Titel ${++k}`, () => `## Unter ${++k}`, () => `Frage ${++k} :: Antwort <!--SR:!2027-01-0${1 + k % 9},3,250-->`, () => `Vorne ${++k}\n?\nHinten ${k}\n<!--SR:!2027-02-0${1 + k % 9},4,250-->`, () => `- Liste ${++k}\n\t- innen ${k}`, () => `\`\`\`js\ncode ${++k} :: x\n# kein Titel\n\`\`\``, () => `> Zitat ${++k}`, () => `| a${++k} | b |\n|---|---|\n| c | d |`, () => `[^1]: Fussnote ${++k}`, () => `- [ ] Aufgabe ${++k} 📅 2027-01-01`, () => '#flashcards/x', () => `Das ist ==lücke ${++k}==`, () => `Siehe [[A#Titel 1]] ${++k}`, () => '#andere/tag Wort ' + ++k, () => '1. eins\n2. zwei']
const note = (d: D) => { const nl = d.of(['\n', '\n', '\r\n']); return (d.of(['', '---\ntags: [flashcards]\n---\n', '\uFEFF', '---\ntags:\n  - flashcards/mathe\naliases: Anders\n---\n', '#flashcards\n\n']) + Array.from({ length: 1 + d.below(7) }, () => d.of(P)()).join(d.of(['\n\n', '\n\n', '\n'])) + d.of(['', '\n'])).replaceAll('\n', nl) }
const words = (t: string) => t.match(/[A-Za-zÄÖÜäöü]+ \d+/g) ?? []
const plans = (path: string, t: string) => parseNote(path, t, S).flatMap(q => q.cards.map(c => q.key.match(/\d+/)?.[0] + ' ' + (c.schedule?.due ?? '-')))
random('split and merge', 200, d => {
  const all = new Map([['A.md', note(d)], ['B.md', note(d)], ['F/C.md', note(d)]].map(([path, text]) => [path!, { path: path!, text: text! }]))
  const a = all.get('A.md')!.text
  const from = d.below(a.length), part = partOf('A.md', a, from, Math.min(a.length, from + d.below(80) + 1), S)
  if (part && !part.inline) {
    const r = splitNote(all as never, [], 'A.md', part, 'Neu.md', S)
    const rest = r.texts.get('A.md')!
    const miss = words(a).filter(w => !rest.includes(w) && !r.text.includes(w))
    if (miss.length) bad('split lost', { a, part, rest, neu: r.text, miss })
    const p0 = plans('A.md', a).filter(x => !x.endsWith('-')).sort().join(), p1 = [...plans('A.md', rest), ...plans('Neu.md', r.text)].filter(x => !x.endsWith('-')).sort().join()
    if (p0 !== p1) bad('split plans', { a, part, rest, neu: r.text, p0, p1 })
  }
  const m = mergeNotes(all as never, [], ['A.md', 'B.md', 'F/C.md'], S), t = m.texts.get('A.md')!
  const miss = [...all.values()].flatMap(n => words(n.text)).filter(w => !t.includes(w))
  if (miss.length) bad('merge lost', { a: [...all.values()].map(n => n.text), t, miss })
  const before = [...all.values()].flatMap(n => plans(n.path, n.text)).filter(x => !x.endsWith('-')).sort(), after = plans('A.md', t)
  if (before.some(x => !after.includes(x))) bad('merge plans', { a: [...all.values()].map(n => n.text), t, gone: before.filter(x => !after.includes(x)) })
  const c = copyText(a); if (words(a).some(w => !c.includes(w)) || c.includes('<!--SR')) bad('copy', { a, c })
})
random('board', 300, d => {
  const nl = d.of(['\n', '\r\n'])
  let t = ('---\nkanban-plugin: board\n---\n\n## Offen\n\n- [ ] a\n- [ ] b\n\tzwei\n\n## Leer\n\n## Fertig\n\n**Complete**\n- [x] c\n\n***\n\n## Archive\n\n- [x] alt\n\n%% kanban:settings\n```\n{"kanban-plugin":"board"}\n```\n%%').replaceAll('\n', nl)
  const tail = t.slice(t.indexOf('***'))
  let want = readBoard(t).map(l => l.cards.map(c => c.text))
  for (let i = 0; i < 8; i++) {
    const b = readBoard(t), refs = b.flatMap((l, lane) => l.cards.map((c, index) => ({ lane, index, text: c.text })))
    const op = d.below(4), old = t
    if (op === 0) { const lane = d.below(b.length), x = d.of(['neu ' + i, 'mehr\nZeilen ' + i, 'mit\n\nLücke', '- [ ] x', '## kein Titel']); t = addCard(t, lane, x); want[lane]!.push(x) }
    else if (refs.length) { const r = d.of(refs)
      if (op === 1) { t = removeCard(t, r); want[r.lane]!.splice(r.index, 1) }
      if (op === 2) { t = changeCard(t, r, 'anders ' + i); want[r.lane]![r.index] = 'anders ' + i }
      if (op === 3) { const to = d.below(b.length), at = d.below(b[to]!.cards.length + 1); t = moveCard(t, r, to, at); const [x] = want[r.lane]!.splice(r.index, 1); want[to]!.splice(to === r.lane && at > r.index ? at - 1 : at, 0, x!) } }
    const got = readBoard(t).map(l => l.cards.map(c => c.text))
    if (JSON.stringify(got) !== JSON.stringify(want)) return bad('board', { op, old, t, want, got })
    if (!t.endsWith(tail)) return bad('board tail', { old, t })
  }
})
random('tags and replacing', 300, d => {
  const t = note(d)
  const tags = (x: string) => { const l = x.replace(/^\uFEFF/, '').split(/\r?\n/), f = frontmatterLines(l); return [...frontmatterTags(l.slice(0, f)), ...inlineTags(l, f).map(y => y.tag)] }
  const next = renameTag(t, 'flashcards', 'karten');
  const want = [...new Set(tags(t).map(x => x.replace(/^#flashcards(?=\/|$)/, '#karten')))].sort().join(), got = [...new Set(tags(next))].sort().join()
  if (want !== got) bad('tag', { t, next, want, got })
  const look = { find: 'Text', replace: 'Wörter', matchCase: true, words: true, keepCase: false, folder: '' }
  const f = findAll([{ path: 'A.md', text: t }], look).found[0]
  if (f && replaced(t, f.places, look) !== t.replace(/\bText\b/g, 'Wörter')) bad('replace', { t })
})
random('repeating', 300, d => {
  const rule = d.of(['every day', 'every 3 days', 'every week on Monday, Friday', 'every month', 'every month on the 31st', 'every month on the last', 'every month on the last Friday', 'every year', 'every weekday', 'every 2 weeks on Sunday', 'every other month on the 1st, 15th', 'every month on the 5th Monday'])
  const r = readRule(rule); if (!r) return bad('rule', rule)
  let day = `2027-${String(1 + d.below(12)).padStart(2, '0')}-${String(1 + d.below(28)).padStart(2, '0')}`
  for (let i = 0; i < 20; i++) { const n = nextDay(r, day); if (!n || n <= day) return bad('next day', { rule, day, n }); day = n }
  const raw = `- [x] a 🔁 ${rule} 📅 ${day} ✅ 2027-01-01`; const n = nextTask(raw, '2027-01-01'); if (!n || !n.startsWith('- [ ] ') || n.includes('✅')) bad('next task', { raw, n })
})
random('editor', 60, d => {
  const text = note(d); const view = new EditorView({ state: createState(text, () => {}, () => {}), parent: document.body })
  try {
    if (getText(view.state) !== text) return bad('open', { text })
    const log: string[] = []
    for (let i = 0; i < 12; i++) {
      const len = view.state.doc.length, a = d.below(len + 1), b = d.chance(0.5) ? a : Math.min(len, a + d.below(40))
      view.dispatch({ selection: { anchor: d.chance(0.8) ? a : b, head: b } })
      const old = getText(view.state)
      const kind = d.below(5)
      if (kind === 0) { const x = d.of(toolbar); log.push(x.title); x.run(view) }
      else if (kind === 1) { const key = d.of(['Enter', 'Tab', 'Backspace', 'Delete', 'b', 'i', 'k', 'ArrowUp']); const mod = 'bik'.includes(key), shift = key === 'Tab' && d.chance(0.5) || key === 'ArrowUp'; log.push(key + shift); runScopeHandlers(view, new KeyboardEvent('keydown', { key, ctrlKey: mod, shiftKey: shift, altKey: key === 'ArrowUp' }), 'editor') }
      else if (kind === 2) { log.push('table'); d.of([insertTable, insertFootnote, ])(view) }
      else if (kind === 3) { log.push('type'); view.dispatch(view.state.replaceSelection(d.of(['x', '**', '\n', '`', '[[', 'ä😀', 'a\nb']))) }
      else { const next = old.replace(/Text/g, 'Anderes'); log.push('server'); replaceText(view, next); if (getText(view.state) !== next) return bad('server text', { old, next, got: getText(view.state) }) }
      const now = getText(view.state)
      if (text.includes('\r\n') && /[^\r]\n/.test(now)) return bad('line ends', { log, old, now })
      if (now.includes('undefined') || now.includes('NaN')) return bad('undefined', { log, old, now })
    }
    for (let i = 0; i < 200 && undoDepth(view.state); i++) undo(view)
    if (!log.includes('server') && getText(view.state) !== text) bad('undo', { log, text, got: getText(view.state) })
  } finally { view.destroy() }
})

random('tables in the editor', 200, d => {
  const cell = () => d.of(['a', '', 'b c', 'x\\|y', '[[N\\|al]]', '😀', '`c`', 'ü'])
  const width = 1 + d.below(4), row = () => '| ' + Array.from({ length: width }, cell).join(' | ') + ' |'
  const [top, bottom] = [d.of(['', 'Text\n\n', '# T\n']), d.of(['', '\n\nEnde', '\nEnde'])]
  const text = top + [row(), '|' + ' --- |'.repeat(width), ...Array.from({ length: d.below(4) }, row)].join('\n') + bottom
  const view = new EditorView({ state: createState(text, () => {}, () => {}), parent: document.body })
  try {
    for (let i = 0; i < 12; i++) {
      const doc = view.state.doc, lines = doc.toString().split('\n').map((l, n) => ({ l, n: n + 1 })).filter(x => x.l.includes('|'))
      if (!lines.length) return
      const line = doc.line(d.of(lines).n)
      view.dispatch({ selection: { anchor: line.from + d.below(line.length + 1) } })
      const p = tableAt(view.state)
      if (!p) return bad('no table', { doc: doc.toString(), line: line.number })
      const rows = p.table.rows.map(r => [...r])
      const op = d.below(7)
      const run = [addRow, addColumn, removeRow, removeColumn, nextCell, previousCell, changeAlign][op]!
      run(view)
      if (op === 0) rows.splice(p.row + 1, 0, p.table.align.map(() => ''))
      if (op === 1) for (const r of rows) r.splice(p.col + 1, 0, '')
      if (op === 2 && p.row > 0) rows.splice(p.row, 1)
      if (op === 3) for (const r of rows) r.splice(p.col, 1)
      if (op === 4 && p.col + 1 === p.table.align.length && p.row + 1 === rows.length) rows.push(p.table.align.map(() => ''))
      const now = getText(view.state)
      if (!now.startsWith(top) || !now.endsWith(bottom)) bad('around the table', { op, before: doc.toString(), now })
      if (op === 3 && p.table.align.length === 1) return
      const t = tableFrom(now.slice(top.length).split('\n'), 0)
      if (JSON.stringify(t?.table.rows) !== JSON.stringify(rows)) bad('table', { op, row: p.row, col: p.col, before: doc.toString(), now, want: rows, got: t?.table.rows })
    }
  } finally { view.destroy() }
})
