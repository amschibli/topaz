import { supersedes, type FileList, type Note } from './vault.ts'

const done = (tx: IDBTransaction) => new Promise<void>((resolve, reject) => {
  tx.oncomplete = () => resolve()
  tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('Storage failed'))
})
const result = <T>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  r.onsuccess = () => resolve(r.result)
  r.onerror = () => reject(r.error)
})

/** What the server still has to be told about files and folders. See `Vault`. */
export type Plan = Map<string, string>
/** New entries, and null for those that are done. */
export type PlanChanges = Map<string, string | null>
export function applyPlan(plan: Plan, changes: PlanChanges) {
  for (const [key, value] of changes) if (value === null) plan.delete(key); else plan.set(key, value)
}
export interface Changes {
  puts: Note[]
  /** Notes that are gone from their path, with the revision that was known here. */
  deletes: Map<string, number>
  folders: string[]
  files: FileList
  times: Map<string, number>
  plan: PlanChanges
}

/** The copy of the vault on this device. */
export class LocalDb {
  #db: IDBDatabase
  private constructor(db: IDBDatabase) {
    this.#db = db
    // Lets another tab delete the database on logout.
    db.onversionchange = () => db.close()
  }
  static async open(name: string): Promise<LocalDb> {
    const req = indexedDB.open(name, 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore('notes', { keyPath: 'path' })
      req.result.createObjectStore('meta')
    }
    return new LocalDb(await result(req))
  }
  async load(): Promise<{ notes: Note[]; folders: string[]; files: FileList; times: Map<string, number>; plan: Plan }> {
    const tx = this.#db.transaction(['notes', 'meta'])
    const meta = <T>(key: string) => result(tx.objectStore('meta').get(key) as IDBRequest<T | undefined>)
    const [notes, folders, files, times, plan] = await Promise.all([
      result(tx.objectStore('notes').getAll() as IDBRequest<Note[]>),
      meta<string[]>('folders'), meta<FileList>('files'), meta<Map<string, number>>('times'), meta<Plan>('plan'),
    ])
    return { notes, folders: folders ?? [], files: files ?? new Map(), times: times ?? new Map(), plan: plan ?? new Map() }
  }
  write({ puts, deletes, folders, files, times, plan }: Changes) {
    const tx = this.#db.transaction(['notes', 'meta'], 'readwrite')
    const [notes, meta] = [tx.objectStore('notes'), tx.objectStore('meta')]
    // Without waiting to be told that all went well, which would be too late if the page is being closed.
    let open = puts.length + deletes.size + (plan.size ? 1 : 0)
    const finish = () => tx.commit?.()
    /** Another window may have stored something newer that this one has not heard of yet. */
    const compare = (path: string, then: (stored: Note | undefined) => void) => {
      const get = notes.get(path) as IDBRequest<Note | undefined>
      get.onsuccess = () => { then(get.result); if (!--open) finish() }
    }
    for (const [path, rev] of deletes) compare(path, stored => { if (stored && stored.rev <= rev) notes.delete(path) })
    for (const n of puts) compare(n.path, stored => { if (!stored || supersedes(n, stored)) notes.put(n) })
    if (plan.size) {
      const get = meta.get('plan') as IDBRequest<Plan | undefined>
      get.onsuccess = () => {
        const all: Plan = get.result ?? new Map()
        applyPlan(all, plan)
        meta.put(all, 'plan')
        if (!--open) finish()
      }
    }
    meta.put(folders, 'folders')
    meta.put(files, 'files')
    meta.put(times, 'times')
    if (!open) finish()
    return done(tx)
  }
  close() { this.#db.close() }
  static async remove(name: string) { await result(indexedDB.deleteDatabase(name)) }
}

/** Files that were added here and have not reached the server. In a database of their own, because the notes are read all at once. */
export class Uploads {
  #db: IDBDatabase
  private constructor(db: IDBDatabase) { this.#db = db; db.onversionchange = () => db.close() }
  static #name = (name: string) => name + '-files'
  static async open(name: string): Promise<Uploads> {
    const req = indexedDB.open(Uploads.#name(name), 1)
    req.onupgradeneeded = () => { req.result.createObjectStore('uploads') }
    return new Uploads(await result(req))
  }
  async all(): Promise<Map<string, Blob>> {
    const store = this.#db.transaction('uploads').objectStore('uploads')
    const [keys, files] = await Promise.all([result(store.getAllKeys()), result(store.getAll() as IDBRequest<Blob[]>)])
    return new Map(keys.map((k, i) => [String(k), files[i]!]))
  }
  async get(id: string): Promise<Blob | undefined> { return result(this.#db.transaction('uploads').objectStore('uploads').get(id) as IDBRequest<Blob | undefined>) }
  async put(id: string, file: Blob) { const tx = this.#db.transaction('uploads', 'readwrite'); tx.objectStore('uploads').put(file, id); await done(tx) }
  async delete(id: string) { const tx = this.#db.transaction('uploads', 'readwrite'); tx.objectStore('uploads').delete(id); await done(tx) }
  close() { this.#db.close() }
  static async remove(name: string) { await result(indexedDB.deleteDatabase(Uploads.#name(name))) }
}
