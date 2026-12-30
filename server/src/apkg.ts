/** Reads and writes Anki deck packages. An .apkg is a zip file with an SQLite database in it. */
import { unzipSync, zipSync } from 'fflate'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { zstdDecompressSync } from 'node:zlib'

export class ApkgError extends Error {}

export interface AnkiSchedule { due: string; interval: number; ease: number }
export interface ImportedNote {
  /** Anki's own id of the note. It stays the same when the note is changed there. */
  guid: string
  deck: string
  kind: 'basic' | 'reversed' | 'cloze'
  /** Anki's HTML. For cloze notes, `front` holds the text with {{c1::...}}. */
  front: string
  back: string
  /** One per card, null if the card is new. */
  schedules: (AnkiSchedule | null)[]
}
export interface ExportNote {
  deck: string
  /** For cloze notes, `front` holds the text with {{c1::...}}, and there is one schedule for each number. */
  kind: 'basic' | 'reversed' | 'cloze'
  /** Stays the same between exports, so Anki updates the note instead of adding it twice. */
  id: string
  front: string
  back: string
  schedules: (AnkiSchedule | null)[]
}
/** Whether these cards, which came from a browser, can be written into a deck. */
export function isExport(notes: unknown): notes is ExportNote[] {
  const isText = (v: unknown) => typeof v === 'string'
  const isSchedule = (s: any) => s === null || (/^\d{4}-\d\d-\d\d$/.test(s?.due) && !Number.isNaN(Date.parse(s.due)) && Number.isFinite(s.interval) && Number.isInteger(s.ease))
  return Array.isArray(notes) && notes.length > 0 && notes.every(n =>
    isText(n?.deck) && isText(n.id) && isText(n.front) && isText(n.back) && ['basic', 'reversed', 'cloze'].includes(n.kind)
    && Array.isArray(n.schedules) && n.schedules.every(isSchedule)
    // Anki has one card for each number, and refuses one without its gap.
    && (n.kind !== 'cloze' || (n.schedules.length > 0 && n.schedules.length <= 500 && n.schedules.every((_: unknown, i: number) => n.front.includes(`{{c${i + 1}::`)))))
}
export interface MediaFile { name: string; data: Uint8Array }

const MAX_DB = 300 * 1024 * 1024
const MAX_MEDIA = 100 * 1024 * 1024
/** Of all images and audio together, unpacked. A small file can hold a lot of nothing. */
const MAX_ALL = 1024 * 1024 * 1024
const DAY = 86_400

/** Runs `fn` with a private temporary folder. */
function withTemp<T>(fn: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), 'topaz-apkg-'))
  try { return fn(dir) } finally { rmSync(dir, { recursive: true, force: true }) }
}

/** Length-delimited fields of a protobuf message, by field number. Varints are returned as numbers. */
export function protobuf(buf: Uint8Array): Map<number, (Uint8Array | number)[]> {
  const out = new Map<number, (Uint8Array | number)[]>()
  let i = 0
  const varint = () => {
    let v = 0
    for (let shift = 0; ; shift += 7) {
      const b = buf[i++]
      if (b === undefined || shift > 63) throw new ApkgError('This Anki file is damaged')
      v += (b & 127) * 2 ** shift
      if (b < 128) return v
    }
  }
  while (i < buf.length) {
    const tag = varint()
    const field = Math.floor(tag / 8)
    let value: Uint8Array | number
    switch (tag % 8) {
      case 0: value = varint(); break
      case 1: if (i + 8 > buf.length) throw new ApkgError('This Anki file is damaged'); value = buf.subarray(i, (i += 8)); break
      case 2: { const n = varint(); if (n < 0 || i + n > buf.length) throw new ApkgError('This Anki file is damaged'); value = buf.subarray(i, (i += n)); break }
      case 5: if (i + 4 > buf.length) throw new ApkgError('This Anki file is damaged'); value = buf.subarray(i, (i += 4)); break
      default: throw new ApkgError('This Anki file is damaged')
    }
    const list = out.get(field)
    if (list) list.push(value)
    else out.set(field, [value])
  }
  return out
}

interface NoteType { cloze: boolean; fields: string[]; templates: { ord: number; front: string }[] }

