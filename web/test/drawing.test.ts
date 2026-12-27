import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError } from '../src/api.ts'
import { erased, forceOf, heightOf, partsOf, readDrawing, simplePen, svgOf, withoutPicture, withPicture, type Drawing, type Stroke } from '../src/drawing/drawing.ts'
import { areaOf, changed, chosen, moveBy, sizeTo } from '../src/drawing/select.ts'
import { isStraight, shapePoints, SHAPES } from '../src/drawing/shapes.ts'
import { besideName, replaced } from '../src/drawing/save.ts'
import { simple } from '../src/pdf/markup.ts'

const wave = simple(Array.from({ length: 80 }, (_, i) => [20 + i * 3.123, 100 + 30 * Math.sin(i / 7)]).flat(), 0.35)
const drawing: Drawing = {
  width: 800, paper: 'squares',
  strokes: [{ points: [10, 90, 300, 95.5], color: '#ffe56b', width: 18, marker: true }, { points: wave, color: '#191c1c', width: 2, marker: false }, { points: [400.25, 300], color: '#1d5a9c', width: 3.5, marker: false }],
}
describe('drawings', () => {
  it('come back from the file as they were', () => {
    for (const paper of ['blank', 'lines', 'squares'] as const) {
      const d = { ...drawing, paper }
      expect(readDrawing(svgOf(d))).toEqual(d)
    }
    const none = { width: 400, paper: 'blank', strokes: [] } as const
    expect(readDrawing(svgOf(none))).toEqual(none)
    expect(heightOf(drawing)).toBe(326)
  })
  it('are only read if nothing in them would get lost', () => {
    const svg = svgOf(drawing)
    expect(readDrawing('<svg xmlns="http://www.w3.org/2000/svg"/>')).toBeNull()
    expect(readDrawing(svg.replace('</g>', '<text>added</text></g>'))).toBeNull()
    expect(readDrawing(svg.replace(/d="M[^"]+"/, 'd="Mx y"'))).toBeNull()
    expect(readDrawing(svg.replace('</svg>', '<script>1</script></svg>'))).toBeNull()
  })
  it('lose the strokes under the eraser', () => {
    expect(erased(drawing.strokes, 200, 93, 4)).toEqual(drawing.strokes.slice(1).filter((_, i) => i || erased([drawing.strokes[1]!], 200, 93, 4).length))
    expect(erased(drawing.strokes, 402, 300, 4)).toEqual(drawing.strokes.slice(0, 2))
    expect(erased(drawing.strokes, 700, 700, 4)).toBe(drawing.strokes)
  })
  it('are replaced in all links of the note, which keep their size', () => {
    const is = (x: string) => x === 'A b.svg' || x === 'files/A b.svg'
    expect(withPicture('![[A b.svg]] ![[files/A b.svg|300]]\n![x](files/A%20b.svg) [[A b.svg]] ![[Other.svg]]', is, 'New.svg')).toBe('![[New.svg]] ![[New.svg|300]]\n![[New.svg]] [[A b.svg]] ![[Other.svg]]')
    expect(withPicture('nothing', is, 'New.svg')).toBeNull()
    expect(besideName('files/Drawing 2026-01-02 03.04.05.svg', '2026-02-03 04.05.06')).toBe('Drawing 2026-02-03 04.05.06.svg')
    expect(besideName('Plan.svg', '2026-02-03 04.05.06')).toBe('Plan 2026-02-03 04.05.06.svg')
  })
})
describe('the pressure of a pen', () => {
  const points = Array.from({ length: 60 }, (_, i) => [20 + i * 4, 50 + 20 * Math.sin(i / 6)]).flat()
  const soft = Array.from({ length: 60 }, (_, i) => forceOf(0.2 + i / 90))
  const pen = (force: number[]): Stroke => ({ ...simplePen(points, force, 3.5), color: '#191c1c', width: 3.5, marker: false })
  it('makes the line wider, and comes back from the file', () => {
    const s = pen(soft)
    const widths = partsOf(s).map(p => p.width)
    expect(widths).toEqual([...widths].sort((a, b) => a - b))
    expect(widths.at(-1)! / widths[0]!).toBeGreaterThan(1.5)
    const dot: Stroke = { points: [5, 5], force: [1.5], color: '#191c1c', width: 2, marker: false }
    const d: Drawing = { width: 400, paper: 'lines', strokes: [s, dot, { ...s, force: undefined! }].map(x => { const { force, ...rest } = x; return force ? x : rest }) }
    expect(readDrawing(svgOf(d))).toEqual(d)
    expect(readDrawing(svgOf(d).replace(/data-force="[\d.]+ /, 'data-force="'))).toBeNull()
  })
  it('is seen on a straight line too, and left out if it is always the same', () => {
    const flat = Array.from({ length: 40 }, (_, i) => [i * 5, 10]).flat()
    const wave = Array.from({ length: 40 }, (_, i) => 1 + 0.5 * Math.sin(i / 5))
    expect(simplePen(flat, wave, 6).force!.length).toBeGreaterThan(5)
    expect(simplePen(flat, wave.map(() => forceOf(0.5)), 6)).toEqual({ points: [0, 10, 195, 10] })
    // Some pens do not know it.
    expect([forceOf(0), forceOf(0.5), forceOf(5)]).toEqual([1, 1, 1.6])
  })
})
describe('shapes', () => {
  it('come back from the file, with their corners', () => {
    const strokes = SHAPES.map((shape): Stroke => ({ points: shapePoints(shape, 40, 40, 200.123, 120), color: '#1d5a9c', width: 2, marker: false, ...(isStraight(shape) && { straight: true as const }) }))
    const d: Drawing = { width: 800, paper: 'blank', strokes }
    expect(readDrawing(svgOf(d))).toEqual(d)
    expect(svgOf(d)).toContain('d="M40 40L200.12 40L200.12 120L40 120L40 40"')
  })
  it('can be made even', () => {
    expect(shapePoints('box', 100, 100, 130, 40, true)).toEqual([100, 100, 160, 100, 160, 40, 100, 40, 100, 100])
    expect(shapePoints('line', 0, 0, 100, 4, true)).toEqual([0, 0, 100.08, 0])
    const around = shapePoints('round', 0, 0, 100, 60, true)
    for (let i = 0; i < around.length; i += 2) expect(Math.hypot(around[i]! - 50, around[i + 1]! - 50)).toBeCloseTo(50, 1)
  })
})
describe('selecting', () => {
  const line = (...points: number[]): Stroke => ({ points, color: '#191c1c', width: 2, marker: false })
  const [a, b, c] = [line(10, 10, 60, 10), line(20, 30, 50, 60), line(40, 10, 400, 10)]
  const all = [a, b, c]
  it('takes what is mostly inside of the line, or the one that is tapped', () => {
    expect(chosen(all, [0, 0, 80, 0, 80, 80, 0, 80], 6)).toEqual([a, b])
    expect(chosen(all, [500, 500, 600, 500, 600, 600], 6)).toEqual([])
    expect(chosen(all, [50, 12, 51, 12], 6)).toEqual([c])
    expect(chosen(all, [700, 700], 6)).toEqual([])
  })
  it('moves and resizes, and stays on the paper', () => {
    const area = areaOf([a, b])
    expect(area).toEqual({ x: 9, y: 9, w: 52, h: 52 })
    expect(moveBy(area, -500, -500, 800)).toEqual({ dx: -9, dy: -9, by: 1 })
    expect(moveBy(area, 5000, 5000, 800)).toEqual({ dx: 739, dy: 5000, by: 1 })
    const [now, picked] = changed(all, new Set([a, b]), area, moveBy(area, 100, 5, 800))
    expect([now[0]!.points, now[2]]).toEqual([[110, 15, 160, 15], c])
    expect(picked).toEqual(now.slice(0, 2))
    expect(sizeTo(area, 9 + 104, 0, 800).by).toBe(2)
    expect(sizeTo(area, 9000, 0, 113).by).toBe(2)
    expect(sizeTo(area, 0, 0, 800).by).toBe(0.2)
    expect(changed(all, new Set([a]), area, sizeTo(area, 113, 0, 800))[1][0]).toMatchObject({ points: [11, 11, 111, 11], width: 2 })
  })
})
it('is taken out of a note with its line, and nothing else', () => {
  const is = (x: string) => x === 'A.svg'
  expect(withoutPicture('One\n\n![[A.svg]]\n\nTwo ![[A.svg|300]] three ![[B.svg]]\n![](A.svg)', is)).toBe('One\n\n\nTwo  three ![[B.svg]]\n')
  expect(withoutPicture('One\r\n![[A.svg]]\r\nTwo\r\n', is)).toBe('One\r\nTwo\r\n')
  expect(withoutPicture('![[B.svg]] [[A.svg]]', is)).toBeNull()
})
describe('saving a drawing again', () => {
  afterEach(() => { vi.restoreAllMocks() })
  const vault = (etag: string | null) => ({ files: new Map([['a.svg', etag]]), placeOf: (p: string) => (etag ? p : null), fileSaved: vi.fn(), fileUrl: () => '/x', sync: vi.fn(async () => false) })
  const file = new Blob(['<svg/>'])
  it('replaces the version that was opened, and no other', async () => {
    const put = vi.spyOn(api, 'replaceFile').mockResolvedValue({ etag: 'e2', size: 6, text: null })
    const v = vault('e1')
    expect(await replaced(v, { path: 'a.svg', etag: 'e1' }, file)).toBe(true)
    expect(v.fileSaved).toHaveBeenCalledWith('a.svg', 'e2', 6)
    put.mockClear()
    expect(await replaced(v, { path: 'a.svg', etag: 'older' }, file)).toBe(false)
    expect(await replaced(v, { path: null, etag: null }, file)).toBe(false)
    expect(await replaced(vault(null), { path: 'a.svg', etag: null }, file)).toBe(false)
    expect(put).not.toHaveBeenCalled()
  })
  it('says so if the server does not take it', async () => {
    vi.spyOn(api, 'replaceFile').mockRejectedValue(new ApiError(409, 'changed'))
    const v = vault('e1')
    expect(await replaced(v, { path: 'a.svg', etag: 'e1' }, file)).toBe(false)
    expect(v.fileSaved).not.toHaveBeenCalled()
  })
})
