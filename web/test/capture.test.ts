import { readFileSync } from 'node:fs'
import { afterEach, expect, test, vi } from 'vitest'
import { appendText, fileName, takeShared } from '../src/capture.ts'

const page = (search: string) => { vi.stubGlobal('location', { search, pathname: '/' }); vi.stubGlobal('history', { replaceState: vi.fn() }) }
/** Cache Storage with what the service worker puts there. */
function shared(entries: Record<string, Response>) {
  vi.stubGlobal('caches', { has: async () => true, open: async () => ({ keys: async () => Object.keys(entries), match: async (k: string) => entries[k]?.clone() }) })
}
afterEach(() => vi.unstubAllGlobals())

test('text from an older installed app comes with the address, without repeating itself', async () => {
  page('?share&title=News&text=News%20https://a.example&url=https://a.example')
  expect(await takeShared()).toEqual({ text: 'News https://a.example', files: [], failed: false, left: false })
  expect(history.replaceState).toHaveBeenCalledWith(null, '', '/#home')
})
test('several shares wait together: texts and files with their names', async () => {
  page('?share')
  shared({
    '/shared/1-text': Response.json({ title: '', text: 'first', url: '' }),
    '/shared/1-0': new Response('png', { headers: { 'X-Name': encodeURIComponent('Fötzeli 1.png'), 'Content-Type': 'image/png' } }),
    '/shared/2-text': Response.json({ title: 'T', text: '', url: 'https://b.example' }),
  })
  const s = await takeShared()
  expect(s.text).toBe('first\nT\nhttps://b.example')
  expect(s.files.map(f => [f.name, f.type, f.size])).toEqual([['Fötzeli 1.png', 'image/png', 3]])
})
test('a share that did not fit says so', async () => {
  page('?share=failed')
  expect((await takeShared()).failed).toBe(true)
})
test('the service worker takes large files, and says when something is left out', async () => {
  const kept = new Map<string, Response>()
  const cache = { keys: async () => [...kept.keys()], match: async (k: string) => kept.get(k), put: async (k: string, r: Response) => { kept.set(k, r) } }
  const code = readFileSync(new URL('../sw.js', import.meta.url), 'utf8')
  const share = new Function('self', 'caches', 'Response', code.replaceAll('VERSION', '1') + '\nreturn shared')({ addEventListener() {} }, { open: async () => cache }, Object.assign(class extends Response {}, { redirect: (to: string) => to })) as (r: unknown) => Promise<string>
  const sized = (name: string, mb: number) => Object.defineProperty(new File(['x'], name), 'size', { value: mb * 1024 * 1024 })
  const send = (...files: File[]) => share({ formData: async () => ({ get: () => '', getAll: () => files }) })
  const names = () => [...kept.values()].map(r => r.headers.get('X-Name'))
  vi.spyOn(Date, 'now').mockReturnValue(1)
  expect(await send(sized('film.mp4', 150))).toBe('/?share')
  expect(await send(sized('huge.mp4', 201), sized('b.pdf', 1))).toBe('/?share=left')
  expect(names()).toEqual(['film.mp4', 'b.pdf'])
  // What waits already counts as well, and is not thrown away.
  expect(await send(...[1, 2, 3, 4, 5].map(n => sized(n + '.mp4', 199)))).toBe('/?share=left')
  expect(names()).toEqual(['film.mp4', 'b.pdf', '1.mp4', '2.mp4', '3.mp4', '4.mp4'])
  vi.restoreAllMocks()
  page('?share=left')
  shared({})
  expect(await takeShared()).toMatchObject({ failed: false, left: true })
})
test('names that work in links', () => {
  expect(fileName('image.png', '2026')).toBe('Pasted image 2026.png')
  expect(fileName('a/b:c [1]#x|y.pdf', '')).toBe('a-b-c -1--x-y.pdf')
  expect(fileName('..', '')).toBe('file')
})
test('text at the end of another note', () => {
  expect(appendText('', ' x ')).toBe('x\n')
  expect(appendText('# A\n\n\n', 'x\ny')).toBe('# A\n\nx\ny\n')
})
