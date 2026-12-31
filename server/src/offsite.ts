/**
 * A second copy of the nightly backup in another place, such as a folder in Nextcloud. It leaves this server only locked with
 * a passphrase, and is fetched and opened once, because a copy that nobody can open is worth nothing.
 */
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { lock, lockedSize, unlock } from './age.ts'
import { tar, tarSize, type TarFile } from './tar.ts'
import { DavError, WebDav, type DavConfig } from './webdav.ts'

/** The place as it was entered, to show it in the form again. */
export interface PlaceForm { kind: 'same' | 'nextcloud' | 'webdav'; url: string; folder: string }
export interface Offsite extends DavConfig {
  form: PlaceForm
  passphrase: string
  /** How many copies stay there. */
  keep: number
  /** Days from one to the next. */
  every: number
  /** Of several accounts, the first may send those of all. Missing if nobody has decided that yet. */
  whole?: boolean
}
export interface OffsiteState { last: { at: number; bytes: number; name: string } | null; failed: { at: number; message: string } | null }
export class OffsiteError extends Error {}

/** Many servers refuse larger files, and a part has to fit into the memory. */
const PART = 50 * 2 ** 20
const NAME = /^(topaz-\d{4}-\d\d-\d\d-\d{4}\.tar\.age)(?:\.(\d+)of(\d+))?$/

/** The names of a copy. With several parts, the number of all of them is in each name, so that nobody misses one. */
export function partNames(name: string, parts: number): string[] {
  if (parts === 1) return [name]
  const width = String(parts).length
  return Array.from({ length: parts }, (_, i) => `${name}.${String(i + 1).padStart(width, '0')}of${parts}`)
}
/** The copies in a folder, the newest first. Anything else in it is not ours. */
export function copiesIn(names: string[]): { name: string; files: string[]; complete: boolean }[] {
  const all = new Map<string, { files: string[]; of: number }>()
  for (const file of names) {
    const m = NAME.exec(file)
    if (!m) continue
    const c = all.get(m[1]!) ?? { files: [], of: Number(m[3] ?? 1) }
    c.files.push(file)
    all.set(m[1]!, c)
  }
  return [...all].map(([name, c]) => ({ name, files: c.files.sort(), complete: c.files.length === c.of })).sort((a, b) => (a.name < b.name ? 1 : -1))
}
const two = (n: number) => String(n).padStart(2, '0')
export const copyName = (d: Date) => `topaz-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}.tar.age`

async function* parts(source: AsyncIterable<Buffer>, size: number): AsyncGenerator<Buffer> {
  let held: Buffer[] = []
  let length = 0
  for await (let c of source) {
    while (length + c.length >= size) {
      const take = size - length
      yield Buffer.concat([...held, c.subarray(0, take)])
      c = c.subarray(take)
      held = []
      length = 0
    }
    if (c.length) { held.push(c); length += c.length }
  }
  if (length) yield Buffer.concat(held)
}

/** Looks whether copies can be written here, before anyone relies on it. */
export async function tryPlace(place: DavConfig) {
  const url = new URL(place.baseUrl)
  const path = url.pathname.replace(/\/+$/, '')
  // The folder itself is made if its parent is there.
  const parent = new WebDav({ ...place, baseUrl: url.origin + path.slice(0, path.lastIndexOf('/') + 1) })
  const own = new WebDav(place)
  try { await own.look('', 0) } catch (e) {
    if (!(e instanceof DavError) || e.status !== 404) throw e
    try { await parent.mkdir(decodeURIComponent(path.slice(path.lastIndexOf('/') + 1))) } catch (e2) { throw e2 instanceof DavError && [404, 409].includes(e2.status) ? new OffsiteError('This folder does not exist, and the one above it neither') : e2 }
  }
  const probe = `topaz-test-${Date.now()}`
  await own.write(probe, Buffer.from('ok'), null)
  let back = ''
  try { back = (await own.readBinary(probe)).toString() } finally { await own.removeFolder(probe).catch(() => {}) }
  if (back !== 'ok') throw new OffsiteError('What was written there could not be read back')
}

/** Sends the files of a backup as one encrypted archive, and answers with its size. */
export async function sendCopy(o: Omit<Offsite, 'form'>, dir: string, files: Record<string, number>, now: Date, partSize = PART): Promise<{ name: string; bytes: number }> {
  const dav = new WebDav(o)
  const name = copyName(now)
  const list: TarFile[] = Object.entries(files).map(([n, size]) => ({ name: `${name.slice(0, -'.tar.age'.length)}/${n}`, path: join(dir, n), size }))
  const bytes = lockedSize(tarSize(list))
  const names = partNames(name, Math.ceil(bytes / partSize))
  const sent: string[] = []
  const plain = createHash('sha256')
  async function* archive() { for await (const c of tar(list, now)) { plain.update(c); yield c } }
  try {
    for await (const part of parts(lock(archive(), o.passphrase), partSize)) {
      const to = names[sent.length]
      if (!to) throw new OffsiteError('The encrypted copy could not be made')
      sent.push(to)
      await dav.write(to, part, null)
    }
    async function* back() { for (const n of sent) for await (const c of (await dav.stream(n)).body as unknown as AsyncIterable<Uint8Array>) yield c }
    const read = createHash('sha256')
    try { for await (const c of unlock(back(), o.passphrase, 17)) read.update(c) } catch (e) { throw e instanceof DavError ? e : new OffsiteError('The encrypted copy could not be read back') }
    if (sent.length !== names.length || read.digest('hex') !== plain.digest('hex')) throw new OffsiteError('The encrypted copy could not be read back')
  } catch (e) {
    for (const n of sent) await dav.removeFolder(n).catch(() => {})
    throw e
  }
  // Only now, when the new one is good. What another try left behind goes as well.
  const others = copiesIn((await dav.list()).filter(f => f.type === 'file').map(f => f.path)).filter(c => c.name !== name)
  for (const c of [...others.filter(c => !c.complete), ...others.filter(c => c.complete).slice(Math.max(0, o.keep - 1))]) for (const f of c.files) await dav.removeFolder(f)
  return { name, bytes }
}
