// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { api, ApiError } from '../src/api.ts'
import type { Mail } from '../src/mail/mail.ts'
import { mailStatus, useMails } from '../src/mail/useMails.ts'
import type { Vault } from '../src/vault.ts'

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
afterEach(() => vi.restoreAllMocks())
const mail = (uid: number, subject: string): Mail => ({ account: 1, uid, as: 'note', subject, from: 'b@x.example', address: 'b@x.example', date: '2026-12-26T09:05:00', text: 'Hi', html: null, files: [], cut: false })
/** Takes these mails into a vault that refuses the note of a mail called "Bad". */
async function take(mails: Mail[], error: Error) {
  const notes = new Map<string, string>()
  const vault = {
    notes, state: { kind: 'synced' }, subscribe: () => () => {},
    create(path: string, text: string) { if (path.includes('Bad')) throw error; if ([...notes.keys()].some(p => p.toLowerCase() === path.toLowerCase())) throw new Error('taken'); notes.set(path, text) },
  } as unknown as Vault
  let left = mails
  vi.spyOn(api, 'mails').mockImplementation(async () => { const now = left; left = []; return { accounts: 1, mails: now, failed: [] } })
  const done = vi.spyOn(api, 'mailDone').mockResolvedValue({} as never)
  const setNotice = vi.fn()
  const Page = () => { useMails(vault, true, { folder: 'Mail', addTasks: async () => '', addFiles: async () => '', setNotice, open() {} }); return null }
  const root = createRoot(document.createElement('div'))
  await act(async () => { root.render(<Page />) })
  await vi.waitFor(() => expect(vi.mocked(api.mails).mock.calls.length + (error instanceof ApiError ? 1 : 0)).toBe(2))
  await new Promise(r => setTimeout(r, 20))
  act(() => root.unmount())
  return { names: [...notes.keys()], done: done.mock.calls.map(c => c[1]) }
}

it('takes mails whose subjects differ only in capital letters, and goes on after one that does not work', async () => {
  const r = await take([mail(1, 'Trip'), mail(2, 'Bad'), mail(3, 'TRIP')], new Error('No such name'))
  expect(r).toEqual({ names: ['Mail/2026-12-26 Trip.md', 'Mail/2026-12-26 TRIP 2.md'], done: [1, 3] })
  expect(mailStatus.failed).toEqual(['Bad: No such name'])
})
it('stops without a connection', async () => {
  expect(await take([mail(4, 'Bad'), mail(5, 'Later')], new ApiError(0, 'offline'))).toEqual({ names: [], done: [] })
})
