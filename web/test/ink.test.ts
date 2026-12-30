// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { insertNewline, deleteCharBackward, deleteCharForward } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorState, type StateCommand } from '@codemirror/state'
import { describe, expect, it, vi } from 'vitest'
import { readDrawing, svgOf, withoutPicture, withPicture, type Drawing } from '../src/drawing/drawing.ts'
import { api, ApiError } from '../src/api.ts'
import { keepDraft, keptDraft, keptInk } from '../src/drawing/save.ts'
import { keepInk } from '../src/ink/keep.ts'
import { findInk, placeFor } from '../src/ink/lines.ts'
import { showInk } from '../src/ink/show.ts'
import { InkStore } from '../src/ink/store.ts'
import { fitTo } from '../src/ink/svg.ts'
import { render } from '../src/cards/markdown.ts'

const INK = '![[a.svg|ink]]'
const textOf = (f: Blob) => new Promise<string>(done => { const r = new FileReader(); r.onload = () => done(r.result as string); r.readAsText(f) })
const page = (over = true): Drawing => ({ width: 432, paper: 'blank', strokes: [{ points: [20, 50, 60, 52], color: '#1d5a9c', width: 2, marker: false }], page: { size: 17, top: 40, over } })
/** `|` is the cursor, `[` and `]` a selection. */
const at = (text: string) => {
  const [a, b] = [text.search(/‹|\|(?!ink)/), text.indexOf('›')]
  const doc = text.replace(/[|‹›]/g, (c, i: number) => (c === '|' && text.slice(i, i + 4) === '|ink' ? c : ''))
  return EditorState.create({ doc, selection: { anchor: a, head: b < 0 ? a : b - 1 }, extensions: [keepInk, markdown({ base: markdownLanguage })] })
}
const after = (state: EditorState) => { const { head } = state.selection.main; const d = state.doc.toString(); return d.slice(0, head) + '^' + d.slice(head) }
const run = (text: string, command: unknown) => { let state = at(text); (command as StateCommand)({ state, dispatch: tr => { state = tr.state } }); return after(state) }
const type = (text: string, insert: string) => { const s = at(text); return after(s.update(s.replaceSelection(insert), { userEvent: 'input.type' }).state) }

