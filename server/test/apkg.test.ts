import { zipSync } from 'fflate'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { zstdCompressSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { protobuf, readApkg, writeApkg, type ExportNote } from '../src/apkg.ts'

const note = (n: Partial<ExportNote>): ExportNote => ({ deck: 'a::b', kind: 'basic', id: '1', front: 'Q', back: 'A', schedules: [null], ...n })

it('exports decks that it reads back unchanged', () => {
  const due = { due: '2027-01-04', interval: 10, ease: 270 }
  const past = { due: '2020-02-29', interval: 3, ease: 130 }
  const r = readApkg(writeApkg([
    note({ front: 'Ünï <b>x</b>', schedules: [due] }), note({ id: '2', schedules: [null] }),
    note({ id: '3', deck: 'c', kind: 'reversed', schedules: [past, null] }),
  ]))
  expect(r.media.size).toBe(0)
  expect(r.notes).toEqual([
    { guid: expect.stringMatching(/^.{12}$/), deck: 'a::b', kind: 'basic', front: 'Ünï <b>x</b>', back: 'A', schedules: [due] },
    { guid: expect.any(String), deck: 'a::b', kind: 'basic', front: 'Q', back: 'A', schedules: [null] },
    { guid: expect.any(String), deck: 'c', kind: 'reversed', front: 'Q', back: 'A', schedules: [past, null] },
  ])
  expect(new Set(r.notes.map(n => n.guid)).size).toBe(3)
})
it('keeps cloze notes as cloze notes, with a card for each number', () => {
  const due = { due: '2027-01-04', interval: 10, ease: 270 }
  const front = 'The {{c1::sun::star}} and {{c2::moon}}, {{c1::again}}'
  expect(readApkg(writeApkg([note({ kind: 'cloze', front, back: '', schedules: [null, due] })])).notes).toMatchObject([{ kind: 'cloze', front, back: '', schedules: [null, due] }])
})

/** Builds the current package format from Anki's published database layout. */
function modernApkg(): Uint8Array {
  const dir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  const path = join(dir, 'x.db')
  const db = new DatabaseSync(path, { defensive: false })
  const pb = (field: number, v: string) => Buffer.concat([Buffer.from([field * 8 + 2, Buffer.byteLength(v)]), Buffer.from(v)])
  db.exec(`CREATE TABLE col (id integer primary key, crt integer, ver integer, models text, decks text);
    CREATE TABLE notes (id integer primary key, guid text, mid integer, flds text);
    CREATE TABLE cards (id integer primary key, nid integer, did integer, odid integer, ord integer, type integer, due integer, odue integer, ivl integer, factor integer);
    CREATE TABLE fields (ntid integer NOT NULL, ord integer NOT NULL, name text NOT NULL, config blob NOT NULL, PRIMARY KEY (ntid, ord)) without rowid;
    CREATE TABLE templates (ntid integer NOT NULL, ord integer NOT NULL, name text NOT NULL, config blob NOT NULL, PRIMARY KEY (ntid, ord)) without rowid;
    CREATE TABLE notetypes (id integer PRIMARY KEY, name text NOT NULL, config blob NOT NULL);
    CREATE TABLE decks (id integer PRIMARY KEY, name text NOT NULL);
    INSERT INTO col VALUES (1, ${Date.parse('2026-01-01T04:00:00Z') / 1000}, 18, '', '');
    INSERT INTO decks VALUES (5, 'Top' || char(31) || 'Sub'), (6, 'Filtered');
    INSERT INTO notes VALUES (1, 'a1', 10, 'word' || char(31) || 'meaning'), (2, 'a2', 20, 'The {{c1::sun::star}} and {{c2::moon}}' || char(31) || 'extra<img src=my%20sun.png>'),
      (3, 'a3', 30, 'Topic' || char(31) || 'Question' || char(31) || 'Answer'), (4, 'a4', 40, 'word' || char(31) || 'typed');
    INSERT INTO cards VALUES (1, 1, 5, 0, 0, 2, 9, 0, 4, 2350), (2, 1, 6, 5, 1, 2, 0, 19, 8, 0), (3, 2, 5, 0, 0, 0, 1, 0, 0, 0), (4, 2, 5, 0, 1, 2, 3, 0, 2, 2500), (5, 3, 5, 0, 0, 0, 1, 0, 0, 0), (6, 4, 5, 0, 0, 0, 1, 0, 0, 0);`)
  const add = (sql: string, ...v: any[]) => db.prepare(sql).run(...v)
  add('INSERT INTO notetypes VALUES (10, ?, ?)', 'Reversed', Buffer.alloc(0))
  add('INSERT INTO notetypes VALUES (20, ?, ?)', 'Cloze', Buffer.from([8, 1]))
  add('INSERT INTO notetypes VALUES (30, ?, ?)', 'With topic', Buffer.alloc(0))
  add('INSERT INTO notetypes VALUES (40, ?, ?)', 'Typed', Buffer.alloc(0))
  for (const [t, o, n] of [[30, 0, 'Topic'], [30, 1, 'Question'], [30, 2, 'Answer'], [40, 0, 'Front'], [40, 1, 'Back'], [10, 0, 'Front'], [10, 1, 'Back'], [20, 0, 'Text'], [20, 1, 'Extra']]) add('INSERT INTO fields VALUES (?, ?, ?, ?)', t, o, n, Buffer.alloc(0))
  for (const [t, o, q] of [[10, 0, '{{#Front}}{{Front}}{{/Front}}'], [10, 1, '{{type:Back}}'], [20, 0, '{{cloze:Text}}'], [30, 0, '<i>{{Topic}}</i>{{Question}}'], [40, 0, '{{Front}} {{type:Back}}']]) {
    add('INSERT INTO templates VALUES (?, ?, ?, ?)', t, o, `T${o}`, Buffer.concat([pb(1, q as string), pb(2, 'x')]))
  }
  // Anki's own sort order is unknown to other programs. Reading must work all the same.
  db.exec(`PRAGMA writable_schema = ON; UPDATE sqlite_schema SET sql = replace(sql, 'name text NOT NULL', 'name text NOT NULL COLLATE unicase')`)
  db.close()
  const data = readFileSync(path)
  rmSync(dir, { recursive: true })
  return zipSync({ meta: new Uint8Array([8, 3]), 'collection.anki21b': zstdCompressSync(data), 'collection.anki2': new Uint8Array([1]), 
    media: zstdCompressSync(Buffer.concat([pb(1, 'x'), pb(1, 'my sun.png')].map(e => Buffer.concat([Buffer.from([10, e.length]), e])))),
    0: zstdCompressSync(Buffer.from([1])), 1: zstdCompressSync(Buffer.from([7, 7])) })
}

it('exports images and audio', () => {
  const data = new Uint8Array([1, 2, 3])
  const r = readApkg(writeApkg([note({ front: '<img src="a b.png">', back: '[sound:x.mp3] <img src="gone.png">' })], [{ name: 'a b.png', data }, { name: 'x.mp3', data }]))
  expect([...r.media]).toEqual([['a b.png', 'a b.png'], ['x.mp3', 'x.mp3']])
  expect([...r.files(['x.mp3'])]).toEqual([{ name: 'x.mp3', data }])
})

it('reads the current format with reversed and cloze notes', () => {
  const r = readApkg(modernApkg())
  expect([...r.media]).toEqual([['my%20sun.png', 'my sun.png']])
  expect([...r.files(['my sun.png'])].map(f => [f.name, [...f.data]])).toEqual([['my sun.png', [7, 7]]])
  expect(r).toMatchObject({
    notes: [
      { guid: 'a1', deck: 'Top::Sub', kind: 'reversed', front: 'word', back: 'meaning', schedules: [{ due: '2026-01-10', interval: 4, ease: 235 }, { due: '2026-01-20', interval: 8, ease: 250 }] },
      { deck: 'Top::Sub', kind: 'cloze', front: 'The {{c1::sun::star}} and {{c2::moon}}', back: 'extra<img src=my%20sun.png>', schedules: [null, { due: '2026-01-04', interval: 2, ease: 250 }] },
      { deck: 'Top::Sub', kind: 'basic', front: 'Topic<br>Question', back: 'Answer', schedules: [null] },
      { deck: 'Top::Sub', kind: 'basic', front: 'word', back: 'typed', schedules: [null] },
    ],
  })
})

describe('bad files', () => {
  it.each([
    ['not a zip', new Uint8Array([1, 2, 3])], ['no deck', zipSync({ x: new Uint8Array() })],
    ['broken database', zipSync({ 'collection.anki2': new Uint8Array(5000).fill(7) })],
    ['broken compression', zipSync({ 'collection.anki21b': new Uint8Array([1, 2, 3]) })],
  ])('%s', (_, data) => { expect(() => readApkg(data)).toThrow(/Anki/) })
  it('stops on endless protobuf numbers', () => { expect(() => protobuf(new Uint8Array(50).fill(255))).toThrow() })
})
