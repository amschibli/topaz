import { readFileSync } from 'node:fs'
import { EditorState } from '@codemirror/state'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { appendCapture } from '../src/capture.ts'
import { reviewQueue } from '../src/cards/deck.ts'
import { parseNote } from '../src/cards/parse.ts'
import { DEFAULTS as CARDS } from '../src/cards/settings.ts'
import { countWords, outlineOf } from '../src/outline.ts'
import { paletteHits } from '../src/Palette.tsx'
import { readingHtml } from '../src/Reading.tsx'
import { assign, comboOf, comboProblem, type Command } from '../src/settings/keys.ts'
import { findSettings } from '../src/settings/find.ts'
import { clean, DEFAULTS, ITEMS, SAPPHIRE } from '../src/settings/schema.ts'
import { openTasks, ticked } from '../src/tasks/tasks.ts'
import { weekNumber } from '../src/time.ts'
import { effectiveSettings } from '../src/vaultSettings.ts'

describe('settings', () => {
  it('has a valid default for every item', () => {
    expect(clean(DEFAULTS)).toEqual(DEFAULTS)
    expect(new Set(ITEMS.map(i => i.key)).size).toBe(ITEMS.length)
  })
  it('drops values that are not valid', () => {
    expect(clean({ theme: 'pink', uiSize: 999, textSize: 20, spellcheck: 'yes', unknown: 1, pins: [1], keys: { a: 'Alt+A' }, accent: 'toString' })).toEqual({ textSize: 20, keys: { a: 'Alt+A' } })
    expect(clean('x')).toEqual({})
  })
  it('keeps the theme of a plugin, also if the plugin is not there yet', () => {
    expect(clean({ theme: 'plugin:catppuccin:mocha' })).toEqual({ theme: 'plugin:catppuccin:mocha' })
    for (const theme of ['plugin:', 'plugin:a', 'plugin:a:b:c', 'plugin:a:"]']) expect(clean({ theme })).toEqual({})
  })
  it('uses own folders only when wanted', () => {
    const obsidian = { attachmentFolder: 'A', daily: { folder: 'D', format: 'YYYY', template: '' }, templates: { folder: 'T', dateFormat: 'DD', timeFormat: 'HH' } }
    expect(effectiveSettings(obsidian, DEFAULTS)).toBe(obsidian)
    expect(effectiveSettings(obsidian, { ...DEFAULTS, ownFolders: true, dailyFolder: '/Journal/', dailyFormat: '' })).toMatchObject({ daily: { folder: 'Journal', format: 'YYYY-MM-DD' }, templates: { dateFormat: 'DD' } })
  })
})

describe('settings store', () => {
  let server: Record<string, unknown>
  let online: boolean
  let stored: Record<string, string>
  beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers()
    server = {}
    online = true
    stored = {}
    vi.stubGlobal('navigator', { onLine: false })
    vi.stubGlobal('localStorage', { getItem: (k: string) => stored[k] ?? null, setItem: (k: string, v: string) => { stored[k] = v } })
    vi.doMock('../src/api.ts', () => ({ api: {
      preferences: async () => { if (!online) throw new Error('offline'); return { ...server } },
      savePreferences: async (c: Record<string, unknown>) => {
        if (!online) throw new Error('offline')
        for (const [k, v] of Object.entries(c)) if (v === null) delete server[k]; else server[k] = v
      },
    } }))
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.doUnmock('../src/api.ts') })
  const load = async () => (await import('../src/settings/store.ts')).settings

  it('keeps offline changes, and sends only those later', async () => {
    const s = await load()
    online = false
    s.set('accent', 'lapis')
    s.set('textSize', 22)
    await s.sync()
    vi.resetModules()
    const again = await load()
    expect(again.get()).toMatchObject({ accent: 'lapis', textSize: 22 })
    online = true
    server = { theme: 'dark', accent: 'amber' }
    await again.sync()
    expect(server).toEqual({ theme: 'dark', accent: 'lapis' })
    expect(again.get()).toMatchObject({ accent: 'lapis', theme: 'dark', textSize: 22 })
  })
  it('goes back to the default when another device did', async () => {
    const s = await load()
    s.set('wordCount', false)
    await s.sync()
    server = {}
    await s.sync()
    expect(s.get().wordCount).toBe(true)
  })
  it('does not lose a change made while sending', async () => {
    const s = await load()
    s.set('accent', 'lapis')
    const running = s.sync()
    s.set('accent', 'garnet')
    await running
    expect(s.get().accent).toBe('garnet')
    await s.sync()
    expect(server.accent).toBe('garnet')
  })
  it('resets everything but pinned notes and exams', async () => {
    const s = await load()
    const plans = [{ name: 'Networks', date: '2027-01-05', deck: '' }]
    s.set('pins', ['A.md'])
    s.set('plans', plans)
    s.set('theme', 'dark')
    await s.sync()
    s.reset()
    await vi.runAllTimersAsync()
    expect(server).toEqual({ pins: ['A.md'], plans })
    expect(s.get()).toEqual({ ...DEFAULTS, pins: ['A.md'], plans })
  })
})

