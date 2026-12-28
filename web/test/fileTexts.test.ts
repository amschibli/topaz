import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { heightOf, sheetsOf, svgOf } from '../src/drawing/drawing.ts'
import { readNote, searchNotes } from '../src/ai/tools.ts'
import { api, ApiError, type FileText } from '../src/api.ts'
import { forgetDevice } from '../src/forget.ts'
import { docOf, FileTexts, matchTexts, pageOf, usesOf } from '../src/fileTexts.ts'
import { find } from '../src/search.ts'

/** What the made-up PDF files hold. Null is a scanned page, a missing file is a damaged one. */
let pdfs: Record<string, (string | null)[]> = {}
vi.mock('../src/pdf/read.ts', () => ({
  lookInto: async (file: Blob) => {
    const pages = pdfs[await file.text()]
    return pages ? { texts: async () => [...pages], picture: async (n: number) => new Blob([`page ${n}`]), close() {} } : null
  },
}))

const text = (path: string, x: Partial<FileText> = {}): FileText => ({ rev: 1, path, etag: 'e', size: 9, at: 0, pages: ['x'], ...x })

describe('which text belongs to which file', () => {
  const match = (texts: FileText[], files: Record<string, string | null>, sizes: Record<string, number> = {}) => {
    const r = matchTexts(texts, new Map(Object.entries(files)), new Map(Object.entries(sizes)))
    return { of: [...r.of].map(([p, x]) => [p, x.path]), moved: r.moved.map(([x, to]) => [x.path, to]), gone: r.gone.map(x => x.path) }
  }
  it('keeps it as long as the file is the same', () => {
    expect(match([text('a.jpg')], { 'a.jpg': 'e' }).of).toEqual([['a.jpg', 'a.jpg']])
    // Another version, but the same size: a server that was set up anew.
    expect(match([text('a.jpg')], { 'a.jpg': 'new' }, { 'a.jpg': 9 }).of).toHaveLength(1)
    expect(match([text('a.jpg')], { 'a.jpg': 'new' }, { 'a.jpg': 10 })).toEqual({ of: [], moved: [], gone: [] })
    // Not uploaded yet.
    expect(match([text('a.jpg')], { 'a.jpg': null }).of).toHaveLength(1)
  })
  it('follows a file that was moved or renamed', () => {
    expect(match([text('a.jpg')], { 'Fotos/a.jpg': 'e2', 'b.jpg': 'x' }, { 'Fotos/a.jpg': 9, 'b.jpg': 9 })).toEqual({ of: [['Fotos/a.jpg', 'a.jpg']], moved: [['a.jpg', 'Fotos/a.jpg']], gone: [] })
    expect(match([text('a.jpg')], { 'tafel.jpg': 'e' }).moved).toEqual([['a.jpg', 'tafel.jpg']])
    expect(match([text('a.jpg')], { 'note.canvas': 'e', 'b.jpg': 'x' }, { 'b.jpg': 9 }).gone).toEqual(['a.jpg'])
    // Two texts never go to the same file.
    expect(match([text('1/a.jpg'), text('2/a.jpg', { rev: 2 })], { 'a.jpg': 'e' })).toMatchObject({ moved: [['1/a.jpg', 'a.jpg']], gone: ['2/a.jpg'] })
  })
})

it('knows on which page a word is', () => {
  const d = docOf('s.pdf', ['one', null, 'three words'])
  expect(d.text).toBe('one\n\n\n\nthree words')
  expect([0, 2, 7, 12].map(at => pageOf(d, at))).toEqual([1, 1, 3, 3])
  const hit = find([d], 'words').hits[0]!
  expect(pageOf(d, hit.at!.from)).toBe(3)
})
it('finds the notes that show a picture', () => {
  const files = new Map([['tafel 1.jpg', 'Fotos/Tafel 1.jpg'], ['fotos/tafel 1.jpg', 'Fotos/Tafel 1.jpg']])
  const notes = [{ path: 'a.md', text: 'See ![[Tafel 1.jpg|300]]' }, { path: 'b.md', text: 'x ![board](Fotos/Tafel%201.jpg "today")' }, { path: 'c.md', text: 'Tafel 1 is only mentioned' }, { path: 'd.md', text: '![[Tafel 2.jpg]]' }]
  const uses = usesOf(notes, 'Fotos/Tafel 1.jpg', target => files.get(target.toLowerCase()) ?? null)
  expect(uses.map(u => u.path)).toEqual(['a.md', 'b.md'])
  expect(notes[0]!.text.slice(uses[0]!.from, uses[0]!.to)).toContain('Tafel 1.jpg')
})

