import { t } from '../i18n.ts'
import { mediaKind, nameOf } from '../links.ts'
import { renderForAnki } from './markdown.ts'
import { parseNote, type Question } from './parse.ts'
import type { Schedule } from './schedule.ts'
import type { CardSettings } from './settings.ts'

type Kind = 'basic' | 'reversed' | 'cloze'
export interface AnkiNote { deck: string; kind: Kind; front: string; back: string; schedules: (Schedule | null)[] }
export interface ExportNote extends AnkiNote { id: string }

const entity = (c: string) => `&#${c.codePointAt(0)};`

/** Runs `fn` on Markdown, but not on code or formulas in it. */
const outsideCode = (md: string, fn: (s: string) => string) =>
  md.split(/(^(?:```|~~~)[\s\S]*?^(?:```|~~~)$|`[^`\n]+`|\$\$[\s\S]+?\$\$)/m).map((part, i) => (i % 2 ? part : fn(part))).join('')

/** Blank lines would end the card, except inside a code block. */
function dropBlankLines(md: string): string {
  let fence = false
  return md.split(/\r?\n/).filter(l => {
    if (/^(```|~~~)/.test(l)) fence = !fence
    return fence || l.trim() !== ''
  }).map(l => l.trimEnd()).join('\n')
}

const comment = (schedules: (Schedule | null)[], s: CardSettings) => (schedules.some(Boolean)
  ? `<!--SR:${schedules.map(x => (x ? `!${x.due},${x.interval},${x.ease}` : `!2000-01-01,1,${s.baseEase}`)).join('')}-->` : '')

/**
 * Text of a flashcard for a note. Null if the content cannot be written so that it reads back as the same card.
 */
