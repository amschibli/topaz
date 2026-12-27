import { readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { REPLACED, replaceNode } from '../replace.mjs'

const server = new URL('../../server/src/', import.meta.url).pathname
it('leaves nothing of Node in the code of the server', () => {
  const { transform } = replaceNode()
  const left = new Set<string>()
  // These start the server on a computer.
  const starts = ['main.ts', 'dev.ts', 'update.ts']
  for (const name of readdirSync(server)) {
    if (!name.endsWith('.ts') || name.endsWith('.d.ts') || name.startsWith('mock-') || starts.includes(name)) continue
    const code = transform(readFileSync(server + name, 'utf8'), server + name)!.code
    for (const m of code.matchAll(/(?:from|(?<!as )import\() ?'((?:node:|fastify|@fastify|web-push|@simplewebauthn|imapflow)[^']*)'/g)) left.add(`${name}: ${m[1]}`)
  }
  expect([...left]).toEqual([])
})
it('is really under the server in these tests', async () => {
  const { Store } = await import('../../server/src/store.ts')
  // The own small files are only in the memory. Node would have made this folder.
  const store = new Store('/tmp/topaz-only-in-memory')
  store.close()
  expect(readdirSync('/tmp')).not.toContain('topaz-only-in-memory')
  expect(Object.keys(REPLACED).length).toBeGreaterThan(10)
})
