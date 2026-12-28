// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { allChats, answerText, drafts, openTabs, setOpenTabs, withoutTab, forgetChat, forgetChats, KEEP, keepChat, settled, titleOf, type Chat } from '../src/ai/chats.ts'
import { fit, isPhoto, shrink } from '../src/shrink.ts'
import { beginning } from '../src/LinkPreview.tsx'

const chat = (id: string, at: number, items: Chat['items'] = [{ kind: 'mine', text: 'Question ' + id }]): Chat =>
  ({ id, at, items, turns: [{ role: 'user', text: 'Question ' + id }], style: { length: 'normal', effort: 'medium', language: '', instructions: '' } })

describe('chats on this device', () => {
  it('keeps the last ones, the newest first', async () => {
    for (let i = 0; i < KEEP + 3; i++) await keepChat('a', chat('c' + i, i))
    await keepChat('b', chat('other', 1))
    const list = await allChats('a')
    expect(list).toHaveLength(KEEP)
    expect(list[0]!.id).toBe('c' + (KEEP + 2))
    // Going on with an old one makes it the newest.
    await keepChat('a', chat('c5', 999))
    expect((await allChats('a'))[0]!.id).toBe('c5')
    await forgetChat('a', 'c5')
    expect(await allChats('a')).toHaveLength(KEEP - 1)
    await forgetChats('a')
    expect(await allChats('a')).toEqual([])
    expect(await allChats('b')).toHaveLength(1)
  })
  it('does not offer a change that the AI no longer waits for', () => {
    const open = { kind: 'proposal', id: 'x', proposal: { kind: 'create', path: 'A.md', content: 'x' }, before: '', after: 'x', status: 'open' } as const
    expect(settled(chat('a', 1, [open, { ...open, status: 'applied' }])).items.map(i => i.kind === 'proposal' && i.status)).toEqual(['rejected', 'applied'])
  })
  it('does not wait for a tool that nobody allowed, or whose answer never came', () => {
    const tool = { kind: 'tool', id: 'x', title: 'Check', server: 'Mon', host: 'a', input: '' } as const
    expect(settled(chat('a', 1, (['open', 'running', 'done', 'rejected'] as const).map(status => ({ ...tool, status })))).items.map(i => i.kind === 'tool' && i.status)).toEqual(['rejected', 'failed', 'done', 'rejected'])
  })
  it('puts an answer under its question', () => {
    expect(answerText('What is **DNS**?\nMore', ' It finds addresses. \n')).toBe('## What is DNS?\n\nIt finds addresses.')
    expect(answerText('', 'x')).toBe('x')
    expect(titleOf(chat('a', 1, [{ kind: 'mine', text: 'x'.repeat(200) }]))).toHaveLength(90)
  })
})

describe('photos', () => {
  it('only makes them smaller, never larger', () => {
    expect(fit(4000, 3000, 2560)).toEqual({ width: 2560, height: 1920 })
    expect(fit(3000, 4000, 2560)).toEqual({ width: 1920, height: 2560 })
    expect(fit(2560, 100, 2560)).toBeNull()
    expect(fit(20_000, 2, 1600)).toEqual({ width: 1600, height: 1 })
  })
  it('knows photos from screenshots and other files', () => {
    const photo = (name: string, type = '') => isPhoto({ name, type })
    expect([photo('IMG_1.JPG'), photo('a.heic'), photo('x', 'image/jpeg')]).toEqual([true, true, true])
    expect([photo('Screenshot.png', 'image/png'), photo('a.gif'), photo('a.pdf'), photo('a.svg')]).toEqual([false, false, false, false])
  })
  it('leaves a file alone that it cannot read, or that is small', async () => {
    const big = new File([new Uint8Array(500_000)], 'a.jpg', { type: 'image/jpeg' })
    expect(await shrink(big, 2560)).toBe(big)
    expect(await shrink(big, 0)).toBe(big)
  })
})

it('shows the start of a note, or of the part a link leads to', () => {
  expect(beginning('# A\n\ntext\n\n## B\n\nmore', 'B')).toContain('more')
  expect(beginning('# A\n\ntext\n\n## B\n\nmore', 'B')).not.toContain('text')
  // A heading that does not exist: better the note than nothing.
  expect(beginning('# A\n\ntext', 'Gone')).toContain('text')
  expect(beginning('---\na: 1\n---\n\n# Leaf\n\ntext', '', 'leaf')).toBe('---\na: 1\n---\n\ntext')
  expect(beginning('# Leaf', '', 'Leaf')).toBe('')
  expect(beginning('# Leaves\ntext', '', 'Leaf')).toContain('# Leaves')
  const long = beginning('line\n'.repeat(3000))
  expect(long.length).toBeLessThan(4010)
  expect(long.endsWith('line\n\n…')).toBe(true)
})

describe('tabs of the chat', () => {
  it('come back, but not those with nothing in them', () => {
    expect(openTabs('t').tabs).toHaveLength(1)
    setOpenTabs('t', { tabs: [{ key: 'a', chat: 'one' }, { key: 'b', chat: null }, { key: 'c', chat: null }], at: 'b' })
    drafts.set('c', 'not sent')
    expect(openTabs('t')).toEqual({ tabs: [{ key: 'a', chat: 'one' }, { key: 'c', chat: null }], at: 'c' })
    // What older versions stored was just the chat, and anything else is no reason to fail.
    sessionStorage.setItem('topaz-chat:t', 'old')
    expect(openTabs('t').tabs).toMatchObject([{ chat: 'old' }])
    for (const bad of ['{', '{"tabs":3}', '{"tabs":[null]}']) { sessionStorage.setItem('topaz-chat:t', bad); expect(openTabs('t').tabs).toMatchObject([{ chat: null }]) }
  })
  it('make room for the one next to them, and one always stays', () => {
    const tabs = ['a', 'b', 'c'].map(key => ({ key, chat: null }))
    expect(withoutTab({ tabs, at: 'b' }, 'b')).toMatchObject({ at: 'c' })
    expect(withoutTab({ tabs, at: 'c' }, 'c')).toMatchObject({ at: 'b' })
    expect(withoutTab({ tabs, at: 'a' }, 'c')).toMatchObject({ at: 'a', tabs: [{ key: 'a' }, { key: 'b' }] })
    expect(withoutTab({ tabs: tabs.slice(0, 1), at: 'a' }, 'a').tabs).toHaveLength(1)
  })
})
