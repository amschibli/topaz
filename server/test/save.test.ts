import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MockDav } from '../src/mock-dav.ts'
import { merge, readMany, saveNote } from '../src/save.ts'
import { cleanEtag, PreconditionFailed, WebDav } from '../src/webdav.ts'

const BASE = 'title\n\none\ntwo\nthree\nfour\nfive\n'
const NOTE = 'Notes/Ünï #1 100%.md'
const NOW = new Date('2026-12-25T15:30:12Z')
let mock: MockDav
let dav: WebDav

beforeEach(async () => {
  mock = new MockDav()
  await mock.listen()
  mock.put(NOTE, BASE)
  dav = new WebDav({ baseUrl: mock.baseUrl, username: mock.username, password: mock.password })
})
afterEach(() => mock.close())

const conflictCopies = () => [...mock.files.keys()].filter(p => p.includes('(conflict'))
async function edit(content: string) {
  const base = await dav.read(NOTE)
  return { path: NOTE, content, baseEtag: base.etag, baseContent: base.content }
}

describe('saving with ETags', () => {
  it('sends If-Match and returns an ETag usable for the next save', async () => {
    const input = await edit(BASE + 'six\n')
    const first = await saveNote(dav, input)
    expect(first.status).toBe('saved')
    expect(mock.log.at(-1)).toMatchObject({ method: 'PUT', ifMatch: input.baseEtag, status: 204 })
    const second = await saveNote(dav, { path: NOTE, content: 'new\n', baseEtag: first.etag, baseContent: first.content })
    expect(second.status).toBe('saved')
    expect(mock.text(NOTE)).toBe('new\n')
  })

  it('never writes without a precondition', async () => {
    const input = await edit(BASE.replace('one', 'ONE'))
    mock.put(NOTE, BASE.replace('one', 'uno'))
    await saveNote(dav, input)
    mock.files.delete(NOTE)
    await saveNote(dav, input)
    const puts = mock.log.filter(l => l.method === 'PUT')
    expect(puts.length).toBeGreaterThan(3)
    for (const p of puts) expect(p.ifMatch ?? p.ifNoneMatch).toBeTruthy()
  })

  it('merges edits in different places', async () => {
    const input = await edit(BASE.replace('one', 'ONE'))
    mock.put(NOTE, BASE.replace('five', 'FIVE'))
    const r = await saveNote(dav, input)
    expect(r.status).toBe('merged')
    expect(mock.text(NOTE)).toBe(BASE.replace('one', 'ONE').replace('five', 'FIVE'))
    expect(r.content).toBe(mock.text(NOTE))
    expect(conflictCopies()).toEqual([])
  })

  it('keeps both versions when the same line changed', async () => {
    const mine = BASE.replace('two', 'mine')
    const theirs = BASE.replace('two', 'theirs')
    const input = await edit(mine)
    mock.put(NOTE, theirs)
    const r = await saveNote(dav, input, NOW)
    expect(r).toMatchObject({ status: 'conflict', content: theirs, conflictPath: 'Notes/Ünï #1 100% (conflict 2026-12-25 15.30.12).md' })
    expect(mock.text(NOTE)).toBe(theirs)
    expect(mock.text(conflictCopies()[0]!)).toBe(mine)
  })

  it('does not overwrite an existing conflict copy', async () => {
    const input = await edit(BASE.replace('two', 'mine'))
    mock.put(NOTE, BASE.replace('two', 'theirs'))
    await saveNote(dav, input, NOW)
    await saveNote(dav, { ...input, content: BASE.replace('two', 'mine again') }, NOW)
    expect(conflictCopies().map(p => mock.text(p)).sort()).toEqual([BASE.replace('two', 'mine'), BASE.replace('two', 'mine again')])
  })

  it('merges again when the file changes between the merge and the write', async () => {
    const input = await edit(BASE.replace('one', 'ONE'))
    mock.put(NOTE, BASE.replace('three', 'THREE'))
    let puts = 0
    mock.before = method => {
      if (method === 'PUT' && ++puts === 2) mock.put(NOTE, BASE.replace('three', 'THREE').replace('five', 'FIVE'))
    }
    expect((await saveNote(dav, input)).status).toBe('merged')
    expect(mock.text(NOTE)).toBe(BASE.replace('one', 'ONE').replace('three', 'THREE').replace('five', 'FIVE'))
  })

  it('gives up without writing when the file never stops changing', async () => {
    const input = await edit(BASE.replace('one', 'ONE'))
    let n = 0
    mock.before = method => { if (method === 'PUT') mock.put(NOTE, BASE + `other ${n++}\n`) }
    await expect(saveNote(dav, input)).rejects.toMatchObject({ status: 409 })
    expect(mock.text(NOTE)).toContain('other')
  })

  it('restores a note deleted elsewhere while it was edited', async () => {
    const input = await edit(BASE + 'six\n')
    mock.files.delete(NOTE)
    expect((await saveNote(dav, input)).status).toBe('restored')
    expect(mock.text(NOTE)).toBe(BASE + 'six\n')
  })

  it('treats a retry after a lost response as saved', async () => {
    const input = await edit(BASE + 'six\n')
    await saveNote(dav, input)
    expect((await saveNote(dav, input)).status).toBe('saved')
    expect(conflictCopies()).toEqual([])
  })

  it('works when PUT returns no ETag, even if another write follows at once', async () => {
    mock.omitPutEtag = true
    const input = await edit(BASE + 'six\n')
    const r = await saveNote(dav, input)
    expect(r).toMatchObject({ status: 'saved', etag: mock.files.get(NOTE)!.etag })
    mock.before = method => { if (method === 'GET') mock.put(NOTE, 'other device\n') }
    const r2 = await saveNote(dav, { path: NOTE, content: 'x\n', baseEtag: r.etag, baseContent: r.content })
    expect(r2).toMatchObject({ status: 'merged', content: 'other device\n' })
  })

  it('refuses to create over an existing file or delete a changed one', async () => {
    await expect(dav.write(NOTE, 'x', null)).rejects.toBeInstanceOf(PreconditionFailed)
    const { etag } = await dav.read(NOTE)
    mock.put(NOTE, 'changed')
    await expect(dav.remove(NOTE, etag)).rejects.toBeInstanceOf(PreconditionFailed)
    expect(mock.text(NOTE)).toBe('changed')
  })
})

