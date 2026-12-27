// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readCanvas } from '../src/canvas/read.ts'
import { FilePane } from '../src/FilePane.tsx'
import { LinkIndex, isAttachment, isPage } from '../src/links.ts'
import { render } from '../src/cards/markdown.ts'
import { onQueries } from '../src/queries.ts'
import type { Vault } from '../src/vault.ts'

const node = (id: string, x: number, y: number, more: object) => ({ id, x, y, width: 200, height: 100, ...more })
const CANVAS = JSON.stringify({
  nodes: [
    node('a', -500, -300, { type: 'text', text: '**Bold** and [[Plan]] <img src=x onerror=alert(1)>', color: '4' }), node('b', 0, -300, { type: 'file', file: 'Work/Plan.md', subpath: '#Goals' }),
    node('c', 0, 200, { type: 'file', file: 'pics/a b.png' }), node('d', 400, 200, { type: 'link', url: 'https://example.com/x' }), node('g', -600, -400, { type: 'group', label: 'All', width: 1300, height: 800, color: '#ff0000' }),
    node('e', 400, 400, { type: 'link', url: 'javascript:alert(1)' }), node('f', 0, 600, { type: 'file', file: 'gone.md' }), { id: 'bad', type: 'text', x: 'x' }, null, node('new', 0, 0, { type: 'later' }),
  ],
  edges: [{ id: '1', fromNode: 'a', toNode: 'b', label: 'leads to' }, { id: '2', fromNode: 'b', fromSide: 'bottom', toNode: 'c', toSide: 'top', toEnd: 'none', fromEnd: 'arrow' }, { id: '3', fromNode: 'a', toNode: 'nobody' }],
})

describe('reading a canvas', () => {
  it('moves everything to the start, with groups below', () => {
    const c = readCanvas(CANVAS)
    expect(c.nodes.map(n => [n.id, n.x, n.y])).toEqual([['g', 80, 80], ['a', 180, 180], ['b', 680, 180], ['c', 680, 680], ['d', 1080, 680], ['e', 1080, 880], ['f', 680, 1080]])
    expect([c.width, c.height]).toEqual([1460, 1260])
    expect(c.nodes.slice(0, 3).map(n => n.color)).toEqual(['#ff0000', '#08b94e', ''])
  })
  it('draws lines between the sides that face each other, with arrows where they belong', () => {
    const [one, two, ...more] = readCanvas(CANVAS).edges
    expect(more).toEqual([])
    expect(one).toMatchObject({ line: 'M380,230 C530,230 530,230 680,230', arrows: ['680,230 669,224 669,236'], label: 'leads to', x: 530, y: 230 })
    expect(two!.line).toMatch(/^M780,280 C780,480 780,480 780,680$/)
    expect(two!.arrows).toEqual(['780,280 786,291 774,291'])
  })
  it('refuses what is no canvas, and takes an empty file', () => {
    for (const bad of ['{', 'null', '3']) expect(() => readCanvas(bad)).toThrow(/damaged/)
    expect(() => readCanvas(JSON.stringify({ nodes: Array(4000).fill({}) }))).toThrow(/too large/)
    expect(readCanvas('').nodes).toEqual([])
  })
})

describe('on the screen', () => {
  let root: Root
  let box: HTMLElement
  let served: string | null
  const note = (path: string, text: string) => [path, { path, text, base: null, rev: 1, seen: 0 }] as const
  const vault = {
    notes: new Map([note('Work/Plan.md', '# Plan\nsecret part\n## Goals\nWin\n'), note('list.md', '---\ntags: [x]\n---\n')]), files: new Map([['pics/a b.png', 'e'], ['All.canvas', 'e'], ['T.base', 'e']]), listVersion: 1,
    links: new LinkIndex(['Work/Plan.md', 'list.md']), findFile: (t: string) => (t === 'pics/a b.png' ? t : null), fileUrl: (p: string) => '/f/' + encodeURIComponent(p),
  } as unknown as Vault
  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.stubGlobal('fetch', vi.fn(async () => new Response(served, { status: served === null ? 404 : 200 })))
    root = createRoot(document.body.appendChild(box = document.createElement('div')))
  })
  afterEach(async () => { await act(async () => root.unmount()); box.remove(); vi.unstubAllGlobals() })
  const open = (path: string, text: string | null) => { served = text; return act(async () => { root.render(<FilePane vault={vault} path={path} active half={false} onActivate={() => {}} onClose={() => {}} />) }) }

  it('shows the cards of a canvas, and loads nothing from the internet', async () => {
    await open('All.canvas', CANVAS)
    expect(box.querySelector('.text strong')!.textContent).toBe('Bold')
    expect(box.querySelector<HTMLAnchorElement>('.text a')!.getAttribute('href')).toBe('#/Work/Plan.md')
    const file = box.querySelector('.canvas-node.file')!
    expect(file.querySelector('.canvas-title')!.textContent).toBe('Plan › Goals')
    expect(file.textContent).toContain('Win')
    expect(file.textContent).not.toContain('secret part')
    expect([...box.querySelectorAll('img')].map(i => i.getAttribute('src'))).toEqual(['/f/pics%2Fa%20b.png'])
    expect([...box.querySelectorAll('.canvas-node.link a')].map(a => a.getAttribute('href'))).toEqual(['https://example.com/x'])
    expect(box.textContent).toContain('There is no file “gone.md”')
    expect(box.querySelectorAll('svg path[d^="M"]').length).toBeGreaterThanOrEqual(2)
    expect(box.querySelector('iframe')).toBeNull()
  })
  it('changes the size with the buttons', async () => {
    await open('All.canvas', CANVAS)
    const sheet = () => box.querySelector<HTMLElement>('.canvas-sheet')!.style.transform
    const before = sheet()
    await act(async () => box.querySelector<HTMLElement>('[aria-label=Larger]')!.click())
    expect(sheet()).not.toBe(before)
  })
  it('shows a table from a file, and problems as text', async () => {
    const stop = onQueries({ base: { files: () => [...vault.notes.values()].map(n => ({ path: n.path, note: n, modified: null, size: 1 })), href: () => null, edit: () => {} }, find: () => ({ hits: [], total: 0 }) as never, watch: () => () => {}, show: () => {} })
    await open('T.base', 'filters: file.hasTag("x")\nviews: [{ type: table, name: One, order: [file.name] }, { type: table, name: Two, order: [file.path] }]')
    expect(box.querySelector('tbody')!.textContent).toBe('list')
    expect(box.textContent).not.toContain('Change table')
    expect(box.querySelectorAll('option')).toHaveLength(2)
    await open('All.canvas', '{')
    expect(box.querySelector('[role=alert]')!.textContent).toMatch(/damaged/)
    await open('T.base', null)
    await act(async () => {})
    expect(box.querySelector('[role=alert]')!.textContent).toMatch(/could not be loaded|damaged/)
    stop()
  })
})
it('treats both as pages that links can lead to', () => {
  for (const p of ['a/B.canvas', 'x.BASE', 'x.pdf']) expect([isPage(p), isAttachment(p)]).toEqual([true, true])
  expect(isPage('x.png')).toBe(false)
  expect(render('![[x.canvas]] [[x.base]]', { note: t => '#/' + t })).toMatch(/href="#\/x.canvas".*href="#\/x.base"/)
})
