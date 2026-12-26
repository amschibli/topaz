/** A small store of its own on this device, beside the one with the notes. */
export interface SmallDb<T> {
  use<R>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<R> | void): Promise<R | undefined>
  all(): Promise<T[]>
  drop(): Promise<void>
}
const done = (tx: IDBTransaction) => new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('aborted')) })

/** It is only open while it is used, so that another window can delete it. */
export function smallDb<T>(name: string, table: string, keyPath: string): SmallDb<T> {
  const use: SmallDb<T>['use'] = async (mode, work) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open(name, 1)
      r.onupgradeneeded = () => { r.result.createObjectStore(table, { keyPath }) }
      r.onsuccess = () => resolve(r.result)
      r.onerror = () => reject(r.error!)
    })
    try {
      const tx = db.transaction(table, mode)
      const r = work(tx.objectStore(table))
      await done(tx)
      return r ? r.result : undefined
    } finally { db.close() }
  }
  return {
    use,
    all: async () => (await use('readonly', s => s.getAll() as IDBRequest<T[]>)) ?? [],
    drop: () => new Promise((resolve, reject) => {
      const r = indexedDB.deleteDatabase(name)
      r.onsuccess = r.onblocked = () => resolve()
      r.onerror = () => reject(r.error!)
    }),
  }
}
