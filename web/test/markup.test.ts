import { getDocument, OPS, VerbosityLevel, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { expect, it } from 'vitest'
import { apart, applied, around, changed, corners, curve, edgeOf, existingOf, HIGHLIGHTS, INKS, inkRect, isAt, NOTHING, opsOf, pathOf, removed, simple, strokeAt, touches, withoutStroke, type Existing, type HighlightItem, type InkItem, type Item, type Raw, type State, type TextItem } from '../src/pdf/markup.ts'
import { fileWith, hide } from '../src/pdf/write.ts'

const quads = corners([72, 700, 200, 714])
const yellow: HighlightItem = { key: 'a', kind: 'highlight', page: 1, rect: [72, 700, 200, 714], color: HIGHLIGHTS[0]!, comment: 'Important, see café – 日本', quads }
const pen: InkItem = { key: 'b', kind: 'ink', page: 1, rect: inkRect([[100, 500, 150, 520, 200, 500], [100, 480, 200, 480]], 2.5), color: INKS[1]!, comment: '', strokes: [[100, 500, 150, 520, 200, 500], [100, 480, 200, 480]], width: 2.5, marker: false }
const marker: InkItem = { key: 'c', kind: 'ink', page: 2, rect: [90, 390, 310, 410], color: HIGHLIGHTS[1]!, comment: 'Sketch', strokes: [[100, 400, 200, 402, 300, 400]], width: 14, marker: true }
const words: TextItem = { key: 'd', kind: 'text', page: 2, rect: [72, 600, 220, 635], color: INKS[2]!, comment: '', text: 'Grüsse aus Zürich\nsecond line', size: 12, rotation: 0 }

/** A made-up file with two pages. The second one has a note from another program. */
function pdf(): Uint8Array {
  const line = (s: string) => `BT /F1 14 Tf 72 702 Td (${s}) Tj ET`
  const parts = [
    '<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R 4 0 R]/Count 2>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 7 0 R>>>>/Contents 5 0 R>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 7 0 R>>>>/Contents 6 0 R/Annots[8 0 R]>>',
    `<</Length ${line('Photosynthesis').length}>>\nstream\n${line('Photosynthesis')}\nendstream`, `<</Length ${line('Second page').length}>>\nstream\n${line('Second page')}\nendstream`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
    '<</Type/Annot/Subtype/Highlight/Rect[72 700 150 714]/QuadPoints[72 714 150 714 72 700 150 700]/C[1 0 0]/Contents(From elsewhere)/F 4/P 4 0 R>>',
  ]
  let text = '%PDF-1.7\n'
  const at = parts.map((p, i) => { const n = text.length; text += `${i + 1} 0 obj\n${p}\nendobj\n`; return n })
  const start = text.length
  text += `xref\n0 ${parts.length + 1}\n0000000000 65535 f \n${at.map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Root 1 0 R/Size ${parts.length + 1}>>\nstartxref\n${start}\n%%EOF\n`
  return Uint8Array.from(text, c => c.charCodeAt(0))
}
const read = (data: Uint8Array) => getDocument({ data: data.slice(), verbosity: VerbosityLevel.ERRORS, useSystemFonts: false }).promise as Promise<PDFDocumentProxy>
const marksOf = async (doc: PDFDocumentProxy) => (await Promise.all(Array.from({ length: doc.numPages }, async (_, i) => { const p = await doc.getPage(i + 1); return existingOf(await p.getAnnotations() as Raw[], i + 1, p.rotate) }))).flat()
const near = (a: readonly number[], b: readonly number[], by = 1.5) => a.length === b.length && a.every((n, i) => Math.abs(n - b[i]!) <= by)

it('writes marks into the file, and other programs can read them', async () => {
  const original = pdf()
  const doc = await read(original)
  const bytes = await fileWith(doc as never, { items: [yellow, pen, marker, words], gone: [] })
  // What was there stays there to the last byte.
  expect(Buffer.from(bytes.subarray(0, original.length)).equals(Buffer.from(original))).toBe(true)
  const again = await read(bytes)
  const marks = await marksOf(again)
  expect(marks.map(m => [m.page, m.subtype, m.comment])).toEqual([[1, 'Highlight', yellow.comment], [1, 'Ink', ''], [2, 'Highlight', 'From elsewhere'], [2, 'Ink', 'Sketch'], [2, 'FreeText', '']])
  const [h, i, , m, t] = marks.map(m => m.item!) as [HighlightItem, InkItem, Item, InkItem, TextItem]
  expect(near(h.quads, yellow.quads) && near(h.rect, yellow.rect)).toBe(true)
  expect([h.color, i.color, m.color, t.color]).toEqual([yellow.color, pen.color, marker.color, words.color])
  expect([i.width, i.marker, i.strokes.map(s => near(s, pen.strokes[i.strokes.indexOf(s)]!))]).toEqual([2.5, false, [true, true]])
  expect([m.marker, m.width]).toEqual([true, 14])
  expect([t.text, t.size]).toEqual([words.text, 12])
  // The text of the page is what it was.
  expect(((await (await again.getPage(1)).getTextContent()).items as { str: string }[]).map(x => x.str)).toEqual(['Photosynthesis'])
  // Every mark has a picture of its own, so programs that only draw show it too.
  for (const n of [1, 2]) expect((await (await again.getPage(n)).getOperatorList()).fnArray.filter(f => f === OPS.beginAnnotation).length).toBe(n === 1 ? 2 : 3)
})
it('saves again and again from the same file without piling up', async () => {
  const doc = await read(pdf())
  const once = await fileWith(doc as never, { items: [yellow], gone: [] })
  await fileWith(doc as never, { items: [yellow, pen, words], gone: [] })
  const last = await fileWith(doc as never, { items: [yellow], gone: [] })
  expect(Math.abs(last.length - once.length)).toBeLessThan(5)
  expect((await marksOf(await read(last))).length).toBe(2)
  expect([...doc.annotationStorage].length).toBe(0)
  expect(Buffer.from(await fileWith(doc as never, NOTHING)).equals(Buffer.from(pdf()))).toBe(true)
})
it('removes marks, also those of other programs, and hides them at once', async () => {
  const doc = await read(await fileWith(await read(pdf()) as never, { items: [yellow, pen], gone: [] }))
  const before = await marksOf(doc)
  const [mine, , other] = before
  hide(doc as never, other!, true)
  const list = await (await doc.getPage(2)).getOperatorList({ annotationMode: 3 })
  expect(list.fnArray.includes(OPS.beginAnnotation)).toBe(false)
  hide(doc as never, mine!, true)
  const after = await marksOf(await read(await fileWith(doc as never, { items: [], gone: [mine!, other!] })))
  expect(after.map(m => m.subtype)).toEqual(['Ink'])
})

const old = (e: Partial<Existing> = {}): Existing => ({ id: '12R', page: 1, subtype: 'Highlight', rect: [72, 700, 200, 714], popup: null, comment: '', item: { ...yellow, key: 'old 12R', comment: '' }, ...e })
it('takes the steps along to another version of the file', () => {
  const e = old()
  const one = removed({ items: [yellow, pen], gone: [] }, e)
  expect(opsOf(NOTHING, one)).toEqual({ add: [yellow, pen], remove: [{ id: '12R', page: 1, subtype: 'Highlight', rect: e.rect, popup: null }] })
  // Saved in the meantime: only what came after that is left. Something of ours is removed by its place, because its number is not known.
  const two = removed(one, yellow)
  expect(opsOf(one, two)).toEqual({ add: [], remove: [{ id: '', page: 1, subtype: 'Highlight', rect: yellow.rect, popup: null }] })
  // Taken back after it was saved, the old one comes again.
  expect(opsOf(one, { ...one, gone: [] }).add).toMatchObject([{ kind: 'highlight', quads }])
  // In the new version it has another number, and one more was added by somebody else.
  const there = [old({ id: '90R', rect: [72.4, 699.8, 200.3, 714.2] }), old({ id: '12R', rect: [300, 100, 400, 120] })]
  const state = applied(opsOf(NOTHING, removed({ items: [pen], gone: [] }, e)), there, 2)
  expect([state.items, state.gone.map(g => g.id)]).toEqual([[pen], ['90R']])
  // Somebody else has removed it as well, and the last page is gone.
  expect(applied({ add: [marker], remove: [old()] }, [], 1)).toEqual({ items: [{ ...marker, page: 1 }], gone: [] })
})
it('does not add a mark twice if only the answer of the server got lost', () => {
  const there = [old({ comment: yellow.comment, item: { ...yellow, key: 'old 12R' } })]
  expect(applied({ add: [yellow, pen], remove: [] }, there, 2).items).toEqual([pen])
  // The same place in another color is something else.
  expect(applied({ add: [{ ...yellow, color: HIGHLIGHTS[2]! }], remove: [] }, there, 2).items.length).toBe(1)
  // Changed: the old one goes, the new one comes, although both are at the same place.
  const { state } = changed(NOTHING, there[0]!, { comment: 'New' })
  expect(applied(opsOf(NOTHING, state), there, 2)).toMatchObject({ items: [{ comment: 'New' }], gone: [{ id: '12R' }] })
})
it('changes and rubs out', () => {
  const s: State = { items: [yellow, pen], gone: [] }
  const c = changed(s, yellow, { color: HIGHLIGHTS[3]! })
  expect([c.state.items.length, c.item.color, s.items[0]]).toEqual([2, HIGHLIGHTS[3], yellow])
  const less = withoutStroke(s, pen, 0).items[1] as InkItem
  expect([less.strokes, less.rect]).toEqual([[pen.strokes[1]], inkRect([pen.strokes[1]!], 2.5)])
  expect(withoutStroke({ items: [less], gone: [] }, less, 0).items).toEqual([])
  const theirs = old({ subtype: 'Ink', item: { ...pen, key: 'old 12R' } })
  expect(withoutStroke(NOTHING, theirs, 1)).toMatchObject({ items: [{ strokes: [pen.strokes[0]] }], gone: [theirs] })
})
it('finds what is under the finger', () => {
  expect([touches(yellow, 100, 707, 0), touches(yellow, 100, 730, 0), touches(yellow, 100, 716, 6)]).toEqual([true, false, true])
  expect([strokeAt(pen, 150, 481, 2), strokeAt(pen, 150, 519, 2), strokeAt(pen, 150, 500, 2)]).toEqual([1, 0, -1])
  // Inside of its box, but not on the line.
  expect([touches(pen, 150, 500, 2), touches(words, 100, 610, 0)]).toEqual([false, true])
  expect(isAt(old({ item: null, subtype: 'Stamp' }), 100, 707, 0)).toBe(true)
})
it('draws lines with few points', () => {
  const straight = Array.from({ length: 50 }, (_, i) => [i, i * 2]).flat()
  expect(simple(straight)).toEqual([0, 0, 49, 98])
  expect(simple([0, 0, 5, 5, 10, 0])).toEqual([0, 0, 5, 5, 10, 0])
  expect(curve([1, 2]).slice(4)).toEqual([1, 2])
  expect(curve([0, 0, 10, 0]).length).toBe(12)
  expect(curve([0, 0, 10, 0, 20, 0]).slice(-2)).toEqual([20, 0])
  // Even a dot can be seen.
  expect(pathOf(curve([1, 2]))).toBe('M1 2L1 2')
  expect(around(edgeOf([0, 0, 100, 0], 10))).toEqual([-2.5, -5, 102.5, 5])
  expect(around(edgeOf([50, 50], 10))).toEqual([45, 45, 55, 55])
})
it('keeps the lines of a highlight apart', () => {
  const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height })
  expect(apart([box(0, 0, 100, 12), box(0, 10, 100, 12)])).toEqual([box(0, 0, 100, 11), box(0, 11, 100, 11)])
  expect(apart([box(0, 0, 60, 10), box(50, 0, 50, 10)])).toEqual([box(0, 0, 50, 10), box(50, 0, 50, 10)])
  expect(apart([box(0, 0, 10, 10), box(20, 0, 10, 10)]).length).toBe(2)
})
