import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError } from '../src/api.ts'
import { erased, heightOf, readDrawing, svgOf, withoutPicture, withPicture, type Drawing } from '../src/drawing/drawing.ts'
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
