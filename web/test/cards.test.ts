import { describe, expect, it } from 'vitest'
import { noteFor } from '../src/cards/AskAi.tsx'
import { appendCards, cardText, exportNotes, htmlToMarkdown, planImport, type AnkiNote } from '../src/cards/convert.ts'
import { deckTree, reviewQueue, turnFor } from '../src/cards/deck.ts'
import { render } from '../src/cards/markdown.ts'
import { locate, parseNote, writeSchedule } from '../src/cards/parse.ts'
import { addDays, initialEase, today } from '../src/cards/schedule.ts'
import { DEFAULTS as S, readSettings, unsupported } from '../src/cards/settings.ts'
import type { Note } from '../src/vault.ts'

const parse = (text: string, s = S) => parseNote('Folder/Note.md', text, s)
const next = { due: '2027-01-05', interval: 11, ease: 270 }
const notes = (files: Record<string, string>) => ({
  notes: new Map<string, Note>(Object.entries(files).map(([path, text]) => [path, { path, text, base: null, rev: 1, seen: 0 }])),
})

const none = { questions: [], textOf: () => undefined }
const there = (files: Record<string, string>, s = S) => ({ questions: Object.entries(files).flatMap(([p, t]) => parseNote(p, t, s)), textOf: (p: string) => files[p] })

describe('finding cards', () => {
  it('needs a flashcard tag', () => {
    expect(parse('A::B')).toEqual([])
    expect(parse('`#flashcards`\n\nA::B')).toEqual([])
    expect(parse('#flashcardsx\n\nA::B')).toEqual([])
    expect(parse('#flashcards\n\nA::B')).toHaveLength(1)
    expect(parseNote('Drawing.excalidraw.md', '#flashcards\n\nA::B', S)).toEqual([])
  })
  it.each([
    ['tags: [flashcards/a, other]', ['flashcards/a']], ['tags: flashcards/a flashcards/b', ['flashcards/a', 'flashcards/b']],
    ['tags:\n  - "flashcards/a"\n  - x', ['flashcards/a']], ['tags: "#flashcards"', ['flashcards']],
  ])('reads frontmatter %j', (fm, decks) => {
    expect(parse(`---\n${fm}\n---\nQ::A`)[0]!.decks).toEqual(decks)
  })
  it('assigns decks by section and by question', () => {
    const q = parse('#flashcards/one\n\n## H\n\nA::B\n\n#flashcards/two\n\nC::D\n\n#flashcards/three E::F')
    expect(q.map(x => x.decks)).toEqual([['flashcards/one'], ['flashcards/two'], ['flashcards/three']])
    expect(q[2]!.cards[0]).toMatchObject({ front: 'E', back: 'F' })
    expect(q[0]!.headings).toEqual(['H'])
  })
  it('reads every card type', () => {
    const q = parse('#flashcards\n\nA:::B\n\nQ1\nQ2\n?\nA1\nA2\n\nX\n??\nY\n\nThe ==sun== and ==1;;moon;;night== ^id1\n')
    expect(q.map(x => [x.type, x.cards.map(c => [c.front, c.back])])).toEqual([
      ['reversed', [['A', 'B'], ['B', 'A']]],
      ['multi', [['Q1\nQ2', 'A1\nA2']]],
      ['multi-reversed', [['X', 'Y'], ['Y', 'X']]],
      ['cloze', expect.anything()],
    ])
    expect(q[3]!.cards[0]!.front).not.toContain('^id1')
  })
  it('leaves alone what it does not know', () => {
    const q = parse('#flashcards\n\nA::B\n<!--SR:!fsrs,1,2-->\n\nC::D\n<!--SR:!2027-01-01,3,250,suspended-->\n\nE:::F\n<!--SR:!2000-01-01,1,250!2026-01-01,3,250-->\n\n$\\cloze{x}$')
    expect(q.map(x => x.cards.map(c => [c.locked, c.schedule?.due]))).toEqual([
      [['unknown', undefined]], [['suspended', '2027-01-01']], [[null, undefined], [null, '2026-01-01']], expect.anything(),
    ])
    expect(q[3]!.cards.every(c => c.locked)).toBe(true)
  })
})

