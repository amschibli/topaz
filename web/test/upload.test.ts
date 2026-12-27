import 'fake-indexeddb/auto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { addAttachment } from '../../server/src/attachments.ts'
import { LocalVault } from '../../server/src/localVault.ts'
import { readMany, saveNote } from '../../server/src/save.ts'
import { cleanPath, dropped, isHidden, type Upload } from '../src/upload.ts'
import { Vault } from '../src/vault.ts'
import { filing } from '../src/workspace/filing.ts'

// Uploads into a real folder on the disk, through the same steps as in the app.
let root: string
let vault: Vault
let said: string
let counter = 0
let store: LocalVault
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  store = new LocalVault('local://1/', root)
  vault = await Vault.open(`upload-${counter++}`, {
    tree: () => store.tree(), read: (p: string[]) => readMany(store, p), save: (b: never) => saveNote(store, b),
    createFolder: (p: string) => store.mkdirs(p),
    attach: async (p: string, f: Blob) => { if (p.includes('/')) await store.mkdirs(p.split('/').slice(0, -1).join('/')); return { path: await addAttachment(store, p, Buffer.from(await f.arrayBuffer())) } },
  } as never, 100_000)
  said = ''
})
afterEach(() => { vault.close(); rmSync(root, { recursive: true }) })
const file = (path: string, content: string | Uint8Array = path) => ({ path, file: new File([content as BlobPart], path.split('/').at(-1)!) })
const add = async (upload: Upload, folder = '') => {
  const { fileActions } = filing({ vault, setNotice: (n: { text: string } | null) => { said = n?.text ?? '' }, prefs: { pins: [] } } as never, { setReveal() {}, inNextcloud: false, offlineFiles: { folders: [] } } as never)
  fileActions.add(upload, folder)
  await expect.poll(() => said && !said.startsWith('Adding')).toBe(true)
}

it('brings a whole folder to the server, with all below it', async () => {
  await add({ folders: ['Notes', 'Notes/Empty', 'Notes/Bio'], files: [
    file('Notes/Start.md', 'See [[Cells]] and ![[image.png]]'), file('Notes/Bio/Cells.md', '# Cells\n'), file('Notes/Bio/image.png'), file('Notes/A\u0308pfel.md', 'ä'),
    file('Notes/.obsidian/app.json'), file('Notes/Thumbs.db'), file('Notes/Old.md', new Uint8Array([0x47, 0xfc, 0x6e])), file('Notes/nothing.pdf', ''),
  ] }, 'School')
  expect(said).toContain('Added 4 files to “School”.')
  expect(said).toContain('Hidden files left out: 2.')
  expect(said).toContain('Not added: 2.')
  expect(await vault.sync()).toBe(true)
  expect(vault.waiting).toBe(0)
  expect((await store.tree()).map(e => e.path).sort()).toEqual(['School', 'School/Notes', 'School/Notes/Bio', 'School/Notes/Bio/Cells.md', 'School/Notes/Bio/image.png', 'School/Notes/Empty', 'School/Notes/Start.md', 'School/Notes/Äpfel.md'])
  expect(readFileSync(join(root, 'School/Notes/Bio/image.png'), 'utf8')).toBe('Notes/Bio/image.png')
})

it('leaves what is there already as it is', async () => {
  mkdirSync(join(root, 'Notes'))
  await store.write('Notes/Start.md', 'mine', null)
  await store.write('Notes/a.png', 'old', null)
  await vault.sync()
  await add({ folders: [], files: [file('Notes/start.md', 'other'), file('Notes/a.png'), file('Notes/New.md', 'new')] })
  expect(said).toContain('Added 1 files')
  expect(said).toContain('There already, and left as they are: 2.')
  await vault.sync()
  expect((await store.tree()).map(e => e.path).sort()).toEqual(['Notes', 'Notes/New.md', 'Notes/Start.md', 'Notes/a.png'])
  expect((await store.read('Notes/Start.md')).content).toBe('mine')
})

it('copes with many notes', async () => {
  const start = performance.now()
  await add({ folders: ['Big'], files: Array.from({ length: 2000 }, (_, i) => file(`Big/${i % 40}/Note ${i}.md`)) })
  expect(vault.notes.size).toBe(2000)
  expect(performance.now() - start).toBeLessThan(20_000)
}, 30_000)

it('looks into dropped folders, in portions', async () => {
  const entry = (name: string): object => ({ name, isFile: true, isDirectory: false, file: (ok: (f: File) => void) => ok(new File(['x'], name)) })
  const folder = (name: string, inside: object[]): object => ({ name, isFile: false, isDirectory: true, createReader: () => { const left = [...inside]; return { readEntries: (ok: (e: object[]) => void) => ok(left.splice(0, 2)) } } })
  const items = [
    { kind: 'file', webkitGetAsEntry: () => folder('Top', [entry('a.md'), entry('b.md'), folder('Sub', [entry('c.md')]), folder('.git', [entry('huge')]), entry('.hidden')]) },
    { kind: 'file', webkitGetAsEntry: () => null, getAsFile: () => new File(['x'], 'loose.md') }, { kind: 'string' },
  ]
  const got = await dropped({ items } as never)
  expect(got.folders).toEqual(['Top', 'Top/Sub'])
  expect(got.files.map(f => f.path)).toEqual(['loose.md', 'Top/a.md', 'Top/b.md', 'Top/Sub/c.md', 'Top/.hidden'])
})

it('gives files names that a vault can have', () => {
  expect(cleanPath('Notes/What: a #1?.md', '1')).toBe('Notes/What- a -1-.md')
  expect([cleanPath('image.png', '20261227'), cleanPath('Notes/image.png', '20261227')]).toEqual(['Pasted image 20261227.png', 'Notes/image.png'])
  expect([isHidden('a/.git/x'), isHidden('__MACOSX/a.md'), isHidden('a/b.md')]).toEqual([true, true, false])
})