describe('writing on the page', () => {
  it('keeps where it belongs in the file, and other drawings stay as they are', () => {
    const svg = svgOf(page())
    expect(svg).toContain('data-paper="blank" data-page="17 40 1" width="432"')
    expect(readDrawing(svg)).toEqual(page())
    expect(readDrawing(svgOf({ width: 400, paper: 'lines', strokes: [] }))!.page).toBeUndefined()
  })
  it('knows the line it belongs to, also below the schedule of a flashcard', () => {
    const doc = EditorState.create({ doc: `Q::A\n<!--SR:!2026-01-01,1,250-->\n${INK}\n![[b.svg|ink]]\n\n- x\n  ${INK}` }).doc
    expect(findInk(doc).map(i => [i.target, doc.lineAt(i.anchor).text])).toEqual([['a.svg', 'Q::A'], ['b.svg', 'Q::A'], ['a.svg', '- x']])
  })
  it('stays with its line while somebody types', () => {
    expect(run(`one|\n${INK}\ntwo`, insertNewline)).toBe(`one\n${INK}\n^\ntwo`)
    expect(type(`one|\n${INK}`, 'x')).toBe(`onex^\n${INK}`)
    expect(type(`one|\n${INK}\nz`, 'x\ny')).toBe(`onex\n${INK}\ny^\nz`)
    expect(run(`one\n${INK}\n‹›two`.replace('‹›', '|'), deleteCharBackward)).toBe(`one^two\n${INK}`)
    expect(run(`one|\n${INK}\ntwo`, deleteCharForward)).toBe(`one^two\n${INK}`)
    expect(run(`one|\n${INK}`, deleteCharForward)).toBe(`one^\n${INK}`)
    expect(type(`on‹e\n${INK}\ntw›o\nx`, '')).toBe(`on^o\n${INK}\nx`)
    // A line that is deleted takes its writing with it, but one that is only emptied does not.
    expect(type(`zero‹\none›\n${INK}\ntwo`, '')).toBe('zero^\ntwo')
    expect(type(`zero\n‹one›\n${INK}\ntwo`, '')).toBe(`zero\n^\n${INK}\ntwo`)
  })
  it('finds a place that breaks nothing', () => {
    const put = (doc: string, n: number, below = false) => {
      const s = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage })] })
      const p = placeFor(s, s.doc.line(n), below, 'a.svg')
      const next = s.update({ changes: p.change! }).state.doc
      expect(findInk(next).some(i => i.anchor === p.anchorAfter)).toBe(true)
      return [next.toString(), p.over]
    }
    expect(put('one\ntwo', 1)).toEqual([`one\n${INK}\ntwo`, true])
    expect(put('one\n\ntwo', 2)).toEqual([`one\n\n${INK}\n\ntwo`, false])
    expect(put('one', 1, true)).toEqual([`one\n\n${INK}\n`, false])
    expect(put('one\n', 1, true)).toEqual([`one\n\n${INK}\n`, false])
    expect(put('> - a\nb', 1)).toEqual([`> - a\n>   ${INK}\nb`, true])
    expect(put('Q::A\n<!--SR:!2026-01-01,1,250-->\nb', 1)).toEqual([`Q::A\n<!--SR:!2026-01-01,1,250-->\n${INK}\nb`, true])
    expect(put('| a |\n| - |\n| 1 |\n\nb', 1)).toEqual([`| a |\n| - |\n| 1 |\n\n${INK}\n\nb`, true])
    expect(put('```\ncode\n```', 2)).toEqual([`\`\`\`\ncode\n\`\`\`\n\n${INK}\n`, true])
    expect(put('---\na: b\n---\ntext', 2)).toEqual([`---\na: b\n---\ntext\n${INK}`, true])
  })
  it('gets smaller with its text where there is less room, and larger with larger text', () => {
    expect(fitTo(page(), 400, 17)).toEqual({ scale: 1, width: 400, zoom: 1 })
    expect(fitTo(page(), 200, 17)).toEqual({ scale: 0.5, width: 400, zoom: 0.5 })
    const big = fitTo(page(), 1000, 34)
    expect(big).toEqual({ scale: 2, width: 800, zoom: 1 })
  })
  it('can be moved to another file and taken out again', () => {
    expect(withPicture(`x\n${INK}`, x => x === 'a.svg', 'b.svg')).toBe('x\n![[b.svg|ink]]')
    expect(withoutPicture(`x\n${INK}\ny`, x => x === 'a.svg')).toBe('x\ny')
  })
  it('is over its line in a finished note', async () => {
    vi.stubGlobal('fetch', async (u: string) => new Response(u.endsWith('own') ? svgOf(page(false)) : svgOf(page())))
    const show = async (text: string, url: string) => {
      const root = document.createElement('div')
      document.body.append(root)
      Object.defineProperty(root, 'clientWidth', { value: 400 })
      Object.assign(root.style, { padding: '0px', fontSize: '17px', borderLeftWidth: '0px' })
      root.innerHTML = render(text, { note: () => null, file: () => url } as never)
      for (const img of root.querySelectorAll<HTMLImageElement>('img.ink')) await showInk(img, root)
      return root
    }
    const a = await show(`one\ntwo **b**\n${INK}\nthree`, '/f/over')
    expect(a.querySelector('.ink-over > div')!.textContent!.trim()).toBe('two b')
    expect(a.querySelectorAll('.ink-over path')).toHaveLength(1)
    expect(a.querySelector('img')).toBeNull()
    const h = await show(`# Title\n${INK}\n\ntext`, '/f/over')
    expect(h.querySelector('.ink-over > h1')!.textContent).toBe('Title')
    expect(h.querySelectorAll('p')).toHaveLength(1)
    const own = await show(`one\n\n${INK}\n\ntwo`, '/f/own')
    expect(own.querySelector('.ink-own')!.textContent).toBe('')
    vi.unstubAllGlobals()
  })
})

