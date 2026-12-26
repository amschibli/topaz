import 'fake-indexeddb/auto'
import { describe, expect, it, vi } from 'vitest'
import { mockVector } from '../../server/src/mock-ai.ts'
import { pack } from '../../server/src/embed.ts'
import { searchNotes } from '../src/ai/tools.ts'
import { passing } from '../src/search.ts'
import { forgetMeaning, keyOf, Meaning, outstanding, piecesOf, pieceText, type Embed } from '../src/meaning.ts'

const O = { ai: 'home', model: 'mock-embed', hideSecrets: true }
const texts = {
  'Linux/GRUB.md': '# GRUB\n\nRepair it from a USB stick: `grub-install /dev/sda`, then update-grub.',
  'Biology/Photosynthesis.md': '# Photosynthesis\n\nLeaves turn sunlight into glucose.',
  'Kitchen/Bread.md': 'A recipe with flour, to bake on Sunday.',
  'Empty.md': '',
}
const notesOf = (o: Record<string, string>) => Object.entries(o).map(([path, text]) => ({ path, text }))
function setup(dbName: string, start: Record<string, string> = texts, o = O) {
  let notes = notesOf(start)
  const embed = vi.fn<Embed>(async (_, list) => { const v = list.map(x => pack(mockVector(x))); const dims = v[0]!.length; const rows = new Int8Array(dims * v.length); v.forEach((r, i) => rows.set(r, i * dims)); return { dims, rows } })
  const m = new Meaning(dbName, () => notes, embed, o)
  return { m, embed, set: (n: Record<string, string>) => { const old = new Map(notes.map(x => [x.path + x.text, x])); notes = notesOf(n).map(x => old.get(x.path + x.text) ?? x) }, find: async (q: string) => (await m.near(q, notes)).map(n => n.path) }
}

describe('pieces of a note', () => {
  it('cuts at headings and keeps all of the text', () => {
    const text = `---\ntags: [a]\n---\n# Server\n\n${'Long text. '.repeat(30)}\n\n## Start\n\n${'More. '.repeat(50)}\n\n\`\`\`bash\n# not a heading\n\`\`\`\n`
    const p = piecesOf(text)
    expect(p.map(x => x.under)).toEqual(['Server', 'Server › Start'])
    expect(p.map(x => text.slice(x.from, x.to)).join('')).toBe(text.slice(text.indexOf('# Server')))
  })
  it('cuts what is too long, also without line ends', () => {
    const p = piecesOf('x'.repeat(2500) + '\n' + 'word '.repeat(300))
    expect(Math.max(...p.map(x => x.to - x.from))).toBeLessThanOrEqual(1000)
    expect(p.reduce((n, x) => n + x.to - x.from, 0)).toBe(4001)
    expect(p.every((x, i) => i === 0 || x.from === p[i - 1]!.to)).toBe(true)
    expect(piecesOf('')).toEqual([])
    expect(piecesOf('a line\n'.repeat(200_000)).length).toBeLessThanOrEqual(401)
  })
  it('sends no secrets and no schedules', () => {
    const n = { path: 'Net/Router.md', text: 'password: hunter2hunter2\nWhat::That <!--SR:!2026-12-30,3,250-->' }
    const text = pieceText(n, piecesOf(n.text)[0]!, true)
    expect(text).toMatch(/^Router\n/)
    expect(text).not.toMatch(/hunter2|SR:/)
    expect(pieceText(n, piecesOf(n.text)[0]!, false)).toContain('hunter2')
  })
})