describe('the AI chat', () => {
  const vault = { notes: new Map([['Bio.md', { path: 'Bio.md', text: 'Cells and more' }]]), links: { resolve: () => null }, connections: { back: new Map(), out: new Map() } } as never
  const files = [docOf('Fotos/Tafel.jpg', ['Die Mitochondrien sind das Kraftwerk der Zelle\npassword: hunter2-geheim']), docOf('Skript.pdf', ['Intro', 'Osmose erklärt'])]
  it('finds and reads pictures and PDF files', () => {
    expect(searchNotes(vault, { query: 'Mitochondrien' }, [], files)).toMatchObject({ found: 1, text: expect.stringContaining('Fotos/Tafel.jpg') })
    expect(searchNotes(vault, { query: 'Mitochondrien', folder: 'Bio' }, [], files).found).toBe(0)
    expect(searchNotes(vault, { query: 'Mitochondrien', tag: 'bio' }, [], files).found).toBe(0)
    expect(readNote(vault, { path: 'skript.pdf' }, files).text).toBe('<file path="Skript.pdf">\n[Page 1]\nIntro\n\n[Page 2]\nOsmose erklärt\n</file>')
    expect(readNote(vault, { path: 'Tafel.jpg' }, files).path).toBe('Fotos/Tafel.jpg')
    expect(readNote(vault, { path: 'Bio.md' }, files).text).toContain('<note path="Bio.md">')
  })
  it('does not get passwords from them', () => {
    const said = searchNotes(vault, { query: 'password' }, [], files).text + readNote(vault, { path: 'Tafel.jpg' }, files).text
    expect(said).toContain('password')
    expect(said).not.toContain('hunter2')
  })
})

