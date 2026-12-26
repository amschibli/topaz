import { describe, expect, it } from 'vitest'
import { checkOf, dueChecks, markChecked, readTime, tagList } from '../src/checks.ts'
import { codeBlocks, rows, type Row } from '../src/compare.ts'

describe('notes that get old', () => {
  const s = { checkTags: 'runbook, #server', checkMonths: '6' as const }
  const on = (day: string) => new Date(day + 'T12:00').getTime()
  const note = (path: string, text: string) => ({ path, text })
  it('reads times in both languages', () => {
    expect([readTime('30 days'), readTime('2 Wochen'), readTime('3 months'), readTime('1 Jahr'), readTime(4)]).toEqual([{ days: 30 }, { days: 14 }, { months: 3 }, { months: 12 }, { months: 4 }])
    expect([readTime('soon'), readTime(''), readTime('0 days'), readTime(null)]).toEqual([null, null, null, null])
    expect(tagList('runbook, #server  net/dns')).toEqual(['#runbook', '#server', '#net/dns'])
  })
  it('counts from the last check, or else from the last change', () => {
    expect(checkOf(note('a.md', '#server web01'), s, on('2026-05-31'))).toEqual({ path: 'a.md', checked: null, changed: '2026-05-31', due: '2026-11-30' })
    expect(checkOf(note('a.md', '---\ntags: [server/web]\nchecked: 2026-08-31\n---\n'), s, on('2026-12-01'))).toMatchObject({ checked: '2026-08-31', due: '2027-02-28' })
    expect(checkOf(note('a.md', '---\ntags: server\nchecked: 2026-12-01\ncheck-every: 30 days\n---\n'), s, null)).toMatchObject({ due: '2026-12-31' })
    // One note can be checked without the tag, also if the rest is turned off.
    expect(checkOf(note('a.md', '---\ncheck-every: 1 year\n---\n'), { ...s, checkMonths: '0' }, on('2026-01-15'))).toMatchObject({ due: '2027-01-15' })
    expect(checkOf(note('a.md', 'Shopping'), s, 0)).toBeNull()
    expect(checkOf(note('a.md', '#server'), { ...s, checkMonths: '0' }, 0)).toBeNull()
  })
  it('lists what is due, the oldest first, without templates', () => {
    const times = new Map([['new.md', on('2026-12-01')], ['old.md', on('2026-01-01')], ['older.md', on('2025-01-01')], ['Templates/x.md', 0]])
    const notes = [...times.keys()].map(p => note(p, '#runbook'))
    expect(dueChecks(notes, s, times, '2026-12-26').map(c => c.path)).toEqual(['older.md', 'old.md'])
  })
  it('writes the day into the properties and nothing else', () => {
    expect(markChecked('# Web\n\ntext\n', '2026-12-26')).toBe('---\nchecked: 2026-12-26\n---\n# Web\n\ntext\n')
    const once = markChecked('---\ntags: [server]\nchecked: 2026-01-01\n---\ntext', '2026-12-26')!
    expect(once).toBe('---\ntags: [server]\nchecked: 2026-12-26\n---\ntext')
    expect(dueChecks([note('a.md', once)], s, new Map(), '2026-12-27')).toEqual([])
  })
})

describe('comparing', () => {
  const show = (list: Row[]) => list.map(r => (r.kind === 'gap' ? `… ${r.hidden}` : `${r.kind === 'same' ? '=' : '!'} ${r.left ? `${r.left.line} ${r.left.text}` : '-'} | ${r.right ? `${r.right.line} ${r.right.text}` : '-'}`))
  const all = { spaces: false, all: true }
  it('finds the blocks of code', () => {
    expect(codeBlocks('a\n```yaml\nport: 1\n```\n> ~~~\n> ls\n> ```\n> ~~~\n- x\n  ```sh title="x"\n  pwd\n    ls\n  ```\n```\nopen')).toEqual([
      { language: 'yaml', text: 'port: 1' }, { language: '', text: 'ls\n```' }, { language: 'sh', text: 'pwd\n  ls' }, { language: '', text: 'open' }])
    expect(codeBlocks('no code')).toEqual([])
  })
  it('puts changed lines next to each other and marks the part that differs', () => {
    const r = rows('listen 80;\nroot /var;\nindex a;\n', 'listen 443;\nroot /var;\nindex a;\ngzip on;', all)
    expect(show(r.rows)).toEqual(['! 1 listen 80; | 1 listen 443;', '= 2 root /var; | 2 root /var;', '= 3 index a; | 3 index a;', '! - | 4 gzip on;'])
    expect(r.changes).toBe(2)
    const [first] = r.rows
    expect(first!.kind === 'changed' && [first!.left, first!.right]).toEqual([{ line: 1, text: 'listen 80;', from: 7, to: 9 }, { line: 1, text: 'listen 443;', from: 7, to: 10 }])
  })
  it('can ignore spaces, and hides what is the same', () => {
    expect(rows('a:  1\n\tb', 'a: 1\n  b', { spaces: true, all: true }).changes).toBe(0)
    expect(rows('a:  1', 'a: 1', all).changes).toBe(1)
    const long = Array.from({ length: 20 }, (_, i) => `line ${i}`)
    const r = rows(long.join('\n'), long.with(10, 'other').join('\n'), { spaces: false, all: false })
    expect(show(r.rows)).toEqual(['… 7', '= 8 line 7 | 8 line 7', '= 9 line 8 | 9 line 8', '= 10 line 9 | 10 line 9', '! 11 line 10 | 11 other', '= 12 line 11 | 12 line 11', '= 13 line 12 | 13 line 12', '= 14 line 13 | 14 line 13', '… 6'])
    expect(rows('', '', all).changes).toBe(0)
    expect(rows('a\r\nb\r\n', 'a\nb', all).changes).toBe(0)
  })
})