describe('new notes', () => {
  const create = (path: string, content: string) => saveNote(dav, { path, content, baseEtag: null, baseContent: '' }, NOW)
  it('creates missing folders', async () => {
    expect((await create('a/b/New.md', 'x')).status).toBe('saved')
    expect(mock.text('a/b/New.md')).toBe('x')
  })
  it('keeps both when the name is already taken', async () => {
    const r = await create(NOTE, 'mine')
    expect(r).toMatchObject({ status: 'conflict', content: BASE })
    expect(mock.text(NOTE)).toBe(BASE)
    expect(conflictCopies().map(p => mock.text(p))).toEqual(['mine'])
  })
  it('makes no copy for an empty note or a repeated request', async () => {
    expect((await create(NOTE, '')).content).toBe(BASE)
    expect((await create(NOTE, BASE)).status).toBe('saved')
    expect(conflictCopies()).toEqual([])
  })
  it('moves into a new folder', async () => {
    await dav.move(NOTE, 'x/y/Moved.md')
    expect(mock.text('x/y/Moved.md')).toBe(BASE)
  })
  it('reads many notes, reporting the bad ones', async () => {
    mock.put('bad.md', Buffer.from([0xff]))
    const r = await readMany(dav, [NOTE, 'bad.md', 'gone.md'])
    expect(r).toMatchObject([{ content: BASE }, { status: 415 }, { status: 404 }])
    for (const status of [403, 423]) {
      mock.before = (method, path) => (method === 'GET' && path === 'bad.md' ? status : undefined)
      expect(await readMany(dav, [NOTE, 'bad.md'])).toMatchObject([{ content: BASE }, { status }])
    }
    mock.before = undefined
  })
})

