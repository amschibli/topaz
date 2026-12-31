import { expect, it } from 'vitest'
import { boxesOf } from '../src/cards/occlusion.ts'
import { parseNote } from '../src/cards/parse.ts'
import { DEFAULTS } from '../src/cards/settings.ts'
import { addExample, cellPicture } from '../src/example.ts'

const vaultWith = (paths: string[] = []) => {
  const notes = new Map(paths.map(p => [p, { path: p, text: '' }]))
  const files = new Map<string, Blob>()
  return { notes, files, addFile: async (p: string, b: Blob) => { files.set(p, b); return p }, create: (path: string, text: string) => { notes.set(path, { path, text }) }, findFile: (name: string) => [...files.keys()].find(f => f.endsWith(name)) ?? null }
}
it('the example is a picture with four cards that ask for its labels', async () => {
  const v = vaultWith(['example/plant cell.md'])
  const path = await addExample(v as never, './files', DEFAULTS)
  expect(path).toBe('Example/Plant cell 2.md')
  expect([...v.files.keys()]).toEqual(['Example/files/Plant cell.svg'])
  const found = parseNote(path, v.notes.get(path)!.text, DEFAULTS)
  expect(found.map(q => q.decks[0])).toEqual(['flashcards/Example'])
  const { target, boxes } = boxesOf(found[0]!)!
  expect(target).toBe('Plant cell.svg')
  expect(boxes.map(b => b.label)).toEqual(['Cell wall', 'Chloroplast', 'Vacuole', 'Cell nucleus'])
  for (const b of boxes) { expect(b.x + b.w).toBeLessThanOrEqual(100); expect(cellPicture()).toContain(`>${b.label}</text>`) }
})
it('the example also works with folders as decks', async () => {
  const v = vaultWith()
  const path = await addExample(v as never, 'Files', { ...DEFAULTS, convertFoldersToDecks: true })
  expect(parseNote(path, v.notes.get(path)!.text, { ...DEFAULTS, convertFoldersToDecks: true })[0]!.cards).toHaveLength(4)
})
