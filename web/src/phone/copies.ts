import { t, translateMessage } from '../i18n.ts'
import { problemOf } from '../problem.ts'
import type { Vault } from '../vault.ts'
import type { CopyPlace } from './place.ts'

export const copyPlace = () => (globalThis as { topazCopies?: CopyPlace }).topazCopies ?? null

export interface Copy { place: string; at: number; bytes: number; notes: number }
interface State {
  /** Those that this app has written, the newest first. It never touches any other file, such as copies from before the app was installed again. */
  copies: Copy[]
  /** One that was being written when the app was closed. */
  unfinished: string | null
  /** What was in the last one. */
  of: string
  problem: { text: string; at: number } | null
  /** When the user was last asked for a folder, or told about a problem. */
  told: number
}
const STORED = 'topaz-copies'
const [HOUR, DAY] = [3600_000, 24 * 3600_000]
export const KEEP = 5
const EMPTY: State = { copies: [], unfinished: null, of: '', problem: null, told: 0 }
export function readState(): State {
  try { return { ...EMPTY, ...JSON.parse(localStorage.getItem(STORED) ?? '{}') as Partial<State> } } catch { return EMPTY }
}
const change = (s: Partial<State>) => localStorage.setItem(STORED, JSON.stringify({ ...readState(), ...s }))

/** Changes with every note and file. */
export function contentOf(vault: Pick<Vault, 'notes' | 'files'>): string {
  let [a, b] = [0x811c9dc5, 0x1b873593]
  const add = (s: string) => { for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 13) } }
  for (const path of [...vault.notes.keys()].sort()) add(`${path}\n${vault.notes.get(path)!.text}\n\0`)
  for (const path of [...vault.files.keys()].sort()) add(`${path}\n${vault.files.get(path) ?? ''}\n\0`)
  return `${a >>> 0}-${b >>> 0}`
}
/** Once a day, or an hour after it did not work. */
export const isDue = (s: State, now: number) => now - (s.copies[0]?.at ?? 0) > 20 * HOUR && now - (s.problem?.at ?? 0) > HOUR

const two = (n: number) => String(n).padStart(2, '0')
/** Sorts by date in any file manager, and has no sign that a card or a computer refuses. */
export const copyName = (d: Date) => `Topaz ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.zip`

let running: Promise<boolean> | null = null
/** Writes a copy. `always` also if one was written today or nothing has changed. Tells whether there is a new one. */
export const makeCopy = (vault: Vault, always: boolean): Promise<boolean> => running ??= write(vault, always).finally(() => { running = null })
async function write(vault: Vault, always: boolean): Promise<boolean> {
  const place = copyPlace()
  if (!place || (!always && !isDue(readState(), Date.now()))) return false
  try {
    const folder = await place.folder()
    if (!folder) return false
    if (!folder.ok) throw new Error(t`Topaz can no longer write into the folder “${folder.name}”. Choose it again.`)
    // Half a file from the last time must not look like a copy.
    const { unfinished } = readState()
    if (unfinished) { await place.remove(unfinished).catch(() => {}); change({ unfinished: null }) }
    // An empty app has nothing to keep, for example right after it was installed again.
    if (!vault.notes.size && !vault.files.size) return false
    const of = contentOf(vault)
    if (!always && of === readState().of) { change({ problem: null }); return false }
    await vault.sync(false)
    const notes = vault.notes.size
    const done = await place.write(copyName(new Date()), at => change({ unfinished: at })).catch((e: unknown) => {
      // The server says it in words, such as that there is too much for one file. What Android says helps nobody.
      const known = e instanceof Error ? translateMessage(e.message) : ''
      console.error(e)
      throw new Error(e instanceof Error && known !== e.message ? known : t`The copy could not be written. Check whether the folder is still there and has room, or choose another one.`)
    })
    const all = [{ ...done, at: Date.now(), notes }, ...readState().copies]
    change({ copies: all.slice(0, KEEP), unfinished: null, of, problem: null })
    // Only now, when the new one is complete.
    for (const old of all.slice(KEEP)) await place.remove(old.place).catch(() => {})
    return true
  } catch (e) {
    const text = problemOf(e)
    change({ problem: { text, at: Date.now() } })
    throw new Error(text)
  }
}
/** A folder was chosen, or no longer. The copies in the old one stay there. */
export const startAgain = () => change({ copies: [], of: '', problem: null, unfinished: null })

/** What the user should know now, or null. Asks at most once a week, and tells about a problem at most once a day. */
export async function copyNews(vault: Vault, now = Date.now()): Promise<string | null> {
  const place = copyPlace()
  if (!place) return null
  const s = readState()
  const folder = await place.folder()
  if (!folder) {
    if (vault.notes.size < 3 || now - s.told < 7 * DAY) return null
    change({ told: now })
    return t`Your notes are only in this app. Choose a folder, and Topaz puts a copy there every day.`
  }
  if (!s.problem || now - s.told < DAY || now - (s.copies[0]?.at ?? 0) < 2 * DAY) return null
  change({ told: now })
  return t`There is no new copy of your notes.` + ' ' + s.problem.text
}
