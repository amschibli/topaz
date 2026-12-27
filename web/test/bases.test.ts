// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { findRich } from '../src/blocks.ts'
import { formOf, idOf, knownProperties, readBase, tableOf, writeBase, EMPTY_FORM, type BaseFile, type Sort } from '../src/bases/base.ts'
import { evaluate, parseExpression, type BaseValue, type Scope } from '../src/bases/expression.ts'
import { showBase } from '../src/bases/showBase.ts'
import { createState } from '../src/editor.ts'
import { onQueries } from '../src/queries.ts'

const NOW = new Date(2026, 11, 25, 12)
const note = (path: string, text: string, modified = NOW.getTime()): BaseFile => ({ path, note: { path, text }, modified, size: text.length })
const files = [
  note('Servers/web10.md', '---\nip: 10.0.0.10\nsystem: Debian 13\nupdated: 2026-12-01\ncores: 4\ntags: [server/web]\n---\n'),
  note('Servers/web9.md', '---\nip: 10.0.0.9\nSystem: Alpine\nupdated: 2026-08-01\ncores: 16\nowner: "[[Ana]]"\n---\n#server'),
  note('Servers/Old/db.md', '---\nip: 10.0.1.1\nsystem: Debian 12\nroles: [db, backup]\nbackup: true\ntags: server\n---\n', NOW.getTime() - 9e8),
  note('Notes/plain.md', 'No properties'),
  { path: 'Servers/plan.pdf', note: null, modified: null, size: 1500 },
]
const show = (yaml: string, own: Sort | null = null) => tableOf(readBase(yaml), files, own, NOW).groups.flatMap(g => g.rows.map(r => r.file.path.split('/').at(-1)!.replace('.md', '')))
const where = (rule: string) => show(`filters:\n  and:\n    - ${JSON.stringify(rule)}\n`)

describe('expressions', () => {
  const scope: Scope = { note: n => ({ a: 2, name: 'Web', list: ['x', 'y'], day: '2026-12-20' } as Record<string, BaseValue>)[n] ?? null, file: () => null, fileCall: () => undefined, formula: () => null, now: NOW }
  const value = (s: string) => evaluate(parseExpression(s), scope)
  it('calculates in the usual order', () => {
    expect(value('1 + 2 * 3 - 4 / 2')).toBe(5)
    expect(value('(1 + 2) * -3')).toBe(-9)
    expect(value('10 - 3 - 2')).toBe(5)
    expect(value('a > 1 && !(a == 3) || false')).toBe(true)
    expect(value('name + " " + a')).toBe('Web 2')
    expect(value("name.lower().contains('we')")).toBe(true)
    expect(value('list.contains("y") && !list.containsAll("x", "z") && list.length == 2')).toBe(true)
    expect(value('if(a > 5, "many", "few")')).toBe('few')
  })
  it('knows days and lengths of time', () => {
    expect(value('today() - "7d" < day')).toBe(true)
    expect(value('today() - "4 days" < day')).toBe(false)
    expect(value('today() - day')).toBe(5)
    expect(value('(date("2026-01-31") + "1M").month')).toBe(3)
    expect(value('day.year')).toBe(2026)
    expect(value('missing < today()')).toBe(false)
  })
  it('says what it does not know instead of guessing', () => {
    for (const [s, part] of [['foo(1)', 'foo()'], ['name.explode()', 'explode()'], ['file.hasFoo("x")', 'file.hasFoo()'], ['this.file', 'this'], ['a ? b', '? b']] as const) expect(() => value(s), s).toThrow(`“${part}”`)
    for (const s of ['(1 + 2', 'a &&', 'a.']) expect(() => value(s), s).toThrow(/not complete/)
  })
})

