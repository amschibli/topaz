/** What the server uses of node:sqlite. It is the same database program, made for browsers by its own authors. */
import type { Database, Sqlite3Static, SqlValue } from '@sqlite.org/sqlite-wasm'
import { normalize } from './path.ts'
import { files, put, staysAt } from './small.ts'

let sqlite: Sqlite3Static | null = null
/** Opens a database that stays on the device. Without it, all are in the memory. */
let lasting: ((path: string) => Database) | null = null
export function useSqlite(s: Sqlite3Static, open: typeof lasting = null) { sqlite = s; lasting = open }

const copyOf = (db: Database) => sqlite!.capi.sqlite3_js_db_export(db.pointer!)
function inMemory(data: Uint8Array | undefined): Database {
  const db = new sqlite!.oo1.DB(':memory:')
  if (data?.length) {
    const { capi, wasm } = sqlite!
    const flags = capi.SQLITE_DESERIALIZE_FREEONCLOSE | capi.SQLITE_DESERIALIZE_RESIZEABLE
    // One that was in use says that it needs a second file, which is not there in the memory.
    const plain = Uint8Array.from(data)
    if (plain[18] === 2) plain[18] = plain[19] = 1
    const ptr = wasm.allocFromTypedArray(plain)
    try {
      db.checkRc(capi.sqlite3_deserialize(db.pointer!, 'main', ptr, plain.length, plain.length, flags))
    } catch (e) {
      wasm.dealloc(ptr)
      db.close()
      throw e
    }
  }
  return db
}

type Row = Record<string, unknown>
class Statement {
  #db: Database
  #sql: string
  constructor(db: Database, sql: string) {
    this.#db = db
    this.#sql = sql
    // A mistake should show here, as in Node, and not only when it is used.
    db.prepare(sql).finalize()
  }
  *#rows(values: unknown[]): Generator<Row> {
    const s = this.#db.prepare(this.#sql)
    try {
      if (values.length < s.parameterCount) throw new Error('Not all values are given')
      if (values.length) s.bind(values.map(v => { if (v === undefined || typeof v === 'boolean') throw new TypeError('This value cannot be stored'); return v as SqlValue }))
      while (s.step()) yield s.get({}) as Row
    } finally { s.finalize() }
  }
  get(...values: unknown[]): Row | undefined { for (const row of this.#rows(values)) return row; return undefined }
  all(...values: unknown[]): Row[] { return [...this.#rows(values)] }
  iterate(...values: unknown[]) { return this.#rows(values) }
  run(...values: unknown[]) {
    const before = this.#db.changes(true)
    for (const _ of this.#rows(values)) { /* to the end */ }
    return { changes: this.#db.changes(true) === before ? 0 : this.#db.changes(), lastInsertRowid: Number(sqlite!.capi.sqlite3_last_insert_rowid(this.#db.pointer!)) }
  }
}

export class DatabaseSync {
  #db: Database
  #path: string
  #write: boolean
  constructor(path: string, options: { readOnly?: boolean } = {}) {
    if (!sqlite) throw new Error('The database is not ready yet')
    this.#path = path === ':memory:' ? path : normalize(path)
    this.#write = !options.readOnly
    if (lasting && staysAt(this.#path)) this.#db = lasting(this.#path)
    else {
      if (options.readOnly && !files.has(this.#path)) throw new Error('unable to open database file')
      this.#db = inMemory(files.get(this.#path))
      if (this.#write && this.#path !== ':memory:' && !files.has(this.#path)) files.set(this.#path, new Uint8Array())
    }
  }
  exec(sql: string) { this.#db.exec(sql) }
  prepare(sql: string) { return new Statement(this.#db, sql) }
  close() {
    if (this.#write && this.#path !== ':memory:' && !(lasting && staysAt(this.#path))) files.set(this.#path, copyOf(this.#db))
    this.#db.close()
  }
  /** For backup() below. */
  bytes() { return copyOf(this.#db) }
}
export const backup = async (from: DatabaseSync, to: string) => put(normalize(to), from.bytes())