export function cardText(kind: Kind, front: string, back: string, schedules: (Schedule | null)[], s: CardSettings): string | null {
  const separators = [s.singleLineReversedCardSeparator, s.singleLineCardSeparator].filter(Boolean)
  const alone = [s.multilineCardSeparator, s.multilineReversedCardSeparator, s.multilineCardEndMarker].filter(Boolean)
  const guard = (md: string) => outsideCode(dropBlankLines(md.trim()), part => {
    for (const sep of separators) part = part.replaceAll(sep, () => entity(sep[0]!) + sep.slice(1))
    // The shorter separator can still be left at the end of a longer run.
    for (const sep of separators) while (part.includes(sep)) part = part.replace(sep, () => entity(sep[0]!) + sep.slice(1))
    return part.split('\n').map(l => (alone.includes(l.trim()) ? entity(l.trim()[0]!) + l.trim().slice(1) : l)).join('\n').replace(/<!--/g, '&lt;!--')
  })
  // A leading "#word" would be read as the deck of the card.
  let [q, a] = [guard(front).replace(/^#(?=[^\s#])/, '\\#'), guard(back)]
  if (!q || (!a && kind !== 'cloze')) return null
  const end = s.multilineCardEndMarker ? '\n' + s.multilineCardEndMarker : ''
  const srs = comment(schedules, s)
  let text: string
  if (kind === 'cloze') text = q + (srs && '\n' + srs) + end + (a && '\n\n' + a)
  else {
    const both = kind === 'reversed'
    const inline = !/\n/.test(q + a) && !/^(```|~~~)/.test(q) && !separators.some(sep => (q + a).includes(sep))
    if (inline) {
      const sep = both ? s.singleLineReversedCardSeparator : s.singleLineCardSeparator
      if (q.endsWith(sep[0]!)) q = q.slice(0, -1) + entity(sep[0]!)
      if (a.startsWith(sep[0]!)) a = entity(sep[0]!) + a.slice(1)
      text = q + sep + a + (srs && '\n' + srs)
    } else text = `${q}\n${both ? s.multilineReversedCardSeparator : s.multilineCardSeparator}\n${a}${srs && '\n' + srs}${end}`
  }
  // Trust only what reads back as exactly one card of the right kind.
  const read = parseNote('Check/check.md', `${s.flashcardTags[0]}\n\n${text}\n`, { ...s, flashcardFoldersToIgnore: [] })
  const type = read[0]?.type.replace('multi-reversed', 'reversed').replace('multi', 'basic')
  if (read.length !== 1 || type !== kind) return null
  const cards = read[0]!.cards
  const same = kind === 'cloze' ? cards.length > 0 : cards[0]!.front === q.trim() && cards[0]!.back === a.trim()
  return same ? text : null
}

/** Adds cards at the end of a note, with a flashcard tag if the note has none. */
export function appendCards(path: string, text: string, cards: string[], s: CardSettings): string {
  const nl = text.includes('\r\n') ? '\r\n' : '\n'
  const add = (tag: string) => {
    const body = text.trimEnd()
    return (body && body + nl + nl) + [...(tag ? [tag] : []), ...cards].join('\n\n').replaceAll('\n', nl) + nl
  }
  const before = parseNote(path, text, s).length
  for (const tag of ['', s.flashcardTags[0]!]) {
    const next = add(tag)
    if (parseNote(path, next, s).length === before + cards.length) return next
  }
  throw new Error(t`The cards cannot be added at the end of this note. Check it for an unclosed code block or comment.`)
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rarr: '→', larr: '←', times: '×', deg: '°', middot: '·', bull: '•', laquo: '«', raquo: '»', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', eacute: 'é', egrave: 'è', agrave: 'à', ntilde: 'ñ' }
const decode = (s: string) => s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (m, d, h, n) => {
  if (n) return NAMED[n] ?? m
  const code = d ? Number(d) : parseInt(h, 16)
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m
})

const [OPEN, NUMBER_END, HINT, CLOSE] = ['\uE020', '\uE021', '\uE022', '\uE023']

/** Reference in an Anki note -> path of the imported file. */
export type MediaPaths = Record<string, string>

/** Anki's HTML as Markdown. Formatting without a Markdown counterpart is dropped, text never. */
export function htmlToMarkdown(html: string, media: MediaPaths = {}): string {
  const file = (ref: string, what: string) => (Object.hasOwn(media, ref) ? ` ${keep(`![[${media[ref]}]]`)} ` : ` [${what}: ${ref}] `)
  const kept: string[] = []
  const keep = (s: string) => `\uE030${kept.push(s) - 1}\uE031`
  let s = html.replace(/<(style|script)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/gi, '').replace(/\r\n?/g, '\n')
  const plain = (x: string) => decode(x.replace(/<br\s*\/?>|<\/div>/gi, '\n').replace(/<[^>]*>/g, ''))
  s = s.replace(/\\\[([\s\S]*?)\\\]|\[\$\$\]([\s\S]*?)\[\/\$\$\]/g, (_, a, b) => keep(`$$${plain(a ?? b).trim().replace(/\n+/g, ' ')}$$`))
    .replace(/\\\(([\s\S]*?)\\\)|\[\$\]([\s\S]*?)\[\/\$\]/g, (_, a, b) => keep(`$${plain(a ?? b).trim().replace(/\n+/g, ' ')}$`))
    .replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_, x) => `\n${keep('```\n' + plain(x).replace(/^\n+|\s+$/g, '').replaceAll('```', "'''") + '\n```')}\n`)
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_, x) => { const t = plain(x).replace(/\s+/g, ' ').replaceAll('`', "'").trim(); return t && keep('`' + t + '`') })
    .replace(/<img\b[^>]*?src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>/gi, (_, a, b, c) => file(a ?? b ?? c, 'image'))
    .replace(/\[sound:([^\]]+)\]/g, (_, ref) => file(ref, 'audio'))
    // Line breaks in the source only separate words, as on a web page.
    .replace(/\n+/g, ' ')
  const text = (t: string) => decode(t)
    .replace(/\\|\*|`|\$|~(?=~)|=(?==)|\[(?=\[)/g, c => (c === '=' ? '&#61;' : '\\' + c))
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '\\_')
    .replace(/\](?=\()/g, '\\]').replace(/#(?=[\p{L}\p{N}_/#-])/gu, '\\#').replace(/</g, '&lt;')
  let out = ''
  const links: string[] = []
  for (const part of s.split(/(<\/?[a-zA-Z][^>]*>)/)) {
    const tag = /^<(\/?)([a-zA-Z][a-zA-Z0-9]*)/.exec(part)
    if (!tag) { out += text(part); continue }
    const close = tag[1] === '/'
    switch (tag[2]!.toLowerCase()) {
      case 'b': case 'strong': out += close ? '\uE041' : '\uE040'; break
      case 'i': case 'em': out += close ? '\uE043' : '\uE042'; break
      case 'br': case 'div': case 'p': case 'ul': case 'ol': case 'tr': case 'table': case 'blockquote':
      case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6': case 'hr': out += '\n'; break
      case 'li': out += close ? '' : '\n- '; break
      case 'td': case 'th': out += close ? ' | ' : ''; break
      case 'a': {
        if (close) { const href = links.pop(); if (href) out += `](${href})`; break }
        const href = decode(/href\s*=\s*["']?([^"'\s>]+)/i.exec(part)?.[1] ?? '').replace(/[()]/g, c => (c === '(' ? '%28' : '%29'))
        const ok = /^(https?|mailto):/i.test(href)
        links.push(ok ? href : '')
        if (ok) out += '['
      }
    }
  }
  // Emphasis marks must touch the text and stay on one line.
  for (const [open, close, mark] of [['\uE040', '\uE041', '**'], ['\uE042', '\uE043', '*']] as const) {
    out = out.replace(new RegExp(`${open}([^${open}${close}]*)${close}`, 'g'), (_, x: string) =>
      x.split('\n').map(l => l.replace(/^(\s*)(.*?)(\s*)$/, (_m, a, b, c) => (b ? a + mark + b + mark + c : a + c))).join('\n'))
  }
  out = out.replace(/[\uE040-\uE043]/g, '')
  return out.split('\n').map(l => l.replace(/[ \t\u00A0]+/g, ' ').trim().replace(/^(#+)(?=\s)/, '\\$1')).filter(Boolean).join('\n')
    .replace(/\uE030(\d+)\uE031/g, (_, i) => kept[Number(i)]!)
}

function clozeToMarkdown(html: string, media: MediaPaths): string | null {
  const marked = html.replace(/\{\{c(\d+)::((?:(?!\{\{c\d+::)[\s\S])*?)\}\}/g, (_, n, body: string) => {
    const at = body.lastIndexOf('::')
    return OPEN + n + NUMBER_END + (at < 0 ? body : body.slice(0, at)) + (at < 0 ? '' : HINT + body.slice(at + 2)) + CLOSE
  })
  // Clozes inside clozes have no counterpart.
  if (/\{\{c\d+::/.test(marked)) return null
  const clean = (x: string) => x.trim().replace(/\n/g, '<br>').replace(/;(?=;)/g, '&#59;')
  return htmlToMarkdown(marked, media).replace(new RegExp(`${OPEN}(\\d+)${NUMBER_END}([^${CLOSE}]*)${CLOSE}`, 'g'), (_, n, body: string) => {
    const [answer = '', hint] = body.split(HINT)
    return `==${n};;${clean(answer)}${hint ? ';;' + clean(hint) : ''}==`
  })
}

/** Closes gaps in cloze numbers (c1, c3), which would become empty cards. */
function renumber(n: AnkiNote): AnkiNote {
  const used = [...new Set([...n.front.matchAll(/\{\{c(\d+)::/g)].map(m => Number(m[1])))].sort((a, b) => a - b)
  return {
    ...n, front: n.front.replace(/\{\{c(\d+)::/g, (_, c) => `{{c${used.indexOf(Number(c)) + 1}::`),
    schedules: used.map(c => n.schedules[c - 1] ?? null),
  }
}

export interface ImportPlan { files: { path: string; text: string }[]; cards: number; known: number; skipped: number }

/** Turns an Anki deck into notes, one per deck. */
export function planImport(notes: AnkiNote[], existing: Set<string>, taken: (path: string) => boolean, s: CardSettings, media: MediaPaths = {}): ImportPlan {
  const decks = new Map<string, string[]>()
  const known = new Set(existing)
  const plan: ImportPlan = { files: [], cards: 0, known: 0, skipped: 0 }
  for (const raw of notes) {
    const n = raw.kind === 'cloze' ? renumber(raw) : raw
    const front = n.kind === 'cloze' ? clozeToMarkdown(n.front, media) : htmlToMarkdown(n.front, media)
    const back = htmlToMarkdown(n.back, media)
    const text = front === null ? null : cardText(n.kind, front, back, n.schedules, s)
    if (!text) { plan.skipped++; continue }
    const key = text.replace(/\n<!--SR:.*?-->/, '')
    const count = n.kind === 'reversed' ? 2 : n.kind === 'cloze' ? n.schedules.length : 1
    if (known.has(key.split('\n\n')[0]!) || known.has(key)) { plan.known += count; continue }
    known.add(key)
    plan.cards += count
    const list = decks.get(n.deck)
    if (list) list.push(text)
    else decks.set(n.deck, [text])
  }
  const used = new Set<string>()
  for (const [deck, cards] of decks) {
    const parts = deck.split('::').map(p => p.trim()).filter(Boolean)
    const tag = [s.flashcardTags[0]!.replace(/^#/, ''), ...parts.map(p => p.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '') || 'deck')].join('/')
    const folder = ['Flashcards', ...parts.map(p => p.replace(/[\\/:*?"<>|#^[\]\p{Cc}]+/gu, '-').replace(/^\.+/, '').replace(/[. ]+$/, '').slice(0, 80) || 'Deck')].join('/')
    // If the plugin takes the folders as decks, notes in the same folder would all be one deck.
    const file = s.convertFoldersToDecks ? `${folder}/${folder.split('/').at(-1)}` : folder
    // Very long notes are slow to edit on a phone.
    for (let i = 0; i < cards.length; i += 500) {
      let path = file + '.md'
      for (let n = 2; taken(path) || used.has(path.toLowerCase()); n++) path = `${file} ${n}.md`
      used.add(path.toLowerCase())
      plan.files.push({ path, text: `---\ntags:\n  - ${tag}\n---\n# ${nameOf(path)}\n\n${cards.slice(i, i + 500).join('\n\n')}\n` })
    }
  }
  return plan
}

export interface AnkiExport { notes: ExportNote[]; media: { name: string; path: string }[] }

/** Cards for an Anki deck, with the files they show. Each cloze becomes a card of its own. */
export function exportNotes(questions: Question[], findFile: (target: string, source: string) => string | null = () => null): AnkiExport {
  const out: ExportNote[] = []
  const names = new Map<string, string>()
  const used = new Set<string>()
  // Anki keeps all files in one folder, so names must be unique.
  const fileFor = (source: string) => (target: string) => {
    const path = mediaKind(target) && findFile(target, source)
    if (!path) return null
    let name = names.get(path)
    if (!name) {
      const base = path.split('/').at(-1)!
      name = base
      for (let n = 2; used.has(name.toLowerCase()); n++) name = base.replace(/(\.[^.]*)$/, `-${n}$1`)
      used.add(name.toLowerCase())
      names.set(path, name)
    }
    return name
  }
  for (const q of questions) {
    const deck = q.decks[0]!.split('/').join('::')
    const schedule = (i: number) => {
      const c = q.cards[i]
      return c?.schedule && !c.locked ? c.schedule : null
    }
    const add = (kind: 'basic' | 'reversed', i: number, schedules: (Schedule | null)[]) => {
      const c = q.cards[i]!
      out.push({ deck, kind, id: `${q.path}\n${c.front}\n${q.nth}`, front: renderForAnki(c.front, fileFor(q.path)), back: renderForAnki(c.back, fileFor(q.path)), schedules })
    }
    if (q.type.endsWith('reversed')) add('reversed', 0, [schedule(0), schedule(1)])
    else q.cards.forEach((_, i) => add('basic', i, [schedule(i)]))
  }
  return { notes: out, media: [...names].map(([path, name]) => ({ name, path })) }
}