describe('shortcuts', () => {
  const press = (key: string, code: string, mods = '') => comboOf({ key, code, ctrlKey: mods.includes('c'), metaKey: mods.includes('m'), altKey: mods.includes('a'), shiftKey: mods.includes('s') })
  it('names key presses, whatever the keyboard', () => {
    expect(press('k', 'KeyK', 'c')).toBe('Ctrl+K')
    expect(press('k', 'KeyK', 'm')).toBe('Ctrl+K')
    expect(press('z', 'KeyY', 'a')).toBe('Alt+Z')
    expect(press('˜', 'KeyN', 'a')).toBe('Alt+N')
    expect(press('F', 'KeyF', 'as')).toBe('Alt+Shift+F')
    expect(press('Shift', 'ShiftLeft', 's')).toBeNull()
  })
  it('refuses keys that are needed for writing', () => {
    expect(comboProblem('G')).toBeTruthy()
    expect(comboProblem('Ctrl+C')).toBeTruthy()
    expect(comboProblem('F2')).toBeNull()
    expect(comboProblem('Alt+J')).toBeNull()
  })
  it('gives a key to one command only', () => {
    const c = [{ id: 'a', key: 'Alt+A' }, { id: 'b', key: 'Alt+B' }] as Command[]
    const keys = assign(c, {}, 'a', 'Alt+B')
    expect(keys).toEqual({ a: 'Alt+B', b: '' })
    expect(assign(c, keys, 'a', 'Alt+A')).toEqual({ b: '' })
  })
})

