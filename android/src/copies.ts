/** Copies of all notes in a folder that the user chose, outside of the app. When and how many is decided in web/src/phone/copies.ts. */
import type { CopyPlace } from '../../web/src/phone/place.ts'
import { native, pour } from './files.ts'

export const copies: CopyPlace = {
  folder: async () => { const f = await native.folder(); return f.name === undefined ? null : { name: f.name, ok: !!f.ok } },
  choose: async () => { const f = await native.chooseFolder(); return f.name === undefined ? null : { name: f.name, ok: !!f.ok } },
  forget: () => native.forgetFolder(),
  async write(name, started) {
    const r = await fetch('/api/export')
    if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? String(r.status))
    const { id, place } = await native.copyNew({ name }).catch(async e => { await r.body?.cancel(); throw e })
    started(place)
    const bytes = await pour(r.body!, id)
    const { size } = await native.copySize({ place })
    // Some places do not know the size (-1), or not yet (0), such as those that send the file on to a cloud.
    if (size > 0 && size !== bytes) { await native.copyDelete({ place }).catch(() => {}); throw new Error('The copy is not complete') }
    return { place, bytes }
  },
  remove: place => native.copyDelete({ place }),
}