describe('the store of the writing', () => {
  const vaultOf = () => {
    const files = new Map<string, string | null>()
    return { files, added: [] as string[], findFile: (x: string) => [...files.keys()].find(p => p.endsWith(x)) ?? null, fileUrl: (p: string) => p, placeOf: () => null, sync: async () => false, fileSaved: () => {},
      async addFile(path: string, f: Blob) { files.set(path, null); this.added.push(path + ' ' + (await textOf(f)).match(/<path stroke/g)!.length); return path } }
  }
  const host = () => ({ folder: () => 'Files', stamp: () => 'now', moved: vi.fn(), emptied: vi.fn() })
  const two = (d: Drawing): Drawing => ({ ...d, strokes: [...d.strokes, ...d.strokes] })
  it('writes a new file at the end, and steps go back and forth', async () => {
    const vault = vaultOf()
    const s = new InkStore(vault as never, 'ink-a')
    s.host = host()
    const { path, link } = s.create('N.md')!
    expect(s.create('N.md')!.path).not.toBe(path)
    s.change(path, page(), { ...page(), strokes: [] })
    s.change(path, two(page()))
    expect(s.find(link, 'N.md')).toBe(path)
    s.undo()
    expect(s.drawing(path, 'N.md')!.strokes).toHaveLength(1)
    s.redo()
    expect(s.drawing(path, 'N.md')!.strokes).toHaveLength(2)
    await vi.waitFor(async () => expect(await keptInk('ink-a')).toHaveLength(1))
    await s.finish()
    expect(vault.added).toEqual([`${path} 2`])
    expect(s.waiting).toBe(false)
    await vi.waitFor(async () => expect(await keptInk('ink-a')).toHaveLength(0))
  })
  it('takes a page without a stroke out of the note', async () => {
    const vault = vaultOf()
    const s = new InkStore(vault as never, 'ink-b')
    const h = (s.host = host())
    const { path } = s.create('N.md')!
    s.change(path, page(), { ...page(), strokes: [] })
    s.undo()
    await s.finish()
    expect(h.emptied).toHaveBeenCalledWith('N.md', path)
    expect(vault.added).toEqual([])
  })
  it('loses no stroke when the app is closed, and leaves an open drawing alone', async () => {
    const s = new InkStore(vaultOf() as never, 'ink-c')
    s.host = host()
    const { path } = s.create('N.md')!
    s.change(path, page(), { ...page(), strokes: [] })
    await keepDraft('ink-c', { id: 'open', note: 'N.md', path: null, etag: null, drawing: page() })
    await vi.waitFor(async () => expect(await keptInk('ink-c')).toHaveLength(1))
    expect((await keptDraft('ink-c'))!.id).toBe('open')
    const vault = vaultOf()
    const again = new InkStore(vault as never, 'ink-c')
    again.host = host()
    await again.recover()
    expect(vault.added).toEqual([`${path} 1`])
  })
  it('goes along when its note and its file are renamed, also while it is being saved', async () => {
    const vault = vaultOf()
    const s = new InkStore(vault as never, 'ink-move')
    s.host = host()
    vault.files.set('Old/a.svg', '1')
    vault.placeOf = ((p: string) => p) as never
    let there = svgOf(page())
    vi.stubGlobal('fetch', async () => new Response(there))
    s.drawing('Old/a.svg', 'Old/N.md')
    await vi.waitFor(() => expect(s.drawing('Old/a.svg', 'Old/N.md')).toBeTruthy())
    s.change('Old/a.svg', two(page()))
    const rename = () => {
      vault.files.delete('Old/a.svg'); vault.files.set('New/a.svg', '1')
      s.renamed(new Map([['Old/N.md', 'New/N.md'], ['Old/a.svg', 'New/a.svg']]))
    }
    const put = vi.spyOn(api, 'replaceFile').mockImplementationOnce(async (_p, _e, file) => { there = await textOf(file as Blob); rename(); return { etag: '2', size: 1 } as never })
    await s.save()
    expect([vault.added, s.waiting]).toEqual([[], true])
    await vi.waitFor(async () => expect((await keptInk('ink-move')).map(d => [d.path, d.note])).toEqual([['New/a.svg', 'New/N.md']]))
    // The next time it finds out that it has arrived already, and makes no second file.
    vault.sync = async () => { vault.files.set('New/a.svg', '2'); return true }
    put.mockRejectedValueOnce(new ApiError(409, 'changed'))
    await s.save()
    expect([vault.added, s.waiting]).toEqual([[], false])
    s.undo()
    expect(s.drawing('New/a.svg', 'New/N.md')!.strokes).toHaveLength(1)
    s.close()
    put.mockRestore()
    vi.unstubAllGlobals()
  })
  it('waits without a connection instead of making another file', async () => {
    const vault = vaultOf()
    const s = new InkStore(vault as never, 'ink-d')
    s.host = host()
    const { path } = s.create('N.md')!
    s.change(path, page(), { ...page(), strokes: [] })
    await s.finish()
    vault.files.set(path, 'v1')
    s.change(path, two(page()))
    await s.finish()
    expect(vault.added).toHaveLength(1)
    expect(s.waiting).toBe(true)
  })
  it.each([false, true])('makes no second file if an answer got lost and more is written, with a restart: %s', async restart => {
    const server = { etag: 1, text: svgOf(page()) }
    let lose = true
    const moved = vi.fn()
    const vaultWith = () => {
      const files = new Map<string, string | null>([['a.svg', restart && server.etag > 1 ? '2' : '1']])
      return { ...vaultOf(), files, fileUrl: (p: string) => `${p}?${restart}${files.get(p)}`, placeOf: (p: string) => p, fileSaved: (p: string, e: string) => files.set(p, e), sync: async () => { if (lose) return false; files.set('a.svg', String(server.etag)); return true } }
    }
    vi.stubGlobal('fetch', async () => new Response(server.text))
    const put = vi.spyOn(api, 'replaceFile').mockImplementation(async (_path, etag, file) => {
      if (etag !== String(server.etag)) throw new ApiError(409, 'changed')
      server.text = await textOf(file as Blob); server.etag++
      if (lose) throw new ApiError(0, 'lost')
      return { etag: String(server.etag), size: 1, text: 0 } as never
    })
    const name = 'ink-lost-' + restart
    let vault = vaultWith()
    let s = new InkStore(vault as never, name)
    s.host = { ...host(), moved }
    s.drawing('a.svg', 'N.md')
    await vi.waitFor(() => expect(s.drawing('a.svg', 'N.md')).toBeTruthy())
    s.change('a.svg', two(page()))
    await s.save()
    expect([server.etag, s.waiting]).toEqual([2, true])
    s.change('a.svg', two(two(page())))
    lose = false
    if (restart) {
      await vi.waitFor(async () => expect((await keptInk(name))[0]!.drawing.strokes).toHaveLength(4))
      vault = vaultWith()
      s = new InkStore(vault as never, name)
      s.host = { ...host(), moved }
      await s.recover()
    } else await s.save()
    expect([vault.added, moved.mock.calls, s.waiting, readDrawing(server.text)!.strokes.length]).toEqual([[], [], false, 4])
    put.mockRestore()
    vi.unstubAllGlobals()
  })
})