describe('new functions', () => {
  it('finds commands by the start of words first', () => {
    const list = ['Insert template', 'Tasks', 'Print'].map(name => ({ name })) as Command[]
    const names = (query: string, notes: [name: string, path: string][] = []) => paletteHits(notes.map(([name, path]) => ({ name, path })), list, query).map(x => x.name)
    expect(names('t')[0]).toBe('Tasks')
    expect(names('temp ins')).toEqual(['Insert template'])
    expect(names('instmp')).toEqual(['Insert template'])
    expect(names('tempalte')).toEqual(['Insert template'])
    // A note that is only like it does not come before a command that is exactly it.
    expect(names('print', [['Paris in the rain, notes and tickets', 'a.md'], ['Print shop', 'b.md'], ['The print shop', 'b.md'], ['Pirnt', 'c.md']])).toEqual(['Print shop', 'Print', 'Pirnt', 'Paris in the rain, notes and tickets'])
  })
  it('finds settings by words in any order, and with typing mistakes', () => {
    const labels = (q: string) => findSettings(q).flatMap(x => x.groups.flatMap(g => g.items.map(i => i.key)))
    expect(labels('language of')).toContain('language')
    expect(labels('topaz language')).toContain('language')
    expect(labels('langauge')).toContain('language')
    expect(labels('qwrtzx')).toEqual([])
  })
  it('appends quick notes and keeps line ends', () => {
    const t = new Date(2026, 11, 25, 9, 5)
    expect(appendCapture('', 'x', null)).toBe('- x\n')
    expect(appendCapture('a', 'x\ny', t)).toBe('a\n- 09:05 x\n\ty\n')
    expect(appendCapture('a\r\n', 'x', null)).toBe('a\r\n- x\r\n')
  })
  it('reads the outline without code and properties', () => {
    const text = '---\n# no: 1\n---\n# One\n```\n# code\n```\n## **Two** [[A|b]]\r\nx'
    const o = outlineOf(text)
    expect(o.map(h => [h.level, h.title])).toEqual([[1, 'One'], [2, 'Two b']])
    expect(text.slice(o[1]!.at)).toMatch(/^## \*\*Two/)
  })
  it('counts words', () => {
    expect(countWords('---\na: b\n---\nIt’s two <!-- not this -->\n')).toBe(2)
  })
  it('renders a note for reading', () => {
    const html = readingHtml('---\na: 1\n---\n- [ ] open\n- [x] done\n\nQ::A\n<!--SR:!2026-01-01,4,250-->\n%%hidden%%', { note: () => null })
    expect(html).not.toMatch(/SR:|hidden|a: 1/)
    expect(html.match(/type="checkbox"/g)).toHaveLength(2)
    expect(html.match(/ checked/g)).toHaveLength(1)
  })
  it('keeps comments in code when reading', () => {
    expect(readingHtml('```html\n<!-- keep -->\n```', { note: () => null })).toMatch(/keep/)
  })
  it('numbers weeks by ISO 8601', () => {
    expect(weekNumber(new Date(2026, 0, 1))).toBe(1)
    expect(weekNumber(new Date(2027, 0, 1))).toBe(53)
    expect(weekNumber(new Date(2026, 11, 25))).toBe(52)
  })
  it('limits and orders cards', () => {
    const text = '#flashcards\n\na::1\n<!--SR:!2026-01-05,4,250-->\n\nb::1\n<!--SR:!2026-01-01,4,250-->\n\nc::1\n\nd::1\n\ne::1\n'
    const q = reviewQueue(parseNote('N.md', text, CARDS), '', '2026-02-01', CARDS, Math.random, { newLimit: 2, oldestFirst: true })
    expect(q.map(x => x.q.cards[x.index]!.front)).toEqual(['b', 'a', 'c', 'd'])
  })
  it('filters tasks and adds the day as set', () => {
    const notes = [{ path: 'Old/A.md', text: '- [ ] x' }, { path: 'B.md', text: '---\nkanban-plugin: board\n---\n- [ ] y' }, { path: 'C.md', text: '- [ ] z' }]
    const names = (o: object) => openTasks(notes, '2026-01-01', '', o).none.map(t => t.text)
    expect(names({})).toEqual(['y', 'x', 'z'].sort((a, b) => 'yzx'.indexOf(a) - 'yzx'.indexOf(b)))
    expect(names({ ignore: ' old/, Other', boards: false })).toEqual(['z'])
    expect(names({ undated: false })).toEqual([])
    expect(ticked('- [ ] x', '2026-01-01', 'always')).toBe('- [x] x ✅ 2026-01-01')
    expect(ticked('- [ ] x 📅 2026-01-01', '2026-01-01', 'never')).toBe('- [x] x 📅 2026-01-01')
  })
  it('makes editor states with every option', async () => {
    const { createState, getText } = await import('../src/editor.ts')
    for (const markup of ['live', 'source'] as const) {
      const s: EditorState = createState('---\na: 1\n---\r\nx', () => {}, () => {}, undefined, { ...DEFAULTS, markup, lineNumbers: true, activeLine: true, closeBrackets: true })
      expect(getText(s)).toBe('---\na: 1\n---\r\nx')
    }
  })
})

it('has the colors of the website as Sapphire, and all of them are easy to read', () => {
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
  const website = readFileSync(new URL('../../website/index.html', import.meta.url), 'utf8')
  const pair = (text: string, name: string) => new RegExp(`--${name}: light-dark\\((#\\w+), (#\\w+)\\)`).exec(text)!.slice(1)
  const sapphire = /:root\[data-theme=sapphire\] \{[^}]+\}/.exec(css)![0]
  for (const [here, there] of [['bg', 'bg'], ['side', 'pale'], ['raised', 'card'], ['line', 'line'], ['text', 'ink'], ['muted', 'dim'], ['on-accent', 'on'], ['tint', 'tint'], ['field', 'field']]) expect(pair(sapphire, here!), here).toEqual(pair(website, there!))
  expect(SAPPHIRE).toEqual(pair(website, 'accent'))

  const light = (hex: string) => {
    const full = hex.length === 4 ? hex.replace(/\w/g, '$&$&') : hex
    const [r, g, b] = [1, 3, 5].map(i => parseInt(full.slice(i, i + 2), 16) / 255).map(c => (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4))
    return .2126 * r! + .7152 * g! + .0722 * b!
  }
  const contrast = (a: string, b: string) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x! + .05) / (y! + .05) }
  for (const mode of [0, 1]) {
    const c = (name: string) => pair(sapphire, name)[mode]!
    const accent = SAPPHIRE[mode]!
    for (const back of ['bg', 'side', 'raised', 'tint']) for (const front of [c('text'), c('muted'), accent]) expect(contrast(front, c(back)), `${front} on ${back}`).toBeGreaterThan(4.5)
    expect(contrast(c('on-accent'), accent)).toBeGreaterThan(4.5)
    // The open item has a trace of white behind it.
    const lighter = '#' + [1, 3, 5].map(i => Math.round(parseInt(c('field').slice(i, i + 2), 16) * (1 - 0x2e / 255) + 0x2e).toString(16).padStart(2, '0')).join('')
    for (const back of [c('field'), lighter]) expect(contrast('#ffffff', back), `white on ${back}`).toBeGreaterThan(4.5)
    for (const back of ['bg', 'side', 'raised']) expect(contrast(c('edge'), c(back)), `edge on ${back}`).toBeGreaterThan(3)
  }
})
