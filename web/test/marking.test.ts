import 'fake-indexeddb/auto'
import { getDocument, VerbosityLevel, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ApiError, api } from '../src/api.ts'
import { HIGHLIGHTS, newKey, type HighlightItem, type Raw, existingOf } from '../src/pdf/markup.ts'

const { opened } = vi.hoisted(() => ({ opened: vi.fn() }))
vi.mock('../src/pdf/open.ts', () => ({ openPdf: opened, remember: () => {} }))
const { Marking, markingOf, sendPending } = await import('../src/pdf/marking.ts')
const { pending } = await import('../src/pdf/pending.ts')

const blank = () => { const parts = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>']; return Uint8Array.from(`%PDF-1.7\n${parts.map((p, i) => `${i + 1} 0 obj\n${p}\nendobj\n`).join('')}trailer\n<</Root 1 0 R/Size 4>>\n%%EOF\n`, c => c.charCodeAt(0)) }
const read = (data: Uint8Array) => getDocument({ data: data.slice(), verbosity: VerbosityLevel.ERRORS }).promise as Promise<PDFDocumentProxy>
const mark = (y: number): HighlightItem => ({ key: newKey(), kind: 'highlight', page: 1, comment: '', color: HIGHLIGHTS[0]!, rect: [50, y, 150, y + 12], quads: [50, y + 12, 150, y + 12, 50, y, 150, y] })
const rowsIn = async (data: Uint8Array) => existingOf(await (await (await read(data)).getPage(1)).getAnnotations() as Raw[], 1).map(e => Math.round(e.rect[1])).sort((a, b) => a - b)

/** A server with one file, and a vault that knows what the last sync told it. */
class World {
  bytes = blank()
  n = 1
  offline = false
  files = new Map<string, string | null>([['a.pdf', 'v1']])
  sizes = new Map([['a.pdf', 100]])
  put = vi.fn(async (path: string, etag: string, file: Blob) => {
    if (this.offline) throw new ApiError(0, 'offline')
    if (path !== 'a.pdf' || etag !== `v${this.n}`) throw new ApiError(409, 'changed')
    this.bytes = new Uint8Array(await file.arrayBuffer())
    return { etag: `v${++this.n}`, size: this.bytes.length, text: null }
  })
  placeOf = (path: string) => (this.files.get(path) ? path : null)
  fileUrl = (path: string, etag = this.files.get(path)) => `${path} ${etag}`
  fileSaved = (path: string, etag: string) => { this.files.set(path, etag) }
  sync = async () => { if (this.offline) return false; this.files.set('a.pdf', `v${this.n}`); return true }
  constructor() { vi.spyOn(api, 'replaceFile').mockImplementation(this.put); opened.mockImplementation(() => ({ opened: read(this.bytes).then(doc => ({ doc, shapes: [] })), done: () => {} })) }
  open = async () => Marking.open(this as never, null, 'a.pdf', await read(this.bytes) as never)
  /** Another device adds something. */
  async elsewhere(y: number) { const other = await this.open(); other.add(mark(y)); await other.send(); await pending.set('a.pdf', null) }
}
let w: World
beforeEach(async () => { w = new World(); await pending.erase(); await pending.start('topaz-test') })
afterEach(() => { vi.restoreAllMocks() })

it('saves in the file, and takes it back out of it', async () => {
  const m = await w.open()
  m.add(mark(100))
  m.add(mark(200))
  expect([m.save, m.dirty, pending.count]).toEqual(['waiting', true, 1])
  await m.send()
  expect([m.save, m.dirty, pending.count, await rowsIn(w.bytes)]).toEqual(['saved', false, 0, [100, 200]])
  // The version that it has made is nothing new, any other one is.
  expect([m.knows(w.files.get('a.pdf')), m.knows('v9')]).toEqual([true, false])
  m.undo()
  expect([m.dirty, m.canRedo]).toEqual([true, true])
  await m.send()
  expect(await rowsIn(w.bytes)).toEqual([100])
  m.redo()
  m.undo()
  expect([m.dirty, m.save, pending.count]).toEqual([false, 'saved', 0])
  await m.send()
  expect(w.put).toHaveBeenCalledTimes(2)
})
it('sends what came while it was saving', async () => {
  const m = await w.open()
  m.add(mark(100))
  const sent = m.send()
  m.add(mark(200))
  await sent
  expect([await rowsIn(w.bytes), m.save, w.put.mock.calls.length]).toEqual([[100, 200], 'saved', 2])
})
it('puts its marks into the version that somebody else has saved in the meantime', async () => {
  const m = await w.open()
  m.add(mark(100))
  await m.send()
  await w.elsewhere(300)
  m.add(mark(200))
  await m.send()
  // It does not write over it. The file is opened again, as the view does it.
  expect([await rowsIn(w.bytes), m.save, m.knows(w.files.get('a.pdf'))]).toEqual([[100, 300], 'waiting', false])
  await m.send()
  const again = await w.open()
  expect(again.state.items.map(i => i.rect[1])).toEqual([200])
  await again.send()
  expect([await rowsIn(w.bytes), pending.count]).toEqual([[100, 200, 300], 0])
})
it('keeps marks on this device without a connection, and sends them later', async () => {
  w.offline = true
  const { marking, done } = markingOf(w as never, null, 'a.pdf', await read(w.bytes) as never)
  const m = await marking
  m.add(mark(100))
  await done()
  expect([m.save, pending.count, pending.isOpen('a.pdf')]).toEqual(['offline', 1, false])
  // The app was closed in between, and somebody else was faster.
  w.offline = false
  await w.elsewhere(300)
  await pending.set('a.pdf', { add: [m.state.items[0]!], remove: [] })
  await pending.start('other')
  await pending.start('topaz-test')
  await sendPending(w as never, { sameText: async () => {} })
  expect([await rowsIn(w.bytes), pending.count]).toEqual([[100, 300], 0])
})
it('does not send a mark twice if the answer got lost', async () => {
  const m = await w.open()
  const real = w.put.getMockImplementation()!
  w.put.mockImplementationOnce(async (...a) => { await real(...a); throw new ApiError(0, 'lost') })
  m.add(mark(100))
  await m.send()
  expect([m.save, await rowsIn(w.bytes)]).toEqual(['offline', [100]])
  await m.send()
  const again = await w.open()
  expect([again.dirty, pending.count]).toEqual([false, 0])
})
it('shares the marks between two views, and stops with the last one', async () => {
  const doc = await read(w.bytes) as never
  const [a, b] = [markingOf(w as never, null, 'a.pdf', doc), markingOf(w as never, null, 'a.pdf', doc)]
  const m = await a.marking
  expect(await b.marking).toBe(m)
  m.add(mark(100))
  await a.done()
  expect([m.dirty, pending.isOpen('a.pdf')]).toEqual([true, true])
  await b.done()
  expect([m.dirty, pending.isOpen('a.pdf'), await rowsIn(w.bytes)]).toEqual([false, false, [100]])
})
it('says so if the file is gone', async () => {
  const m = await w.open()
  m.add(mark(100))
  w.put.mockImplementation(async () => { throw new ApiError(409, 'changed') })
  w.sync = async () => { w.files.delete('a.pdf'); return true }
  await m.send()
  expect([m.save, m.problem, pending.count]).toEqual(['failed', 'This file is not there anymore.', 1])
})