describe('writing schedules', () => {
  const write = (text: string, i = 0, s = S, nth = 0) => writeSchedule(text, parse(text, s)[nth]!, i, next, s)
  const C = '<!--SR:!2027-01-05,11,270-->'
  it('adds a comment below the card and changes nothing else', () => {
    expect(write('\uFEFF#flashcards\r\n\r\nA::B  \r\n\r\nend')).toBe(`\uFEFF#flashcards\r\n\r\nA::B\r\n${C}\r\n\r\nend`)
    expect(write('#flashcards\n\nA\n?\nB\n```\ncode\n```')).toBe(`#flashcards\n\nA\n?\nB\n\`\`\`\ncode\n\`\`\`\n${C}`)
  })
  it('changes only the segment of its own card', () => {
    expect(write('#flashcards\n\nA:::B', 1)).toContain('<!--SR:!2000-01-01,1,250!2027-01-05,11,270-->')
    expect(write('#flashcards\n\nA:::B\n<!--SR:!2026-01-01,3,250!fsrs,x!extra-->')).toContain('<!--SR:!2027-01-05,11,270!fsrs,x!extra-->')
  })
  it('follows the comment settings of the plugin', () => {
    const same = { ...S, cardCommentOnSameLine: true }
    expect(write('#flashcards\n\nA::B ^id', 0, same)).toBe(`#flashcards\n\nA::B ${C} ^id`)
    const callout = { ...S, useCalloutsForSchedulingComments: true }
    const once = write('#flashcards\n\nA::B\ntext', 0, callout)
    expect(once).toBe(`#flashcards\n\nA::B\n> [!sr|card-metadata] \n> ${C}\n\ntext`)
    expect(parse(once, callout)[0]).toMatchObject({ key: 'A::B', cards: [{ back: 'B', schedule: next }] })
  })
  it('finds the right card again after the note changed', () => {
    const before = '#flashcards\n\nA::B\n\nA::B\n\nC::D'
    const q = parse(before)[1]!
    const changed = 'new line\n\n' + writeSchedule(before, parse(before)[0]!, 0, next, S)
    expect(locate(changed, q, S)!.cards[0]!.schedule).toBeNull()
    expect(locate(changed.replaceAll('A::B', 'A::X'), q, S)).toBeNull()
  })
})

