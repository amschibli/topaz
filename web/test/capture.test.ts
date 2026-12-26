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
  expect(await takeShared()).toEqual({ text: 'News https://a.example', files: [], failed: false })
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
test('names that work in links', () => {
  expect(fileName('image.png', '2026')).toBe('Pasted image 2026.png')
  expect(fileName('a/b:c [1]#x|y.pdf', '')).toBe('a-b-c -1--x-y.pdf')
  expect(fileName('..', '')).toBe('file')
})
test('text at the end of another note', () => {
  expect(appendText('', ' x ')).toBe('x\n')
  expect(appendText('# A\n\n\n', 'x\ny')).toBe('# A\n\nx\ny\n')
})