describe('search by meaning', () => {
  it('finds a note that has none of the words', async () => {
    const { m, find } = setup('v1')
    expect(await find('my server will not boot')).toEqual([])
    await m.update()
    expect(m.state).toEqual({ done: 4, total: 4, problem: null })
    expect((await find('my server will not boot'))[0]).toBe('Linux/GRUB.md')
    expect((await find('what does a plant need'))[0]).toBe('Biology/Photosynthesis.md')
    const [hit] = await m.near('start problem', notesOf(texts))
    expect(hit!.text).toContain('Repair it from a USB stick')
    expect(hit!.from).toBe(0)
    // Its name is above it already.
    expect(hit!.text).toMatch(/^Repair it/)
  })
  it('finds notes about the same, without asking anyone', async () => {
    const more = { ...texts, 'Linux/Boot.md': 'The server does not start after an update of the kernel.', 'Garden/Plant.md': 'A plant needs light for its leaves.', 'Kitchen/Cake.md': 'Flour and sugar, bake for an hour.' }
    const { m, embed } = setup('v5', more)
    const notes = notesOf(more)
    const like = (path: string) => m.like(notes.find(n => n.path === path)!, notes)
    expect(like('Linux/GRUB.md')).toBeNull()
    await m.update()
    const calls = embed.mock.calls.length
    expect(like('Linux/GRUB.md')![0]).toMatchObject({ path: 'Linux/Boot.md', from: 0, text: 'The server does not start after an update of the kernel.' })
    expect(like('Biology/Photosynthesis.md')![0]!.path).toBe('Garden/Plant.md')
    expect(like('Kitchen/Bread.md')!.map(n => n.path)).not.toContain('Kitchen/Bread.md')
    expect(embed).toHaveBeenCalledTimes(calls)
    // Three notes are not enough to know what is unusual.
    expect(m.like(notes[0]!, notes.slice(0, 4))).toEqual([])
  })
  it('only asks about what is new, also after loading the page again', async () => {
    const one = setup('v2')
    await one.m.update()
    expect(one.embed).toHaveBeenCalledTimes(1)
    one.set({ ...texts, 'Kitchen/Bread.md': 'Now about the firewall.' })
    await one.m.update()
    expect(one.embed.mock.calls[1]![1]).toEqual(['Bread\nNow about the firewall.'])
    expect((await one.find('network'))[0]).toBe('Kitchen/Bread.md')

    const two = setup('v2', { ...texts, 'Kitchen/Bread.md': 'Now about the firewall.' })
    await two.m.update()
    expect(two.embed).not.toHaveBeenCalled()
    // Another model has other numbers.
    const three = setup('v2', texts, { ...O, model: 'other' })
    await three.m.update()
    expect(three.embed).toHaveBeenCalled()
    await forgetMeaning('v2')
  })
  it('asks once for the same words', async () => {
    const { m, embed, find } = setup('v3')
    await m.update()
    await find('boot'); await find('boot ')
    expect(embed.mock.calls.filter(c => c[0] === 'query')).toHaveLength(1)
    expect(await find('bo')).toEqual([])
  })
  it('tells about a problem and goes on later', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const { m, embed } = setup('v4')
      embed.mockRejectedValueOnce(new Error('Homelab could not be reached'))
      await m.update()
      expect(m.state).toEqual({ done: 0, total: 4, problem: 'Homelab could not be reached' })
      vi.advanceTimersByTime(60_000)
      await m.update()
      expect(m.state).toEqual({ done: 4, total: 4, problem: null })
    } finally { vi.useRealTimers() }
  })
  it('sends a long note in several parts', async () => {
    const { m, embed, find } = setup('v5', { ...texts, 'Long.md': 'Nothing special here.\n'.repeat(1500) + 'The vlan of the router.\n' })
    await m.update()
    expect(Math.max(...embed.mock.calls.map(c => c[1].length))).toBe(16)
    expect((await find('network'))[0]).toBe('Long.md')
  })
  it('stops when it is closed', async () => {
    const { m, embed } = setup('v6')
    m.close()
    await m.update()
    m.touch(0)
    expect(embed).not.toHaveBeenCalled()
  })
})
it('takes what stands out', () => {
  const of = (...scores: number[]) => outstanding(scores.map(score => ({ score })), 3).map(x => x.score)
  expect(of(0.3, 0.8, 0.31, 0.29, 0.75, 0.3)).toEqual([0.8, 0.75])
  expect(of(0.5)).toEqual([0.5])
  expect(of()).toEqual([])
  expect(of(0.9, 0.9, 0.9, 0.9)).toHaveLength(3)
})
it('gives different texts different keys', () => {
  expect(new Set(Array.from({ length: 5000 }, (_, i) => keyOf('Note ' + i))).size).toBe(5000)
})

describe('where it is used', () => {
  const vault = { notes: new Map(notesOf({ ...texts, 'Net/Key.md': 'The router.\n\npassword: hunter2hunter2' }).map(n => [n.path, n])) } as unknown as Parameters<typeof searchNotes>[0]
  it('leaves out what the filters of the search leave out', () => {
    expect(passing(notesOf(texts), 'server folder:Linux').map(n => n.path)).toEqual(['Linux/GRUB.md'])
    expect(passing(notesOf(texts), 'server -"grub"').map(n => n.path)).not.toContain('Linux/GRUB.md')
    expect(passing(notesOf(texts), 'server')).toHaveLength(4)
  })
  it('helps the AI to find notes, without showing it secrets', () => {
    const near = (path: string) => [{ path, score: 1, from: 0, text: '' }]
    const r = searchNotes(vault, { query: 'boot' }, near('Linux/GRUB.md'))
    expect(r.found).toBe(1)
    expect(r.text).toMatch(/^Similar in meaning.*\n\nLinux\/GRUB\.md\n {2}# GRUB Repair it/)
    // Found by its words already.
    expect(searchNotes(vault, { query: 'grub' }, near('Linux/GRUB.md')).text).not.toContain('Similar')
    expect(searchNotes(vault, { query: 'network' }, near('Net/Key.md')).text).not.toContain('hunter2')
    expect(searchNotes(vault, { query: 'network' }, near('Gone.md')).found).toBe(0)
  })
})
