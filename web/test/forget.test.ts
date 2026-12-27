// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { readdirSync, readFileSync } from 'node:fs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DATABASES, finishForgetting, forgetDevice, keepDevice } from '../src/forget.ts'

const NAME = 'topaz:sam:https://cloud.example.org/notes/'
const OTHER = 'topaz:ana:https://cloud.example.org/notes/'
const make = (name: string) => new Promise<IDBDatabase>((resolve, reject) => { const r = indexedDB.open(name, 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error) })
const names = async () => (await indexedDB.databases()).map(d => d.name!).sort()

beforeEach(async () => {
  localStorage.clear()
  sessionStorage.clear()
  for (const vault of [NAME, OTHER]) {
    for (const end of DATABASES) (await make(vault + end)).close()
    localStorage.setItem('topaz-recent:' + vault, 'x')
    sessionStorage.setItem('topaz-chat:' + vault, 'x')
  }
  localStorage.setItem('topaz-theme', 'x')
})
afterEach(async () => { vi.restoreAllMocks(); vi.useRealTimers(); for (const n of await names()) indexedDB.deleteDatabase(n) })

it('forgets all of one vault, and nothing else', async () => {
  expect(await forgetDevice(NAME)).toBe(true)
  expect(await names()).toEqual(DATABASES.map(end => OTHER + end).sort())
  expect(Object.keys(localStorage).sort()).toEqual(['topaz-recent:' + OTHER, 'topaz-theme'])
  expect(Object.keys(sessionStorage)).toEqual(['topaz-chat:' + OTHER])
})
it('goes on when one step fails, and finishes at the next start', async () => {
  const real = indexedDB.deleteDatabase.bind(indexedDB)
  const spy = vi.spyOn(indexedDB, 'deleteDatabase').mockImplementation(name => { if (name === NAME) throw new Error('made up'); return real(name) })
  expect(await forgetDevice(NAME)).toBe(false)
  expect((await names()).filter(n => n.startsWith(NAME))).toEqual([NAME])
  expect(localStorage.getItem('topaz-recent:' + NAME)).toBeNull()
  expect(await finishForgetting()).toBe(false)
  spy.mockRestore()
  expect(await finishForgetting()).toBe(true)
  expect((await names()).filter(n => n.startsWith(NAME))).toEqual([])
  expect(localStorage.getItem('topaz-erase')).toBeNull()
})
it('does not wait forever for another window', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  vi.spyOn(indexedDB, 'deleteDatabase').mockImplementation(() => ({}) as IDBOpenDBRequest)
  const done = forgetDevice(NAME)
  await vi.advanceTimersByTimeAsync(9000)
  expect(await done).toBe(false)
})
it('deletes nothing once the same person has logged in again', async () => {
  localStorage.setItem('topaz-erase', NAME)
  keepDevice(OTHER)
  expect(localStorage.getItem('topaz-erase')).toBe(NAME)
  keepDevice(NAME)
  expect(await finishForgetting()).toBe(true)
  expect(await names()).toContain(NAME)
})
it('knows every database of a vault', () => {
  const found = readdirSync('web/src', { recursive: true, encoding: 'utf8' }).filter(f => /\.tsx?$/.test(f)).flatMap(f => [...readFileSync('web/src/' + f, 'utf8').matchAll(/(?:dbName|\bname) \+ '(-[a-z]+)'/g)].map(m => m[1]))
  expect([...new Set(['', ...found])].sort()).toEqual([...DATABASES].sort())
})
