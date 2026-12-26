import { describe, expect, it } from 'vitest'
import { byName, insteadOf, sound, Words, wordsIn, wordsOf } from '../src/fuzzy.ts'
import { find } from '../src/search.ts'

const names = (list: string[], query: string) => byName(list, query, x => x).map(f => f.item)
/** The name with [brackets] around what was recognised. */
const shown = (name: string, query: string) => { const f = byName([name], query, x => x)[0]; return f ? f.marks.reduceRight((s, [a, b]) => `${s.slice(0, a)}[${s.slice(a, b)}]${s.slice(b)}`, name) : null }

describe('names', () => {
  it('are found by some of their letters, in the right order', () => {
    expect(shown('Server Backup', 'srvbck')).toBe('[S]e[rv]er [B]a[ck]up')
    expect(shown('Nginx Proxy Manager', 'npm')).toBe('[N]ginx [P]roxy [M]anager')
    expect(shown('nginx.conf', 'ngx')).toBe('[ng]in[x].conf')
    expect(shown('Übungen Mathematik', 'ubg math')).toBe('[Üb]un[g]en [Math]ematik')
    expect(shown('Daily Note', 'dn')).toBe('[D]aily [N]ote')
  })
  it('but not by letters that are there by chance', () => {
    expect(shown('Server Backup', 'erv bck')).toBe('S[erv]er [B]a[ck]up')
    for (const q of ['bcksrv', 'evb', 'sab', 'xyz', 'da', 'rvr']) expect(shown('Server Backup', q), q).toBeNull()
    expect(shown('Dienstplan', 'da')).toBeNull()
    expect(shown('Keine Lernkarten fällig', 'kal')).toBeNull()
    expect(shown('Karte löschen', 'kal')).toBe('[Ka]rte [l]öschen')
  })
  it('are found in spite of typing mistakes and other spellings', () => {
    expect(shown('Netzwerk Schule', 'netzwrek')).toBe('[Netzwerk] Schule')
    expect(shown('Photosynthese', 'fotosintese')).toBe('[Photosynthese]')
    expect(shown('Prüfung Mathe', 'pruefung mahte')).toBe('[Prüfung] [Mathe]')
    expect(shown('Debian12', 'debain12')).toBe('[Debian12]')
    expect(shown('Debian12', 'debain13')).toBeNull()
  })
  it('come first if they are as typed, then by how far off they are', () => {
    expect(names(['Notes on tasks', 'Tasks', 'Print'], 'tas')).toEqual(['Tasks', 'Notes on tasks'])
    expect(names(['Serial backup check', 'Server backup', 'srvbck'], 'srvbck')).toEqual(['srvbck', 'Server backup'])
    expect(names(['b', 'a'], ' ')).toEqual(['b', 'a'])
    expect(byName(['a+b (c)'], '+b (c', x => x)[0]).toMatchObject({ exact: true, marks: [[1, 3], [4, 6]] })
  })
  it('stay fast', () => {
    const many = Array.from({ length: 8000 }, (_, i) => `Note ${i} about the server and its backup in school`)
    const start = performance.now()
    names(many, 'srvbck')
    const mid = performance.now()
    names(many, 'netzwrek shcool')
    console.log(`letters ${Math.round(mid - start)} ms, mistakes ${Math.round(performance.now() - mid)} ms`)
    expect(performance.now() - start).toBeLessThan(2500)
  })
})

