// @vitest-environment node
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { LocalVault } from '../../server/src/localVault.ts'
import { zipVault } from '../../server/src/zip.ts'
import { readZip } from '../src/restore.ts'

it('brings back from a ZIP file exactly what was in the folder', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  try {
    const files: Record<string, Buffer> = {
      'Biologie/Zellen für Prüfung.md': Buffer.from('# Zellen\r\n\nWas ist 🌱?::Eine Pflanze\n<!--SR:!2027-01-04,3,250-->\n'),
      'Biologie/Bilder/zelle.png': Buffer.from(Array.from({ length: 70_000 }, (_, i) => (i * 7919) % 256)),
      'Leer.md': Buffer.alloc(0),
    }
    for (const [path, data] of Object.entries(files)) { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), data) }
    const vault = new LocalVault('local://1/', dir)
    const parts: Uint8Array[] = []
    for await (const part of zipVault(vault, (await vault.tree()).filter(f => f.type === 'file'))) parts.push(part)
    const back = await readZip(new File([Buffer.concat(parts)], 'topaz-2027-01-01.zip'))
    expect(back.files.map(f => f.path).sort()).toEqual(Object.keys(files).sort())
    for (const { path, file } of back.files) expect(Buffer.from(await file.arrayBuffer()).equals(files[path]!), path).toBe(true)
    // Reading changes nothing in the folder itself.
    expect(readdirSync(dir).filter(n => !n.startsWith('.')).sort()).toEqual(['Biologie', 'Leer.md'])
    expect(readFileSync(join(dir, 'Leer.md'))).toHaveLength(0)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