describe('tables', () => {
  it('finds notes by tag, folder and properties', () => {
    expect(where('file.hasTag("server")')).toEqual(['db', 'web9', 'web10'])
    expect(where('file.inFolder("servers/old")')).toEqual(['db'])
    expect(where('file.ext == "pdf"')).toEqual(['plan.pdf'])
    expect(where('SYSTEM.startsWith("Debian")')).toEqual(['db', 'web10'])
    expect(where('updated < today() - "90 days"')).toEqual(['web9'])
    expect(where('file.mtime < now() - "1w"')).toEqual(['db'])
    expect(where('roles.contains("backup") && backup')).toEqual(['db'])
    expect(where('owner.contains(link("Ana"))')).toEqual(['web9'])
    expect(show('filters:\n  or:\n    - cores == 4\n    - and: [cores > 10, ip != ""]\n  not:\n    - file.hasTag("server/web")\n')).toEqual(['web9'])
  })
  it('sorts addresses, numbers and days as people do, with empty ones last', () => {
    const base = (s: string) => `filters: file.hasTag("server")\nviews:\n  - type: table\n    order: [file.name, ip]\n    sort: [${s}]\n`
    expect(show(base('{property: ip, direction: ASC}'))).toEqual(['web9', 'web10', 'db'])
    expect(show(base('{property: note.cores, direction: DESC}'))).toEqual(['web9', 'web10', 'db'])
    expect(show(base('{property: updated, direction: ASC}'))).toEqual(['web9', 'web10', 'db'])
    expect(show(base('{property: ip, direction: ASC}'), { property: 'ip', direction: 'DESC' })).toEqual(['db', 'web10', 'web9'])
  })
  it('shows formulas, own names, groups and a limit', () => {
    const t = tableOf(readBase(`
filters: file.hasTag("server")
formulas:
  age: (today() - updated).round() + " days"
properties:
  note.ip: { displayName: Address }
views:
  - type: cards
    order: [file.name, note.ip, formula.age]
    groupBy: { property: 'note["system"]', direction: DESC }
    limit: 2
`), files, null, NOW)
    expect(t.columns.map(c => c.name)).toEqual(['Name', 'Address', 'age'])
    expect(t.total).toBe(3)
    expect(t.groups.map(g => [g.name, g.rows.map(r => r.cells[1])])).toEqual([['Debian 12', ['10.0.1.1']], ['Alpine', ['10.0.0.9']]])
  })
  it('refuses endless formulas and broken YAML', () => {
    expect(() => tableOf(readBase('formulas: { a: formula.b, b: formula.a }\nviews: [{ type: table, order: [formula.a] }]'), files)).toThrow(/uses itself/)
    expect(() => readBase('filters: [')).toThrow(/not valid YAML/)
  })
  it('names a property in one way', () => { expect(['note.ip', 'note["ip"]', "note['ip']", 'ip', 'file.name'].map(idOf)).toEqual(['ip', 'ip', 'ip', 'ip', 'file.name']) })
})

describe('the dialog', () => {
  it('writes a table that Obsidian reads too, and reads it back', () => {
    const form = { ...EMPTY_FORM, folder: 'My "Servers"', tag: 'server', columns: ['file.name', 'last update', 'file.mtime'], sort: { property: 'last update', direction: 'DESC' as const } }
    const text = writeBase({ ...form, folder: 'Servers' })
    expect(text).toBe('filters:\n  and:\n    - file.inFolder("Servers")\n    - file.hasTag("server")\nviews:\n  - type: table\n    name: Table\n    order:\n      - file.name\n      - last update\n      - file.mtime\n    sort:\n      - property: last update\n        direction: DESC')
    expect(formOf(text)).toEqual({ ...form, folder: 'Servers' })
    expect(show(writeBase({ ...EMPTY_FORM, folder: 'Servers' }))).toEqual(['db', 'web9', 'web10'])
  })
  it('keeps what it does not show', () => {
    const old = '# my table\nfilters:\n  or:\n    - cores > 3\nformulas:\n  x: cores * 2\nviews:\n  - type: table\n    name: Big\n    order: [file.name]\n    limit: 5\n  - type: cards\n'
    const form = formOf(old)
    expect(form.rule).not.toBe('')
    const text = writeBase({ ...form, columns: ['file.name', 'formula.x'] }, old)
    for (const part of ['# my table', '- cores > 3', 'x: cores * 2', 'name: Big', 'limit: 5', 'type: cards']) expect(text).toContain(part)
    expect(readBase(text).order).toEqual(['file.name', 'formula.x'])
  })
  it('offers the properties of these notes, the most used first', () => {
    expect(knownProperties({ folder: '', tag: 'server', rule: '' }, files).map(p => [p.key, p.count])).toEqual([['ip', 3], ['system', 3], ['cores', 2], ['updated', 2], ['backup', 1], ['owner', 1], ['roles', 1]])
  })
})