/** Tables with Anki's private sort order "unicase" cannot be queried by other programs. This is a temporary copy. */
function dropAnkiSortOrder(path: string) {
  const sql = new DatabaseSync(path)
  try {
    sql.exec('PRAGMA trusted_schema = OFF')
    if (!sql.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND sql LIKE '%COLLATE unicase%' LIMIT 1").get()) return
    // Newer Node versions protect the schema by default.
    ;(sql as { enableDefensive?: (on: boolean) => void }).enableDefensive?.(false)
    sql.exec("PRAGMA writable_schema = ON; UPDATE sqlite_schema SET sql = replace(sql, 'COLLATE unicase', '') WHERE type = 'table' AND sql LIKE '%COLLATE unicase%'")
  } finally { sql.close() }
}

/** Media files by name, with their name inside the package. */
function mediaIndex(list: Uint8Array | undefined, modern: boolean): Map<string, string> {
  if (!list?.length) return new Map()
  try {
    if (!modern) return new Map(Object.entries(JSON.parse(Buffer.from(list).toString('utf8')) as Record<string, string>).map(([entry, name]) => [name, entry]))
    const entries = protobuf(zstdDecompressSync(list, { maxOutputLength: MAX_DB })).get(1) ?? []
    return new Map(entries.map((e, i) => {
      const name = e instanceof Uint8Array ? protobuf(e).get(1)?.[0] : undefined
      return [name instanceof Uint8Array ? Buffer.from(name).toString('utf8') : '', String(i)]
    }))
  } catch { throw new ApkgError('The list of images and audio in this Anki file is damaged') }
}

const unescape = (s: string) => s.replace(/&(amp|quot|#39|apos|lt|gt);/g, (_, n: string) => ({ amp: '&', quot: '"', '#39': "'", apos: "'", lt: '<', gt: '>' })[n]!)

/** What the notes refer to, exactly as written in them, with the name of the media file it means. */
function usedMedia(notes: ImportedNote[], index: Map<string, string>): Map<string, string> {
  const used = new Map<string, string>()
  for (const n of notes) for (const m of (n.front + '\n' + n.back).matchAll(/<img\b[^<>]*?src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))|\[sound:([^\]\n]{1,500})\]/gi)) {
    const raw = m[1] ?? m[2] ?? m[3] ?? m[4]!
    const plain = unescape(raw)
    let decoded = plain
    try { decoded = decodeURIComponent(plain) } catch { /* a plain % sign */ }
    const name = [plain, decoded, plain.normalize('NFC'), decoded.normalize('NFC')].find(x => index.has(x))
    if (name !== undefined) used.set(raw, name)
  }
  return used
}

export interface Apkg {
  notes: ImportedNote[]
  /** Reference in the notes -> name of the media file. */
  media: Map<string, string>
  /** Unpacks files bit by bit, because decks can hold thousands of them. */
  files(names: string[]): Generator<MediaFile>
}

export function readApkg(file: Uint8Array): Apkg {
  let files: Record<string, Uint8Array>
  const sizes = new Map<string, number>()
  try {
    unzipSync(file, { filter: f => { sizes.set(f.name, f.originalSize); return false } })
    // New exports also contain an old-style file that only says "please update Anki", so the newest wins.
    const newest = ['collection.anki21b', 'collection.anki21', 'collection.anki2'].find(n => sizes.has(n))
    files = unzipSync(file, {
      filter: f => {
        if (f.name !== newest && f.name !== 'media') return false
        if (f.originalSize > MAX_DB) throw new ApkgError('This deck is too large')
        return true
      },
    })
  } catch (e) {
    throw e instanceof ApkgError ? e : new ApkgError('This is not an Anki deck package (.apkg)')
  }
  const packed = files['collection.anki21b']
  let db = files['collection.anki21'] ?? files['collection.anki2']
  if (packed) {
    try { db = zstdDecompressSync(packed, { maxOutputLength: MAX_DB }) } catch { throw new ApkgError('This Anki file is damaged or too large') }
  }
  if (!db) throw new ApkgError('This file contains no Anki deck')
  if (db.length > MAX_DB) throw new ApkgError('This deck is too large')
  const index = mediaIndex(files.media, !!packed)
  const notes = readDatabase(db)
  return {
    notes, media: usedMedia(notes, index),
    *files(names) {
      let all = 0
      const count = (n: number) => { if ((all += n) > MAX_ALL) throw new ApkgError('This deck is too large') }
      // Mostly known before the first file is stored.
      for (const n of names) { const e = index.get(n); if (e !== undefined) count(sizes.get(e) ?? 0) }
      all = 0
      for (let i = 0; i < names.length;) {
        const batch = new Map<string, string>()
        // As many as fit into a part of the memory, at least one.
        for (let bytes = 0; i < names.length && batch.size < 20; i++) {
          const entry = index.get(names[i]!)
          if (entry === undefined) continue
          const size = sizes.get(entry) ?? 0
          if (size > MAX_MEDIA) continue
          if (batch.size && bytes + size > MAX_MEDIA) break
          bytes += size
          batch.set(entry, names[i]!)
        }
        const found = batch.size ? unzipSync(file, { filter: f => batch.has(f.name) && f.originalSize <= MAX_MEDIA }) : {}
        for (const [entry, data] of Object.entries(found)) {
          let plain = data
          if (packed) try { plain = zstdDecompressSync(data, { maxOutputLength: MAX_MEDIA }) } catch { continue }
          if (plain.length > MAX_MEDIA) continue
          count(plain.length)
          yield { name: batch.get(entry)!, data: plain }
        }
      }
    },
  }
}

