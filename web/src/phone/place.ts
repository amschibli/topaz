/** What the app for Android adds to the page (android/src/copies.ts): a folder outside of the app, for ZIP files with all notes. */
export interface CopyPlace {
  /** The folder the user chose, or null. It is not `ok` if it is gone or Topaz may no longer write there. */
  folder(): Promise<{ name: string; ok: boolean } | null>
  /** Null if the user changed their mind. */
  choose(): Promise<{ name: string; ok: boolean } | null>
  forget(): Promise<void>
  /** Writes all notes into a new file. `started` gets its place before anything is in it. */
  write(name: string, started: (place: string) => void): Promise<{ place: string; bytes: number }>
  remove(place: string): Promise<void>
}