describe('on the screen', () => {
  let changed = () => {}
  let stop = () => {}
  const edit = vi.fn()
  const list = [...files]
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW })
    stop = onQueries({ base: { files: () => list, href: t => (t === 'Ana' ? '#/Ana.md' : null), edit }, find: () => ({ hits: [], total: 0 }) as never, watch: fn => { changed = fn; return () => {} }, show: () => {} })
  })
  afterEach(() => { stop(); vi.useRealTimers(); document.body.replaceChildren() })
  const code = 'filters: file.hasTag("server")\nviews: [{ type: table, order: [file.name, ip, owner, backup, updated], sort: [{ property: ip, direction: ASC }] }]'
  const draw = (c = code) => { const el = document.createElement('div'); document.body.append(el); showBase(el, c, 'list.md'); return el }
  const rows = (el: HTMLElement) => [...el.querySelectorAll('tbody tr')].map(r => [...r.children].map(c => c.textContent))
  it('draws cells with links, and sorts by a click on the head', () => {
    const el = draw()
    expect(rows(el)[0]!.slice(0, 4)).toEqual(['web9', '10.0.0.9', 'Ana', ''])
    expect([...el.querySelectorAll('tbody a')].map(a => a.getAttribute('href'))).toContain('#/Ana.md')
    expect(rows(el)[2]!.slice(0, 4)).toEqual(['db', '10.0.1.1', '', '✓'])
    expect(el.querySelector('[aria-sort]')!.getAttribute('aria-sort')).toBe('ascending')
    el.querySelectorAll<HTMLElement>('thead button')[1]!.click()
    expect(rows(el).map(r => r[0])).toEqual(['db', 'web10', 'web9'])
  })
  it('follows changes in the notes', () => {
    const el = draw()
    list.push(note('new.md', '---\nip: 10.0.0.1\n---\n#server <img src=x>'))
    changed(); vi.advanceTimersByTime(1100)
    expect(rows(el)[0]![0]).toBe('new')
    list.pop()
  })
  it('shows a problem as text, and nothing from notes as HTML', () => {
    expect(draw('filters: foo()').querySelector('.error')!.textContent).toContain('foo()')
    list.push(note('x.md', '---\nip: "<img src=x onerror=alert(1)>"\n---\n#server'))
    expect(draw().querySelector('img')).toBeNull()
    list.pop()
  })
  it('switches between the views, each with its own filter, columns and order', () => {
    const views = 'filters: file.hasTag("server")\nviews:\n  - { type: table, name: All, order: [file.name] }\n  - { type: cards, name: Big, filters: "cores > 5", order: [file.name, cores] }\n  - { type: table, name: All, limit: 1 }'
    const el = draw(views)
    const pick = (n: number) => { const s = el.querySelector('select')!; s.value = String(n); s.dispatchEvent(new Event('change')) }
    expect([...el.querySelectorAll('option')].map(o => o.textContent)).toEqual(['All', 'Big', 'All'])
    expect(rows(el)).toHaveLength(3)
    el.querySelector<HTMLElement>('thead button')!.click()
    pick(1)
    expect(rows(el)).toEqual([['web9', '16']])
    // The dialog would change the first view.
    expect(el.textContent).not.toContain('Change table')
    // The editor draws a table again whenever its note changes.
    expect(rows(draw(views))).toEqual([['web9', '16']])
    pick(2)
    expect(rows(el)).toHaveLength(1)
    pick(0)
    expect(el.textContent).toContain('Change table')
    expect(draw().querySelector('select')).toBeNull()
  })
  it('opens the dialog for the table in its note', () => {
    ;[...draw().querySelectorAll('button')].find(b => b.textContent === 'Change table')!.click()
    expect(edit).toHaveBeenCalledWith('list.md', code)
  })
  it('is found in the editor', () => {
    expect(findRich(createState('a\n\n```base\nviews: []\n```\n', () => {}, () => {})).map(r => [r.kind, r.code])).toEqual([['base', 'views: []']])
  })
})