function readDatabase(db: Uint8Array): ImportedNote[] {
  return withTemp(dir => {
    const path = join(dir, 'collection.db')
    writeFileSync(path, db)
    // Validate tables/views/generated columns strictly read-only before touching sqlite_schema.
    const check = new DatabaseSync(path, { readOnly: true })
    try {
      check.exec('PRAGMA trusted_schema = OFF')
      // Anki has nothing but plain tables. A view or a calculated column could go on forever, and the whole server with it.
      const odd = (t: { name: string; type: string }) => t.type !== 'table' || check.prepare('SELECT 1 FROM pragma_table_xinfo(?) WHERE hidden > 1').get(t.name)
      if ((check.prepare("SELECT name, type FROM pragma_table_list WHERE schema = 'main'").all() as { name: string; type: string }[]).some(odd)) throw new ApkgError('This Anki file could not be read')
    } catch (e) {
      throw e instanceof ApkgError ? e : new ApkgError('This Anki file could not be read')
    } finally { check.close() }
    try { dropAnkiSortOrder(path) } catch { throw new ApkgError('This Anki file could not be read') }
    const sql = new DatabaseSync(path, { readOnly: true })
    try {
      sql.exec('PRAGMA trusted_schema = OFF')
      return readCollection(sql)
    } catch (e) {
      throw e instanceof ApkgError ? e : new ApkgError('This Anki file could not be read')
    } finally { sql.close() }
  })
}