describe('reviewing', () => {
  const vault = notes({
    'a.md': '#flashcards/x/y\n\nA::B\n<!--SR:!2026-12-20,4,250-->\n\nC::D\n<!--SR:!2027-12-20,4,250-->\n\nE::F',
    'b.md': '#flashcards/z #flashcards/x\n\nG::H\n<!--SR:!2026-12-25,4,250-->',
  })
  const all = Object.values(Object.fromEntries(vault.notes)).flatMap(n => parseNote(n.path, n.text, S))
  const day = '2026-12-25'
  it('shows the headings of a note as subdecks', () => {
    const decks = (text: string, s = S) => parseNote('School/Web.md', text, s).map(q => q.decks[0])
    const note = '# Cards\n\n#flashcards/web\n\n## HTML & CSS\na::b\n\n### Forms\nc::d\n\n## TCP/IP `x`\ne::f\n#flashcards/other g::h\n'
    expect(decks(note)).toEqual(['flashcards/web/HTML & CSS', 'flashcards/web/HTML & CSS', 'flashcards/web/TCP\u2215IP x', 'flashcards/other'])
    // Cards above the first chapter stay in the deck itself.
    expect(decks('#flashcards/web\n\n# T\n\na::b\n\n## One\nc::d\n\n## Two\ne::f')).toEqual(['flashcards/web', 'flashcards/web/One', 'flashcards/web/Two'])
    // One chapter is none, and neither are those of notes without a topic, or if folders are decks.
    expect(decks('#flashcards/web\n\n# T\n\n## One\na::b\nc::d')).toEqual(['flashcards/web', 'flashcards/web'])
    expect(decks('#flashcards\n\n## One\na::b\n\n## Two\nc::d')).toEqual(['flashcards', 'flashcards'])
    expect(decks(note, { ...S, convertFoldersToDecks: true })).toEqual(['School', 'School', 'School', 'School'])
  })
  it('counts decks with their subdecks, and each card once in total', () => {
    const root = deckTree(all, day)
    expect(root).toMatchObject({ due: 2, fresh: 1, total: 4 })
    expect(root.children[0]!.children.map(d => [d.path, d.due, d.fresh])).toEqual([['flashcards/x', 2, 1], ['flashcards/z', 1, 0]])
  })
  it('asks due cards before new ones', () => {
    expect(reviewQueue(all, 'flashcards/x', day, S).map(i => i.q.key).at(-1)).toBe('E::F')
    expect(reviewQueue(all, 'flashcards/z', day, S)).toHaveLength(1)
  })
  it('passes over cards that were answered elsewhere', () => {
    expect(turnFor(vault, { q: all[0]!, index: 0 }, S, day)!.next.good).toMatchObject({ interval: 10, due: '2027-01-04' })
    expect(turnFor(vault, { q: all[1]!, index: 0 }, S, day)).toBeNull()
    expect(turnFor(notes({}), { q: all[0]!, index: 0 }, S, day)).toBeNull()
  })
  it('knows what day it is', () => {
    expect(today('00:00:00', new Date(2026, 11, 25, 0, 5))).toBe('2026-12-25')
    expect(today('04:00:00', new Date(2027, 0, 1, 3, 59))).toBe('2026-12-31')
    expect(addDays('2026-12-25', 10)).toBe('2027-01-04')
    expect(initialEase([], null, S)).toBe(250)
  })
  it('reads settings defensively and refuses unknown schedulers', () => {
    expect(readSettings({ baseEase: 'x', easyBonus: 2, flashcardTags: ['#k'] })).toEqual({ ...S, easyBonus: 2, flashcardTags: ['#k'] })
    expect(unsupported(S)).toBeNull()
    expect(unsupported({ ...S, algorithm: 'FSRS' })).toBeNull()
    expect(unsupported({ ...S, algorithm: 'SM-20' })).toMatch(/SM-20/)
    for (const bad of [0, 7, -1]) expect(readSettings({ fsrsDesiredRetention: bad }).fsrsDesiredRetention).toBe(0.9)
    expect(unsupported({ ...S, dataStore: 'PLUGIN_DATA' })).toBeTruthy()
  })
})