describe('words', () => {
  const text = 'the wire guard tunnel, wire-guard keys. docker compose in /etc/nginx/nginx.conf, photosynthese, strasse, netzwerk netzwerkkabel'
  const words = wordsOf([text])
  const instead = (term: string) => insteadOf(term, words, x => text.includes(x))
  it('that sound the same', () => {
    expect(sound('fotosintese')).toBe(sound('photosynthese'))
    expect(sound('strasse')).toBe(sound('straße'))
    expect(sound('rythmus')).toBe(sound('rhythmus'))
    expect(sound('pasword')).toBe(sound('passwort'))
    expect(instead('fotosintese')).toEqual(['photosynthese'])
    expect(instead('straße')).toEqual(['strasse'])
  })
  it('that are written as one, as two or with a hyphen', () => {
    expect(instead('wireguard')).toEqual(['wire guard', 'wire-guard'])
    expect(instead('wire_guard')).toEqual(['wire guard', 'wire-guard'])
    expect(instead('docker-compse')).toEqual(['docker compose'])
    expect(instead('netzwerk-kabel')).toEqual(['netzwerkkabel'])
    expect(instead('/etc/ngnix/nginx.conf')).toEqual(['/etc/nginx/nginx.conf'])
  })
  it('but not short words that are only a little like it', () => {
    const own = wordsOf(['aus maus', 'hase haube'])
    expect(own.like('haus')).toEqual([])
    expect(own.like('ahse')).toEqual(['hase'])
  })
  it('follow the notes when they change', () => {
    const own = new Words()
    own.set('a', wordsIn('netzwerk router'))
    own.set('b', wordsIn('netzwerk'))
    own.set('a', wordsIn('router kabel'))
    expect([own.has('netzwerk'), own.has('kabel')]).toEqual([true, true])
    own.only(new Set(['a']))
    expect([own.like('netzwrk'), own.like('ruoter')]).toEqual([[], ['router']])
    const find1 = (text: string, version: string) => find([{ path: 'x.md', text }], 'netzwrk', { version, kind: 'test' }).instead
    expect([find1('netzwerk', '1'), find1('kabel', '2'), find1('das netzwerk', '3')]).toEqual([[['netzwrk', ['netzwerk']]], [], [['netzwrk', ['netzwerk']]]])
  })
  it('but not numbers, addresses and options', () => {
    for (const q of ['10.4.0.1', '-rf', '--', 'ozi', '2026-12-25', 'zzzzzzzz', '8080']) expect(instead(q), q).toEqual([])
  })
})

describe('search', () => {
  const notes = [
    { path: 'Work/Server Backup.md', text: '# Plan\nborg every night' },
    { path: 'Work/VPN.md', text: '---\naliases: [Private tunnel home]\n---\nThe Wire-Guard keys' },
    { path: 'School/Netzwerk.md', text: 'Das Netzwerk der Schule' },
    { path: 'School/Mistake.md', text: 'Das Netzwrk zu Hause' },
    { path: 'School/Bio.md', text: 'Photosynthese' },
  ]
  const fuzzy = (q: string) => find(notes, q, { fuzzy: true })
  const paths = (hits: { path: string }[] | undefined) => hits?.map(h => h.path.replace(/.*\/|\.md/g, ''))
  it('finds a note by the letters of its name or alias', () => {
    const r = fuzzy('srvbck')
    expect(r).toMatchObject({ loose: true, total: 1, instead: [], hits: [{ path: 'Work/Server Backup.md', name: { text: 'Server Backup' } }] })
    expect(fuzzy('prvtun').hits).toEqual([{ path: 'Work/VPN.md', name: { text: 'Private tunnel home', marks: [[0, 2], [3, 4], [8, 11]] } }])
    expect(paths(fuzzy('srvbck folder:Work').hits)).toEqual(['Server Backup'])
    expect(paths(fuzzy('srvbck folder:School').hits)).toEqual([])
    expect(fuzzy('"srvbck"')).toMatchObject({ total: 0, hits: [] })
  })
  it('shows similar notes below the exact ones, if those are few', () => {
    const r = fuzzy('netzwrk')
    expect([paths(r.hits), paths(r.similar), r.total, r.loose]).toEqual([['Mistake'], ['Netzwerk'], 1, undefined])
    expect(paths(fuzzy('netzwrk schule').hits)).toEqual(['Netzwerk'])
    // The word is in a note, so nobody says that it is nowhere.
    expect(fuzzy('netzwrk schule')).toMatchObject({ instead: [], loose: true })
    const many = Array.from({ length: 5 }, (_, i) => ({ path: `${i}.md`, text: 'netzwrk' }))
    expect(find([...notes, ...many], 'netzwrk', { fuzzy: true }).similar).toBeUndefined()
  })
  it('knows other spellings, also in lists within notes', () => {
    for (const o of [{}, { fuzzy: true }]) {
      expect(find(notes, 'wireguard', o)).toMatchObject({ instead: [['wireguard', ['wire-guard']]], total: 1, hits: [{ path: 'Work/VPN.md', snippet: { marks: [[4, 14]] } }] })
      expect(find(notes, 'fotosintese', o)).toMatchObject({ instead: [['fotosintese', ['photosynthese']]], total: 1 })
    }
    // Lists stay exact otherwise.
    expect(find(notes, 'srvbck')).toEqual({ hits: [], total: 0, instead: [] })
    expect(find(notes, 'netzwrk')).toMatchObject({ total: 1, hits: [{ path: 'School/Mistake.md' }] })
  })
})
