import { describe, expect, it } from 'vitest'
import { allExpiries, expiriesOf, expiryName, expiryText, planExpiries, renew } from '../src/expiry.ts'

const note = (path: string, yaml: string) => ({ path, text: `---\n${yaml}\n---\ntext\n` })
const quiet = { quietFrom: '22:00', quietTo: '07:00', quietDays: 'none', holidays: [] } as never

describe('expiry dates', () => {
  it('reads one date, or a list with names', () => {
    expect(expiriesOf(note('Cert.md', 'expires: 2027-03-01'), 30)).toEqual([{ path: 'Cert.md', day: '2027-03-01', label: '', warn: '2027-01-30', alone: true }])
    const list = expiriesOf(note('Domains.md', 'expires:\n  - 2027-03-01 example.org\n  - "1.4.2027: example.net"\n  - soon'), 7)
    expect(list.map(e => [e.day, e.label, expiryName(e), e.alone])).toEqual([['2027-03-01', 'example.org', 'Domains: example.org', false], ['2027-04-01', 'example.net', 'Domains: example.net', false]])
  })
  it('warns earlier if the note says so', () => {
    expect(expiriesOf(note('Rent.md', 'expires: 2027-05-31\nnotice: 3 months'), 30)[0]!.warn).toBe('2027-02-28')
    expect(expiriesOf(note('Miete.md', 'läuft-ab: 31.05.2027\nKündigungsfrist: 14 Tage'), 30)[0]!.warn).toBe('2027-05-17')
  })
  it('ignores what is no date, and notes that only talk about it', () => {
    expect(expiriesOf(note('a.md', 'expires: 2027-02-30'), 30)).toEqual([])
    expect(expiriesOf(note('a.md', 'expires: never'), 30)).toEqual([])
    expect(expiriesOf({ path: 'a.md', text: 'text\nexpires: 2027-03-01\n' }, 30)).toEqual([])
    expect(allExpiries([note('Templates/t.md', 'expires: 2027-03-01'), note('b.md', 'expires: 2027-03-02'), note('a.md', 'expires: 2027-01-02')], 30).map(e => e.path)).toEqual(['a.md', 'b.md'])
  })
  it('says how long it takes', () => {
    expect(['2027-01-01', '2027-01-02', '2027-01-11', '2027-06-30', '2026-12-31', '2026-12-22'].map(d => expiryText(d, '2027-01-01'))).toEqual(['today', 'tomorrow', 'in 10 days', 'in 6 months', 'yesterday', '10 days ago'])
  })
  it('writes the new day into the same property', () => {
    expect(renew(note('a.md', 'tags: x\nexpiry: 2027-03-01').text, '2028-03-01')).toBe(note('a.md', 'tags: x\nexpiry: 2028-03-01').text)
    expect(renew('no properties', '2028-03-01')).toBeNull()
  })
  it('reminds in time, a week and a day before, and on the day', () => {
    const list = allExpiries([note('Cert.md', 'expires: 2027-03-01'), note('Server (old).md', 'expires: 2027-03-01')], 30)
    const plan = planExpiries(list.slice(0, 1), new Date(2027, 0, 1), '07:30', quiet)
    expect(plan.map(r => new Date(r.at).toString().slice(4, 21))).toEqual(['Jan 30 2027 07:30', 'Feb 22 2027 07:30', 'Feb 28 2027 07:30', 'Mar 01 2027 07:30'])
    expect(plan[0]).toMatchObject({ tag: 'expiry', url: '#/Cert.md', body: expect.stringMatching(/^Cert runs out in 30 days, on .*2027$/) })
    expect(plan[3]!.body).toBe('Cert runs out today')
    // The server refuses brackets in an address.
    expect(planExpiries(list.slice(1), new Date(2027, 0, 1), 'off', quiet)[0]).toMatchObject({ url: '#cleanup' })
    expect(planExpiries(list, new Date(2027, 1, 28, 12), '07:30', quiet)).toMatchObject([{ title: '2 things run out soon', body: 'Cert runs out today\nServer (old) runs out today' }])
  })
  it('does not remind at night', () => {
    const [first] = planExpiries(expiriesOf(note('a.md', 'expires: 2027-03-01'), 30), new Date(2027, 0, 1), '06:00', quiet)
    expect(new Date(first!.at).getHours()).toBe(7)
  })
})