describe('showing cards', () => {
  it('never lets notes or the AI inject HTML', () => {
    const html = render('<img src=x onerror=alert(1)> [a](javascript:alert(1)) ![x](https://evil.example/p.png) <script>1</script>\n\n$<img src=x>$')
    expect(html).not.toMatch(/<img|<script|href="javascript/)
  })
  it('renders formatting, links and formulas', () => {
    expect(render('**a** ==b== x<br>y [[N|alias]] [[Gone]]', { note: t => (t === 'N' ? '#/N.md' : null) }))
      .toBe('<p><strong>a</strong> <mark>b</mark> x<br>\ny <a href="#/N.md">alias</a> Gone</p>\n')
    expect(render('$a_1 * b_1 * c$')).toBe('<p><span class="math" data-tex="a_1 * b_1 * c">a_1 * b_1 * c</span></p>\n')
  })
})

describe('Anki', () => {
  it.each([
    ['<div>a</div><div><b>b </b>c</div>', 'a\n**b** c'], ['1 &lt; 2 &amp; *x*', '1 &lt; 2 & \\*x\\*'],
    ['\\(a_1\\) and \\[x<br>y\\]', '$a_1$ and $$x y$$'], ['<ul><li>a</li><li>b</li></ul>', '- a\n- b'],
    ['<pre>if (a) {\n\n  b::c\n}</pre>', '```\nif (a) {\n\n  b::c\n}\n```'], ['<img src="p.png">[sound:a.mp3]', '[image: p.png] [audio: a.mp3]'],
    ['<a href="https://x.example/a(b)">t</a> <a href="javascript:x">u</a>', '[t](https://x.example/a%28b%29) u'], ['#tag snake_case', '\\#tag snake_case'],
  ])('converts %j', (html, md) => { expect(htmlToMarkdown(html)).toBe(md) })

  it.each([
    ['Q', 'A'], ['Q:', ':A'], ['std::vector', 'a:::b'], ['two\n\nlines', 'x'], ['`a::b`', 'c'], ['?', '??'], ['a\n?\nb', 'c'],
    ['==x==', 'y'], ['#tag?', 'z'], ['```\na::b\n\n?\n```', 'code'], ['- a\n- b', '<!-- x'],
  ])('writes %j / %j so that it reads back as one card', (front, back) => {
    for (const kind of ['basic', 'reversed'] as const) {
      const text = cardText(kind, front, back, [next, null], S)
      if (!text) { expect(front).toMatch(/```/); continue }
      const [q, ...more] = parse(`#flashcards\n\nbefore\n\n${text}\n\nafter`)
      expect(more).toEqual([])
      expect(q!.cards).toHaveLength(kind === 'basic' ? 1 : 2)
      expect(q!.cards[0]!.schedule).toEqual(next)
      const shown = (s: string) => render(s).replace(/\s+/g, ' ')
      if (!front.startsWith('#')) expect(shown(q!.cards[0]!.front)).toBe(shown(front.replace(/\n\n/g, '\n')))
    }
  })

  const anki = (n: Partial<AnkiNote>): AnkiNote => ({ deck: 'Top::Sub deck/x', kind: 'basic', front: 'Q', back: 'A', schedules: [null], ...n })
  it('imports a deck once, with schedules and clozes', () => {
    const deck = [
      anki({ schedules: [next] }), anki({ kind: 'reversed', front: 'a', back: 'b', schedules: [null, next] }),
      anki({ kind: 'cloze', front: 'The {{c1::sun::star}}, {{c3::two<br>lines}}', back: 'extra::info', schedules: [null, null, next] }),
      anki({ kind: 'cloze', front: '{{c1::a {{c2::b}}}}' }), anki({ front: '' }),
    ]
    const plan = planImport(deck, none, p => p === 'Flashcards/Top/Sub deck-x.md', S)
    expect(plan).toMatchObject({ cards: 5, known: 0, skipped: 2, files: [{ path: 'Flashcards/Top/Sub deck-x 2.md' }] })
    const q = parseNote(plan.files[0]!.path, plan.files[0]!.text, S)
    expect(q.map(x => [x.type, x.cards.map(c => c.schedule?.due ?? null)])).toEqual([
      ['basic', ['2027-01-05']], ['reversed', [null, '2027-01-05']], ['cloze', [null, '2027-01-05']],
    ])
    expect(q[0]!.decks).toEqual(['flashcards/Top/Sub-deck-x'])
    expect(planImport(deck, there({ [plan.files[0]!.path]: plan.files[0]!.text }), () => false, S)).toMatchObject({ files: [], changes: [], known: 5, skipped: 2 })
  })
  describe('importing again', () => {
    const PATH = 'Flashcards/Top/Sub deck-x.md'
    const deck = [
      anki({ guid: 'g::1', front: 'one', back: 'eins', schedules: [next] }), anki({ guid: 'g::2', front: 'two', back: 'zwei<br>line' }),
      anki({ guid: 'g::3', kind: 'cloze', front: 'The {{c1::sun}} and {{c2::moon}}', back: 'extra', schedules: [null, next] }), anki({ guid: 'g::4', front: 'code', back: '<pre>x</pre>' }),
    ]
    const first = planImport(deck, none, () => false, S).files[0]!.text
    const again = (notes: AnkiNote[], text: string, s = S) => planImport(notes, there({ [PATH]: text }, s), () => true, s)
    it('knows the cards by an id at their end', () => {
      expect(first).toMatch(/^one::eins \^anki-[a-z0-9]+-[a-z0-9]+\n<!--SR:!2027-01-05,11,270-->$/m)
      expect(parseNote(PATH, first, S).map(q => q.cards.map(c => c.back.replace(/[\uE000-\uE003]/g, '')))).toEqual([['eins'], ['zwei\nline'], ['The sun and moon', 'The sun and moon'], ['```\nx\n```']])
      expect(again(deck, first)).toMatchObject({ files: [], changes: [], cards: 0, updated: 0, known: 5 })
    })
    it('takes over what was changed in Anki, and keeps the schedule of Topaz', () => {
      const learned = first.replace('!2027-01-05,11,270-->\n\ntwo', '!2027-03-03,40,290-->\n\ntwo')
      const plan = again([{ ...deck[0]!, back: 'EINS', schedules: [{ due: '2026-01-01', interval: 1, ease: 130 }] }, deck[1]!, { ...deck[2]!, front: 'A {{c1::sun}} and a {{c2::moon}}' }], learned)
      expect(plan).toMatchObject({ files: [], cards: 0, updated: 3, known: 1, both: 0 })
      const text = plan.changes[0]!.text
      expect(text).toMatch(/^one::EINS \^anki-\S+\n<!--SR:!2027-03-03,40,290-->$/m)
      expect(text).toMatch(/^A ==1;;sun== and a ==2;;moon== \^anki-\S+\n<!--SR:!2000-01-01,1,250!2027-01-05,11,270-->\n\nextra$/m)
      expect(again([{ ...deck[0]!, back: 'EINS' }], text)).toMatchObject({ changes: [], known: 1 })
    })
    it('never overwrites what was changed here', () => {
      const mine = first.replace('one::eins', 'one::my own words')
      expect(again(deck, mine)).toMatchObject({ files: [], changes: [], known: 5, both: 0 })
      expect(again([{ ...deck[0]!, back: 'EINS' }], mine)).toMatchObject({ files: [], changes: [], updated: 0, both: 1 })
    })
    it('gives cards from before an id, and only once', () => {
      const old = '#flashcards/x\r\n\r\n- a\r\n\r\none::eins\r\n<!--SR:!2027-01-05,11,270,suspended-->\r\n\r\none::eins'
      const plan = again(deck.slice(0, 1), old)
      expect(plan).toMatchObject({ files: [], cards: 0, updated: 0, known: 1 })
      expect(plan.changes[0]!.text).toMatch(/^#flashcards\/x\r\n\r\n- a\r\n\r\none::eins \^anki-\S+\r\n<!--SR:!2027-01-05,11,270,suspended-->\r\n\r\none::eins$/)
      expect(again(deck.slice(0, 1), plan.changes[0]!.text)).toMatchObject({ files: [], changes: [] })
    })
    it('leaves alone what has something else in between, or another id', () => {
      const odd = '#flashcards\n\ntwo\n<!-- my remark -->\n?\nzwei\nline\n\none::eins ^mine'
      expect(again(deck.slice(0, 2), odd)).toMatchObject({ files: [], changes: [], known: 2 })
    })
    it.each([['on the same line', { cardCommentOnSameLine: true }], ['in a box', { useCalloutsForSchedulingComments: true }], ['with an end marker', { multilineCardEndMarker: '+++' }]])('works with schedules %s', (_, more) => {
      const s = { ...S, ...more }
      let text = planImport(deck, none, () => false, s).files[0]!.text
      const q = parseNote(PATH, text, s)[1]!
      text = writeSchedule(text, q, 0, next, s)
      expect(again(deck, text, s)).toMatchObject({ files: [], changes: [], known: 5 })
      const plan = again([{ ...deck[1]!, back: 'ZWEI' }], text, s)
      expect(plan).toMatchObject({ updated: 1, both: 0 })
      const after = parseNote(PATH, plan.changes[0]!.text, s)
      expect(after.map(x => x.cards[0]!.schedule)).toEqual(parseNote(PATH, text, s).map(x => x.cards[0]!.schedule))
      expect(after[1]!.cards[0]!.back).toBe('ZWEI')
    })
  })
  it('keeps subdecks apart if folders are decks', () => {
    const s = { ...S, convertFoldersToDecks: true }
    const deck = [anki({ deck: 'Web' }), anki({ deck: 'Web::HTML & CSS', front: 'b' }), anki({ deck: 'Web::React', front: 'c' })]
    const plan = planImport(deck, none, () => false, s)
    expect(plan.files.map(f => f.path)).toEqual(['Flashcards/Web/Web.md', 'Flashcards/Web/HTML & CSS/HTML & CSS.md', 'Flashcards/Web/React/React.md'])
    const web = deckTree(plan.files.flatMap(f => parseNote(f.path, f.text, s)), '2026-12-27').children[0]!.children[0]!
    expect([web.name, web.total, web.children.map(d => [d.name, d.total])]).toEqual(['Web', 3, [['HTML & CSS', 1], ['React', 1]]])
  })
  it('shows subdecks of notes that were imported into one folder', () => {
    const s = { ...S, convertFoldersToDecks: true }
    const deck = (path: string, tag: string) => parseNote(path, `---\ntags:\n  - ${tag}\n---\nQ::A`, s)[0]!.decks
    expect(deck('Flashcards/Web/HTML & CSS.md', 'flashcards/Web/HTML-CSS')).toEqual(['Flashcards/Web/HTML & CSS'])
    expect(deck('Flashcards/Web/React 2.md', 'flashcards/Web/React')).toEqual(['Flashcards/Web/React'])
    expect(deck('Flashcards/Web/React/React 2.md', 'flashcards/Web/React')).toEqual(['Flashcards/Web/React'])
    // Other notes follow the plugin: the folder is the deck.
    expect(deck('School/Cells.md', 'flashcards/biology')).toEqual(['School'])
    expect(deck('School/Cells.md', 'flashcards')).toEqual(['School'])
  })
  it('keeps images and audio in both directions', () => {
    const media = { 'my%20sun.png': 'Flashcards/media/my sun.png', 'a.mp3': 'Flashcards/media/a.mp3' }
    const plan = planImport([anki({ front: '<img src="my%20sun.png">', back: 'x [sound:a.mp3] <img src="gone.png">' })], none, () => false, S, media)
    expect(plan.files[0]!.text).toContain('![[Flashcards/media/my sun.png]]::x ![[Flashcards/media/a.mp3]] [image: gone.png]')
    const q = parse('#flashcards\n\n![[a/p.png|80]] ![x](b/p.png)::![[s.mp3]] ![](https://x.example/i.png)')
    const out = exportNotes(q, S, t => (t.startsWith('http') ? null : t))
    expect(out.media).toEqual([{ name: 'p.png', path: 'a/p.png' }, { name: 'p-2.png', path: 'b/p.png' }, { name: 's.mp3', path: 's.mp3' }])
    expect(out.notes[0]).toMatchObject({ front: '<img src="p.png" alt="p.png" width="80"> <img src="p-2.png" alt="p.png">', back: '[sound:s.mp3] <a href="https://x.example/i.png" target="_blank" rel="noopener noreferrer">[image]</a>' })
    expect(render(q[0]!.cards[0]!.front, { file: t => '/api/attachment?path=' + t })).toContain('<img src="/api/attachment?path=a/p.png" alt="p.png" width="80">')
  })
  it('exports questions as Anki HTML', () => {
    const out = exportNotes(parse('#flashcards/x\n\n**Q** $a<b$::A\n<!--SR:!2027-01-05,11,270-->\n\nThe ==sun=='), S)
    expect(out.notes).toMatchObject([
      { deck: 'flashcards::x', kind: 'basic', front: '<strong>Q</strong> \\(a&lt;b\\)', back: 'A', schedules: [next] },
      { kind: 'cloze', front: 'The {{c1::sun}}', back: '', schedules: [null] },
    ])
  })
  it('exports clozes as one note that reads back the same', () => {
    const text = '#flashcards\n\nThe ==3;;**sun**;;star== and ==1;;$a_{b_{c}}$==, ==3;;std::map== {{x}}\n<!--SR:!2027-01-05,11,270-->'
    const other = { ...S, singleLineCardSeparator: '>>', singleLineReversedCardSeparator: '>>>' }
    const [n, ...more] = exportNotes(parse(text, other), other).notes
    expect(more).toEqual([])
    expect(n).toMatchObject({ kind: 'cloze', front: 'The {{c2::<strong>sun</strong>::star}} and {{c1::\\(a_{b_{c}&#125;\\)}}, {{c2::std:&#58;map}} {&#123;x}}', schedules: [next, null] })
    const back = planImport([n!], none, () => false, other).files[0]!.text
    expect(back).toContain('The ==2;;**sun**;;star== and ==1;;$a_{b_{c}}$==, ==2;;std::map== {{x}}')
    // Clozes that overlap have no counterpart, so each card is one of its own.
    expect(exportNotes(parse('#flashcards\n\nA ==a;;b== ==ash;;c=='), S).notes.map(x => x.kind)).toEqual(['basic', 'basic', 'basic'])
  })
  it('exports the same ids as before, also for cards with an id of Anki', () => {
    const id = (text: string) => exportNotes(parse(text), S).notes[0]!.id
    expect(id('#flashcards\n\nA::B ^anki-1-2')).toBe('Folder/Note.md\nA\n0')
    expect(id('#flashcards\n\nA::B')).toBe('Folder/Note.md\nA\n0')
  })
})

describe('adding cards to a note', () => {
  it('adds a tag only where one is missing, and keeps line breaks', () => {
    expect(appendCards('n.md', 'text\r\n', ['A::B', 'C::D'], S)).toBe('text\r\n\r\n#flashcards\r\n\r\nA::B\r\n\r\nC::D\r\n')
    expect(appendCards('n.md', '#flashcards/x\n\nQ::A', ['A::B'], S)).toBe('#flashcards/x\n\nQ::A\n\nA::B\n')
    expect(appendCards('n.md', '', ['A::B'], S)).toBe('#flashcards\n\nA::B\n')
  })
  it('refuses when the cards would vanish in an open code block', () => {
    expect(() => appendCards('n.md', '```\ncode', ['A::B'], S)).toThrow(/code block/)
  })
})

it('sends the AI the note without schedules, or the part around the card', () => {
  expect(noteFor('A::B\n<!--SR:!2027-01-05,11,270-->\nx', 0)).toEqual({ note: 'A::B\nx', excerpt: false })
  const long = Array.from({ length: 9000 }, (_, i) => `line ${i}`).join('\n')
  const at = long.indexOf('line 5000')
  const r = noteFor(long, at)
  expect(r.excerpt).toBe(true)
  expect(r.note).toContain('line 5000\n')
  expect(r.note.length).toBeLessThanOrEqual(30_000)
  expect(noteFor('x'.repeat(50_000), 40_000).note).toHaveLength(30_000)
})
describe('what random tests found', () => {
  it('gives a schedule to the right card if there is no empty line between two', () => {
    const text = '#flashcards\n\nA::B <!--SR:!2027-01-01,3,250-->\nThe ==sun== is a star\n\nEnd'
    const after = writeSchedule(text, parse(text)[1]!, 0, next, S)
    expect(parse(after).map(q => q.cards[0]!.schedule?.due)).toEqual(['2027-01-01', '2027-01-05'])
    expect(after).toContain('A::B <!--SR:!2027-01-01,3,250-->\nThe ==sun== is a star')
  })
  it('does not lose a schedule in a comment below the card', () => {
    const text = '#flashcards\n\nFront\n?\nBack\n<!-- two\nlines -->\n\nEnd'
    expect(parse(writeSchedule(text, parse(text)[0]!, 0, next, S))[0]!.cards[0]!.schedule?.due).toBe('2027-01-05')
  })
})