describe('reading by itself', () => {
  let texts: FileTexts
  let server: FileText[]
  let files: Map<string, string | null>
  let sizes: Map<string, number>
  let asked: string[]
  let seen: string[]
  let rev = 0
  let listVersion = 1
  const vault = { notes: new Map(), fileUrl: (p: string) => 'http://topaz.test/' + p, findFile: () => null, subscribe: () => () => {}, get files() { return files }, get sizes() { return sizes }, get listVersion() { return listVersion } }
  const set = (list: Record<string, number>) => { files = new Map(Object.keys(list).map(p => [p, 'e-' + p])); sizes = new Map(Object.entries(list)); listVersion++ }
  const ready = async (o: Partial<FileTexts['options']> = {}) => { texts.options = { ai: 'home', model: '', auto: false, pdfs: true, ...o }; await texts.start() }
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    server = []; asked = []; seen = []; pdfs = {}
    const store: Record<string, string> = {}
    vi.stubGlobal('sessionStorage', {})
    vi.stubGlobal('localStorage', { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v }, removeItem: (k: string) => { delete store[k] } })
    // As much of a browser as is needed to make a picture smaller.
    vi.stubGlobal('createImageBitmap', async (b: Blob) => { const name = await b.text(); if (name.includes('broken')) throw new Error('no picture'); return { width: 4000, height: 3000, name, close() {} } })
    vi.stubGlobal('document', { createElement: () => { let size = ''; let name = ''; return { width: 0, height: 0, getContext() { size = `${this.width}×${this.height}`; return { fillRect() {}, drawImage(p: { name: string }) { name = p.name } } }, toBlob(done: (b: Blob) => void) { done(new Blob([`${name} ${size}`])) } } } })
    vi.stubGlobal('fetch', async (url: string) => { const p = decodeURI(url.replace('http://topaz.test/', '')); asked.push(p); return p.includes('missing') ? new Response('', { status: 404 }) : new Response(p) })
    vi.spyOn(api, 'fileTexts').mockImplementation(async since => ({ texts: server.filter(x => x.rev > since), revs: server.map(x => x.rev), more: false }))
    vi.spyOn(api, 'putFileText').mockImplementation(async x => { server = [...server.filter(o => o.path !== x.path), { ...x, rev: ++rev, at: Date.now() }]; return { rev, at: Date.now() } })
    vi.spyOn(api, 'forgetFileTexts').mockImplementation(async paths => { server = paths ? server.filter(x => !paths.includes(x.path)) : [] })
    vi.spyOn(api, 'readPicture').mockImplementation(async (_a, _m, jpeg) => { const what = await jpeg.text(); seen.push(what); return { text: 'Text of ' + what } })
    texts = new FileTexts(vault as never, 'db' + ++rev)
  })
  afterEach(async () => { texts.close(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)
  /** Time passes, and what was started in it gets the chance to end. */
  const calm = async (minutes: number) => { for (let i = 0; i < minutes * 4; i++) { await wait(15_000); for (let n = 0; n < 5; n++) await new Promise(r => setImmediate(r)) } }
  const settled = async (until: () => boolean) => { for (let i = 0; i < 100 && !until(); i++) { await wait(1000); for (let n = 0; n < 5; n++) await new Promise(r => setImmediate(r)) } expect(until()).toBe(true) }

  it('looks into PDF files, but sends nothing to an AI unasked', async () => {
    pdfs = { 'a.pdf': ['Osmosis', null], 'locked.pdf': undefined! }
    set({ 'a.pdf': 9e4, 'locked.pdf': 9e4, 'photo.jpg': 9e4, 'icon.png': 500, 'video.mp4': 9e4 })
    await ready()
    await settled(() => server.length === 2)
    await calm(5)
    expect(texts.of('a.pdf')).toEqual(['Osmosis', null])
    // It is known now that it cannot be read, so nobody tries again.
    expect(texts.of('locked.pdf')).toEqual([])
    expect(texts.missing()).toEqual({ pdfs: [], pictures: ['photo.jpg'], scans: ['a.pdf'], pages: 1 })
    expect(asked.sort()).toEqual(['a.pdf', 'locked.pdf'])
    expect(seen).toEqual([])
    expect(texts.docs().map(d => d.path)).toEqual(['a.pdf'])
  })
  it('reads everything when asked, in a size that is enough', async () => {
    pdfs = { 'a.pdf': ['Osmosis', null, null] }
    set({ 'a.pdf': 9e4, 'photo.jpg': 9e4, 'icon.png': 500 })
    await ready({ pdfs: false })
    const progress = new Set<string>()
    texts.subscribe(() => progress.add(`${texts.state.done}/${texts.state.total}`))
    texts.options.pdfs = true
    await texts.readAll()
    expect(seen).toEqual(['photo.jpg 2000×1500', 'page 2', 'page 3'])
    expect(texts.of('a.pdf')).toEqual(['Osmosis', 'Text of page 2', 'Text of page 3'])
    expect(progress).toContain('4/4')
    // A single one can be read again, also a small one.
    await texts.read('a.pdf', 2)
    await texts.read('icon.png')
    expect(seen.slice(3)).toEqual(['page 2', 'icon.png 2000×1500'])
    expect(server.map(x => x.path).sort()).toEqual(['a.pdf', 'icon.png', 'photo.jpg'])
  })
  it('reads handwriting too, a long page in parts, but no logos unasked', async () => {
    const line = (y: number) => ({ points: [20, y, 200, y + 10], color: '#111111', width: 2, marker: false })
    const long = svgOf({ width: 500, paper: 'lines', strokes: [40, 80, 120, 560, 640, 700, 1500].map(line) })
    vi.stubGlobal('Image', class { src = ''; naturalWidth = 300; naturalHeight = 200; name = 'ink'; async decode() {} })
    vi.stubGlobal('fetch', async (url: string) => new Response(url.includes('logo') ? '<svg xmlns="http://www.w3.org/2000/svg"/>' : long))
    set({ 'Drawing.svg': 900, 'logo.svg': 900 })
    await ready()
    await texts.readAll()
    expect(seen).toHaveLength(3)
    expect(texts.of('Drawing.svg')![0]).toMatch(/^Text of ink .*\n\nText of ink .*\n\nText of ink /)
    expect(texts.of('logo.svg')).toEqual([''])
    expect(texts.missing().pictures).toEqual([])
    await texts.read('logo.svg')
    expect(texts.of('logo.svg')![0]).toContain('Text of ink')
    // With a new version, the old text no longer counts.
    files = new Map([['Drawing.svg', 'new']]); sizes = new Map([['Drawing.svg', 950]]); listVersion++
    expect(texts.missing().pictures).toEqual(['Drawing.svg'])
  })
  it('cuts a page between the lines', () => {
    const line = (y: number) => ({ points: [20, y, 200, y + 40], color: '#111111', width: 2, marker: false })
    const d = { width: 500, paper: 'blank' as const, strokes: [40, 580, 640].map(line) }
    const [first, second, ...more] = sheetsOf(d)
    expect(more).toEqual([])
    expect(first![0]).toBe(0)
    expect(first![1]).toBeGreaterThan(90)
    expect(first![1]).toBeLessThan(580)
    expect(second).toEqual([first![1], heightOf(d)])
    expect(sheetsOf({ ...d, strokes: [] })).toEqual([])
  })
  it('reads new pictures by itself if that is turned on, each only once', async () => {
    set({ 'photo.jpg': 9e4, 'broken.jpg': 9e4, 'missing.jpg': 9e4 })
    await ready({ auto: true })
    await settled(() => server.length === 1)
    await calm(10)
    expect(seen).toEqual(['photo.jpg 2000×1500'])
    expect(asked.sort()).toEqual(['broken.jpg', 'missing.jpg', 'photo.jpg'])
    set({ 'photo.jpg': 9e4, 'broken.jpg': 9e4, 'missing.jpg': 9e4, 'second.jpg': 9e4 })
    texts.touch()
    await settled(() => server.length === 2)
    expect(seen).toEqual(['photo.jpg 2000×1500', 'second.jpg 2000×1500'])
  })
  it('waits longer and longer if the AI does not answer', async () => {
    set({ 'photo.jpg': 9e4 })
    const ask = vi.mocked(api.readPicture).mockRejectedValue(new ApiError(502, 'The AI service could not be reached'))
    await ready({ auto: true })
    await settled(() => texts.state.problem !== null)
    expect(texts.state).toMatchObject({ reading: false, problem: 'The AI service could not be reached' })
    await calm(60)
    expect(ask.mock.calls.length).toBeLessThan(9)
    ask.mockResolvedValue({ text: 'Back again' })
    await calm(61)
    expect(server).toHaveLength(1)
    expect(texts.state.problem).toBeNull()
  })
  it('lets someone who waits go first', async () => {
    pdfs = { 'long.pdf': Array(9).fill(null) }
    set({ 'long.pdf': 9e4, 'photo.jpg': 9e4 })
    let release = () => {}
    vi.mocked(api.readPicture).mockImplementation(async (_a, _m, jpeg, signal) => {
      const what = await jpeg.text()
      if (what.startsWith('page')) await new Promise<void>((done, fail) => { release = done; signal.addEventListener('abort', () => fail(new Error('aborted'))) })
      return { text: 'Text of ' + what }
    })
    await ready({ auto: true })
    texts.options.auto = true
    await settled(() => server.some(x => x.path === 'long.pdf') && texts.state.reading && !!texts.of('photo.jpg'))
    await texts.read('photo.jpg')
    expect(texts.state.problem).toBeNull()
    release()
  })
  it('takes over what other devices have read, and lets go of what they deleted', async () => {
    set({ 'photo.jpg': 9e4 })
    server = [text('photo.jpg', { rev: ++rev, etag: 'e-photo.jpg', pages: ['From the phone'] })]
    await ready()
    expect(texts.of('photo.jpg')).toEqual(['From the phone'])
    server = []
    await texts.pull()
    expect(texts.of('photo.jpg')).toBeNull()
  })
  it('moves the text along with its file, and forgets it a week after the file is gone', async () => {
    set({ 'photo.jpg': 9e4, 'other.jpg': 9e4 })
    server = [text('photo.jpg', { rev: ++rev, etag: 'e-photo.jpg', size: 9e4 }), text('other.jpg', { rev: ++rev, etag: 'e-other.jpg', size: 9e4 })]
    set({ 'Fotos/photo.jpg': 9e4 })
    await ready()
    expect(texts.of('Fotos/photo.jpg')).toEqual(['x'])
    await settled(() => server.length === 2 && server.some(x => x.path === 'Fotos/photo.jpg'))
    expect(server.map(x => x.path).sort()).toEqual(['Fotos/photo.jpg', 'other.jpg'])
    vi.setSystemTime(Date.now() + 8 * 86_400_000)
    texts.touch()
    await settled(() => server.length === 1)
    expect(server[0]!.path).toBe('Fotos/photo.jpg')
    expect(seen).toEqual([])
  })
  it('is there without a connection, and gone after logging out', async () => {
    set({ 'photo.jpg': 9e4 })
    server = [text('photo.jpg', { rev: ++rev, etag: 'e-photo.jpg' })]
    const name = 'db-offline'
    const open = async () => { const t = new FileTexts(vault as never, name); await t.start(); t.close(); return t.of('photo.jpg') }
    expect(await open()).toEqual(['x'])
    vi.mocked(api.fileTexts).mockRejectedValue(new ApiError(0, 'No connection to the server'))
    expect(await open()).toEqual(['x'])
    await forgetDevice(name)
    expect(await open()).toBeNull()
  })
  it('does not use mobile data', async () => {
    vi.stubGlobal('navigator', { connection: { type: 'cellular' } })
    pdfs = { 'a.pdf': ['Osmosis'] }
    set({ 'a.pdf': 9e4 })
    await ready({ auto: true })
    await calm(10)
    expect(asked).toEqual([])
  })
})