function readCollection(sql: DatabaseSync): ImportedNote[] {
  const all = <T>(q: string) => sql.prepare(q).all() as T[]
  const col = all<{ crt: number; ver: number; models: string; decks: string }>('SELECT crt, ver, models, decks FROM col')[0]
  if (!col) throw new ApkgError('This Anki file could not be read')
  const types = new Map<number, NoteType>()
  const decks = new Map<number, string>()
  if (col.ver < 15) {
    for (const [id, m] of Object.entries<any>(JSON.parse(col.models))) {
      types.set(Number(id), {
        cloze: m.type === 1, fields: m.flds.map((f: any) => f.name),
        templates: m.tmpls.map((t: any) => ({ ord: t.ord, front: t.qfmt })),
      })
    }
    for (const [id, d] of Object.entries<any>(JSON.parse(col.decks))) decks.set(Number(id), d.name)
  } else {
    const text = (v: Uint8Array | number | undefined) => (v instanceof Uint8Array ? Buffer.from(v).toString('utf8') : '')
    for (const t of all<{ id: number; config: Uint8Array }>('SELECT id, config FROM notetypes')) {
      types.set(t.id, { cloze: protobuf(t.config).get(1)?.[0] === 1, fields: [], templates: [] })
    }
    // Sorted here, because the database uses a sort order that only Anki has.
    for (const f of all<{ ntid: number; ord: number; name: string }>('SELECT ntid, ord, name FROM fields')) {
      const t = types.get(f.ntid)
      if (t && Number.isInteger(f.ord) && f.ord >= 0 && f.ord < 1000) t.fields[f.ord] = f.name
    }
    for (const t of all<{ ntid: number; ord: number; config: Uint8Array }>('SELECT ntid, ord, config FROM templates')) {
      types.get(t.ntid)?.templates.push({ ord: t.ord, front: text(protobuf(t.config).get(1)?.[0]) })
    }
    for (const d of all<{ id: number; name: string }>('SELECT id, name FROM decks')) decks.set(d.id, d.name.replaceAll('\x1f', '::'))
  }

  type CardRow = { nid: number; did: number; odid: number; ord: number; type: number; due: number; odue: number; ivl: number; factor: number }
  const cards = new Map<number, CardRow[]>()
  for (const c of all<CardRow>('SELECT nid, did, odid, ord, type, due, odue, ivl, factor FROM cards')) {
    const list = cards.get(c.nid)
    if (list) list.push(c)
    else cards.set(c.nid, [c])
  }
  const schedule = (c: CardRow | undefined): AnkiSchedule | null => {
    if (!c || c.type !== 2 || c.ivl <= 0) return null
    // Cards in a filtered deck keep their real due date in "odue".
    const day = c.odid && c.odue ? c.odue : c.due
    const due = new Date((col.crt + day * DAY) * 1000)
    if (Number.isNaN(due.getTime()) || due.getUTCFullYear() < 2001 || due.getUTCFullYear() > 9998) return null
    return { due: due.toISOString().slice(0, 10), interval: c.ivl, ease: c.factor >= 1300 ? Math.round(c.factor / 10) : 250 }
  }

  const out: ImportedNote[] = []
  for (const n of all<{ id: number; guid: string; mid: number; flds: string }>('SELECT id, guid, mid, flds FROM notes ORDER BY id')) {
    const guid = String(n.guid ?? '')
    const type = types.get(n.mid)
    const own = (cards.get(n.id) ?? []).sort((a, b) => a.ord - b.ord)
    if (!type || !own.length) continue
    const fields = n.flds.split('\x1f')
    const deck = decks.get(own[0]!.odid || own[0]!.did) ?? 'Default'
    const byOrd = (ord: number) => schedule(own.find(c => c.ord === ord))
    if (type.cloze) {
      const at = fields.findIndex(f => /\{\{c\d+::/.test(f))
      if (at < 0) continue
      const count = Math.max(...own.map(c => c.ord)) + 1
      out.push({
        guid, deck, kind: 'cloze', front: fields[at]!, back: fields.filter((f, i) => i !== at && f.trim()).join('<br>'),
        schedules: Array.from({ length: Math.min(count, 500) }, (_, i) => byOrd(i)),
      })
      continue
    }
    // The question shows the fields mentioned in the template, such as a topic and the question itself. The other fields are the answer.
    const asked = (front: string | undefined): number[] => {
      const found = [...(front ?? '').matchAll(/\{\{(?![#^/!])((?:[^{}:]*:)*)([^{}:]+)\}\}/g)]
        .map(m => ({ i: type.fields.indexOf(m[2]!.trim()), hidden: /(?:^|:)\s*(?:type|hint)\s*:/.test(m[1]!) })).filter(x => x.i >= 0)
      // A field to type the answer into, or a hint, does not show its text.
      const shown = found.filter(x => !x.hidden)
      return [...new Set((shown.length ? shown : found.slice(0, 1)).map(x => x.i))]
    }
    const template = (ord: number) => type.templates.find(t => t.ord === ord)?.front
    const filled = fields.map((f, i) => ({ f, i })).filter(x => x.f.trim())
    let first = asked(template(own[0]!.ord)).filter(i => fields[i]?.trim())
    // Without anything left for the answer, only the first field is the question.
    if (!first.length || filled.every(x => first.includes(x.i))) first = [first[0] ?? 0]
    const rest = filled.filter(x => !first.includes(x.i))
    const second = own.length === 2 ? asked(template(own[1]!.ord)) : []
    const reversed = first.length === 1 && second.length === 1 && rest.length === 1 && rest[0]!.i === second[0]
    out.push({
      guid, deck, kind: reversed ? 'reversed' : 'basic', front: first.map(i => fields[i] ?? '').join('<br>'), back: rest.map(x => x.f).join('<br>'),
      schedules: (reversed ? own : own.slice(0, 1)).map(schedule),
    })
  }
  return out
}

const SCHEMA = `
CREATE TABLE col (id integer primary key, crt integer not null, mod integer not null, scm integer not null, ver integer not null, dty integer not null, usn integer not null, ls integer not null, conf text not null, models text not null, decks text not null, dconf text not null, tags text not null);
CREATE TABLE notes (id integer primary key, guid text not null, mid integer not null, mod integer not null, usn integer not null, tags text not null, flds text not null, sfld integer not null, csum integer not null, flags integer not null, data text not null);
CREATE TABLE cards (id integer primary key, nid integer not null, did integer not null, ord integer not null, mod integer not null, usn integer not null, type integer not null, queue integer not null, due integer not null, ivl integer not null, factor integer not null, reps integer not null, lapses integer not null, left integer not null, odue integer not null, odid integer not null, flags integer not null, data text not null);
CREATE TABLE revlog (id integer primary key, cid integer not null, usn integer not null, ease integer not null, ivl integer not null, lastIvl integer not null, factor integer not null, time integer not null, type integer not null);
CREATE TABLE graves (usn integer not null, oid integer not null, type integer not null);
CREATE INDEX ix_notes_usn on notes (usn);
CREATE INDEX ix_cards_usn on cards (usn);
CREATE INDEX ix_revlog_usn on revlog (usn);
CREATE INDEX ix_cards_nid on cards (nid);
CREATE INDEX ix_cards_sched on cards (did, queue, due);
CREATE INDEX ix_revlog_cid on revlog (cid);
CREATE INDEX ix_notes_csum on notes (csum);`

const sha1 = (s: string) => createHash('sha1').update(s).digest()
/** A number that depends only on the name, in the range Anki uses for ids. */
const stableId = (s: string) => 1_300_000_000_000 + sha1(s).readUIntBE(0, 5) % 300_000_000_000

/** Writes the older package format, which every Anki version and AnkiDroid can import. */
export function writeApkg(notes: ExportNote[], media: MediaFile[] = [], now = new Date()): Uint8Array {
  const secs = Math.floor(now.getTime() / 1000)
  // Due dates count in days from the creation date, which may not lie after the earliest one.
  const earliest = notes.flatMap(n => n.schedules).reduce((min, s) => (s && s.due < min ? s.due : min), now.toISOString().slice(0, 10))
  const crt = Date.parse(earliest) / 1000 - DAY
  const field = (name: string, ord: number) => ({ name, ord, sticky: false, rtl: false, font: 'Arial', size: 20, media: [] })
  const model = (id: number, name: string, both: boolean) => ({
    id, name, type: 0, mod: secs, usn: -1, sortf: 0, did: 1, tags: [], vers: [], latexPre: '', latexPost: '',
    css: '.card { font-family: arial; font-size: 20px; text-align: center; }',
    flds: [field('Front', 0), field('Back', 1)],
    tmpls: (both ? [['Front', 'Back'], ['Back', 'Front']] : [['Front', 'Back']]).map(([q, a], ord) => ({
      name: `Card ${ord + 1}`, ord, qfmt: `{{${q}}}`, afmt: `{{FrontSide}}<hr id=answer>{{${a}}}`, bqfmt: '', bafmt: '', did: null,
    })),
    req: (both ? [0, 1] : [0]).map(ord => [ord, 'all', [ord]]),
  })
  const { req: _, ...plainModel } = model(1_702_000_000_003, 'Topaz Cloze', false)
  const cloze = {
    ...plainModel, type: 1, flds: [field('Text', 0), field('Extra', 1)],
    css: plainModel.css + '\n.cloze { font-weight: bold; color: blue; }\n.nightMode .cloze { color: lightblue; }',
    tmpls: [{ name: 'Cloze', ord: 0, qfmt: '{{cloze:Text}}', afmt: '{{cloze:Text}}<br>{{Extra}}', bqfmt: '', bafmt: '', did: null }],
  }
  const models = { basic: model(1_702_000_000_001, 'Topaz Basic', false), reversed: model(1_702_000_000_002, 'Topaz Basic (and reversed)', true), cloze }
  const deck = (id: number, name: string) => ({
    id, name, mod: secs, usn: -1, desc: '', dyn: 0, conf: 1, collapsed: false, browserCollapsed: false, extendNew: 10, extendRev: 50,
    newToday: [0, 0], revToday: [0, 0], lrnToday: [0, 0], timeToday: [0, 0],
  })
  const deckIds = new Map([...new Set(notes.map(n => n.deck))].map(name => [name, stableId('deck ' + name)]))
  const dconf = {
    1: {
      id: 1, name: 'Default', mod: 0, usn: 0, maxTaken: 60, autoplay: true, timer: 0, replayq: true, dyn: false,
      new: { bury: true, delays: [1, 10], initialFactor: 2500, ints: [1, 4, 7], order: 1, perDay: 20, separate: true },
      rev: { bury: true, ease4: 1.3, fuzz: 0.05, ivlFct: 1, maxIvl: 36500, minSpace: 1, perDay: 200 },
      lapse: { delays: [10], leechAction: 0, leechFails: 8, minInt: 1, mult: 0 },
    },
  }
  const conf = {
    activeDecks: [1], addToCur: true, collapseTime: 1200, curDeck: 1, curModel: String(models.basic.id), dueCounts: true, estTimes: true,
    newBury: true, newSpread: 0, nextPos: notes.length + 1, sortBackwards: false, sortType: 'noteFld', timeLim: 0,
  }
  return withTemp(dir => {
    const path = join(dir, 'collection.anki2')
    const sql = new DatabaseSync(path)
    try {
      sql.exec(SCHEMA)
      sql.exec('BEGIN')
      sql.prepare('INSERT INTO col VALUES (1, ?, ?, ?, 11, 0, 0, 0, ?, ?, ?, ?, ?)').run(
        crt, now.getTime(), now.getTime(), JSON.stringify(conf),
        JSON.stringify(Object.fromEntries(Object.values(models).map(m => [m.id, m]))),
        JSON.stringify({ 1: deck(1, 'Default'), ...Object.fromEntries([...deckIds].map(([name, id]) => [id, deck(id, name)])) }),
        JSON.stringify(dconf), '{}')
      const addNote = sql.prepare("INSERT INTO notes VALUES (?, ?, ?, ?, -1, '', ?, ?, ?, 0, '')")
      const addCard = sql.prepare("INSERT INTO cards VALUES (?, ?, ?, ?, ?, -1, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, 0, '')")
      let id = now.getTime()
      notes.forEach((n, position) => {
        const nid = id++
        const plain = n.front.replace(/<[^>]*>/g, '')
        // This must stay as it is: with another text, Anki would take every card for a new one.
        addNote.run(nid, sha1('topaz ' + n.id).toString('base64url').slice(0, 12), models[n.kind].id, secs,
          // This character separates fields, so it must not appear inside one.
          [n.front, n.back].map(f => f.replaceAll('\x1f', ' ')).join('\x1f'), plain, sha1(plain).readUInt32BE(0))
        for (let ord = 0; ord < (n.kind === 'cloze' ? n.schedules.length : n.kind === 'reversed' ? 2 : 1); ord++) {
          const s = n.schedules[ord]
          const due = s ? Math.round((Date.parse(s.due) / 1000 - crt) / DAY) : position + 1
          addCard.run(id++, nid, deckIds.get(n.deck)!, ord, secs, s ? 2 : 0, s ? 2 : 0, due,
            s ? Math.max(1, Math.round(s.interval)) : 0, s ? s.ease * 10 : 0, s ? 1 : 0)
        }
      })
      sql.exec('COMMIT')
    } finally { sql.close() }
    return zipSync({
      'collection.anki2': readFileSync(path),
      media: new TextEncoder().encode(JSON.stringify(Object.fromEntries(media.map((m, i) => [i, m.name])))),
      // Images and audio are compressed already.
      ...Object.fromEntries(media.map((m, i) => [i, [m.data, { level: 0 }] as [Uint8Array, { level: 0 }]])),
    })
  })
}

export const exportName = () => `topaz-${new Date().toISOString().slice(0, 10)}-${randomBytes(2).toString('hex')}.apkg`
