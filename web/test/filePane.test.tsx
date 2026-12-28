// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FilePane } from '../src/FilePane.tsx'
import { LinkIndex, isAttachment, isPage } from '../src/links.ts'
import { render } from '../src/cards/markdown.ts'
import { onQueries } from '../src/queries.ts'
import type { Vault } from '../src/vault.ts'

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

  it('offers a canvas to download, without loading it', async () => {
    await open('Work/All.canvas', '{}')
    expect(box.textContent).toContain('does not show canvas files')
    const link = box.querySelector('a')!
    expect([link.getAttribute('href'), link.download]).toEqual(['/f/Work%2FAll.canvas', 'All.canvas'])
    expect(fetch).not.toHaveBeenCalled()
  })
  it('shows a table from a file, and problems as text', async () => {
    const stop = onQueries({ base: { files: () => [...vault.notes.values()].map(n => ({ path: n.path, note: n, modified: null, size: 1 })), href: () => null, edit: () => {} }, find: () => ({ hits: [], total: 0 }) as never, watch: () => () => {}, show: () => {} })
    await open('T.base', 'filters: file.hasTag("x")\nviews: [{ type: table, name: One, order: [file.name] }, { type: table, name: Two, order: [file.path] }]')
    expect(box.querySelector('tbody')!.textContent).toBe('list')
    expect(box.textContent).not.toContain('Change table')
    expect(box.querySelectorAll('option')).toHaveLength(2)
    await open('Gone.base', null)
    await act(async () => {})
    expect(box.querySelector('[role=alert]')!.textContent).toMatch(/could not be loaded/)
    stop()
  })
})
it('treats both as pages that links can lead to', () => {
  for (const p of ['a/B.canvas', 'x.BASE', 'x.pdf']) expect([isPage(p), isAttachment(p)]).toEqual([true, true])
  expect(isPage('x.png')).toBe(false)
  expect(render('![[x.canvas]] [[x.base]]', { note: t => '#/' + t })).toMatch(/href="#\/x.canvas".*href="#\/x.base"/)
})