describe('content stays exact', () => {
  it('merges Spaced Repetition comments with note edits', () => {
    const base = 'Q1::A1\n<!--SR:!2026-12-28,3,250-->\n\ntext\n\nmore\n'
    const reviewed = base.replace('2026-12-28,3,250', '2027-01-04,10,270')
    const edited = base.replace('more', 'more words')
    expect(merge(base, edited, reviewed)).toBe('Q1::A1\n<!--SR:!2027-01-04,10,270-->\n\ntext\n\nmore words\n')
  })
  it('keeps list items that two devices added at the same place', () => {
    expect(merge('# Day\n', '# Day\n- 09:00 mine\n\tmore\n', '# Day\n- 09:00 theirs\n')).toBe('# Day\n- 09:00 theirs\n- 09:00 mine\n\tmore\n')
    expect(merge('- a', '- a\n- m', '- a\n- t')).toBe('- a\n- t\n- m')
    expect(merge('- a\r\n', '- a\r\n- m\r\n', '- a\r\n- t\r\n- u\r\n')).toBe('- a\r\n- t\r\n- u\r\n- m\r\n')
    // An item both have is not doubled.
    expect(merge('', '- same\n- m\n', '- same\n- t\n')).toBe('- same\n- t\n- m\n')
  })
  it('knows its own text again after the answer got lost and somebody else has added something', () => {
    expect(merge('# Day\n', '# Day\n- mine\n', '# Day\n- mine\n- theirs\n')).toBe('# Day\n- mine\n- theirs\n')
    expect(merge('# Day\n', '# Day\nsome text\n- more\n', '# Day\nsome text\n')).toBe('# Day\nsome text\n- more\n')
    // The note ended with empty lines, which both have filled.
    expect(merge('a\n\n', 'a\n\npicture\nlast words', 'a\n\npicture')).toBe('a\n\npicture\nlast words')
    expect(merge('a\n\n', 'a\n\npicture', 'a\n\npicture\nlast words')).toBe('a\n\npicture\nlast words')
    expect(merge('a\n\n', 'a\n\nmine', 'a\n\ntheirs')).toBeNull()
  })
  it('leaves everything else at the same place to the user', () => {
    expect(merge('# Day\n', '# Day\n- half ty\n', '# Day\n- half typed\n')).toBeNull()
    expect(merge('# Day\n', '# Day\ntext\n', '# Day\n- item\n')).toBeNull()
    expect(merge('# Day\n', '# Day\n- m\ntext\n', '# Day\n- t\n')).toBeNull()
    expect(merge('- a\n', '- b\n', '- c\n')).toBeNull()
  })
  it('settles flashcards reviewed on two devices without a conflict', () => {
    const c = (s: string) => `Q::A\n${s}\nR::B\n`
    // First review on both: earlier due date wins.
    expect(merge('Q::A\nR::B\n', c('<!--SR:!2027-01-05,4,270-->'), c('<!--SR:!2027-01-02,1,230-->'))).toBe(c('<!--SR:!2027-01-02,1,230-->'))
    // Different cards of one question: both reviews count.
    expect(merge(c('<!--SR:!2026-12-01,3,250!2026-12-01,3,250-->'), c('<!--SR:!2027-01-05,8,250!2026-12-01,3,250-->'), c('<!--SR:!2026-12-01,3,250!2027-01-09,9,250-->')))
      .toBe(c('<!--SR:!2027-01-05,8,250!2027-01-09,9,250-->'))
    expect(merge('Q::A\nR::B\n', c('<!--SR:!2027-01-05,4,270!2000-01-01,1,250-->'), c('<!--SR:!2000-01-01,1,250!2027-01-02,1,230-->')))
      .toBe(c('<!--SR:!2027-01-05,4,270!2027-01-02,1,230-->'))
    // Text next to it was edited, or both edited the same text.
    expect(merge(c('<!--SR:!2026-12-01,3,250-->'), c('<!--SR:!2027-01-05,8,250-->'), c('<!--SR:!2026-12-01,3,250-->').replace('Q::A', 'Q::Answer')))
      .toBe(c('<!--SR:!2027-01-05,8,250-->').replace('Q::A', 'Q::Answer'))
    expect(merge('Q::A\n', 'Q::A1\n', 'Q::A2\n')).toBeNull()
    // Unknown formats are never guessed at.
    // Schedules of FSRS, also next to the older ones.
    const f = (at: string) => `<!--SR:!fsrs,${at}T10:00:00.000Z,3,3.17,5.3,2,2,0,0,2026-12-20T10:00:00.000Z-->`
    expect(merge(c('<!--SR:!2026-12-01,3,250-->'), c(f('2027-01-05')), c(f('2027-01-02')))).toBe(c(f('2027-01-02')))
    expect(merge(c('<!--SR:!2026-12-01,3,250-->'), c(f('2027-01-05')), c('<!--SR:!2027-01-04,3,250-->'))).toBe(c('<!--SR:!2027-01-04,3,250-->'))
    expect(merge(c('<!--SR:!fsrs,x-->'), c('<!--SR:!fsrs,y-->'), c('<!--SR:!fsrs,z-->'))).toBeNull()
  })
  it('keeps CRLF and a byte order mark', async () => {
    const odd = '\uFEFFone\r\ntwo\r\n'
    mock.put(NOTE, odd)
    const base = await dav.read(NOTE)
    expect(base.content).toBe(odd)
    await saveNote(dav, { path: NOTE, content: odd + 'x\r\n', baseEtag: base.etag, baseContent: odd })
    expect(mock.text(NOTE)).toBe(odd + 'x\r\n')
  })
  it('refuses files that are not UTF-8', async () => {
    mock.put(NOTE, Buffer.from([0x66, 0xfc, 0x72]))
    await expect(dav.read(NOTE)).rejects.toMatchObject({ status: 415 })
  })
  it('removes the suffix mod_deflate adds to ETags', () => {
    expect(cleanEtag('"abc-gzip"')).toBe('"abc"')
  })
})

describe('tree', () => {
  it('lists nested files with ETags and skips hidden folders', async () => {
    mock.put('.obsidian/app.json', '{}')
    mock.put('Notes/deep/x.md', 'x')
    const tree = await dav.tree()
    expect(tree.map(e => e.path).sort()).toEqual(['Notes', 'Notes/deep', 'Notes/deep/x.md', NOTE].sort())
    expect(tree.find(e => e.path === NOTE)!.etag).toBe((await dav.read(NOTE)).etag)
  })
})
