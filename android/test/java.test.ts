import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mediaType } from '../../server/src/attachments.ts'
import type { Disk } from '../src/node/disk.ts'
import { javaDisk } from './javaDisk.ts'
import { nodeDisk } from './nodeDisk.ts'

const root = mkdtempSync(join(tmpdir(), 'topaz-disk-'))
let java: ReturnType<typeof javaDisk>
beforeAll(() => { java = javaDisk(root) })
afterAll(() => { java.stop(); rmSync(root, { recursive: true }) })

const codes = async (disk: Disk, base: string) => {
  const p = (s: string) => base + s
  const out: string[] = []
  const go = async (name: string, fn: () => Promise<unknown>) => { try { await fn(); out.push(name + ': ok') } catch (e) { out.push(`${name}: ${(e as { code?: string }).code}`) } }
  await go('make a folder', () => disk.mkdir(p('a')))
  await go('make it again', () => disk.mkdir(p('a')))
  await go('make one in nothing', () => disk.mkdir(p('x/y')))
  await go('new file', () => disk.append(p('a/ü 1.md'), Buffer.from('eins'), true))
  await go('new file again', () => disk.append(p('a/ü 1.md'), Buffer.from('zwei'), true))
  await go('add', () => disk.append(p('a/ü 1.md'), Buffer.from(' zwei'), false))
  await go('add to nothing', () => disk.append(p('a/none'), Buffer.from('x'), false))
  await go('sync', () => disk.sync(p('a/ü 1.md')))
  await go('sync a folder', () => disk.sync(p('a')))
  await go('read a folder', () => disk.read(p('a'), 0, 5))
  await go('read nothing', () => disk.read(p('none'), 0, 5))
  await go('below a file', () => disk.stat(p('a/ü 1.md/b')))
  await go('list a file', () => disk.list(p('a/ü 1.md')))
  await go('list nothing', () => disk.list(p('none')))
  await go('second file', () => disk.append(p('b.md'), Buffer.from('b'), true))
  await go('take its place', () => disk.rename(p('b.md'), p('a/ü 1.md')))
  await go('rename nothing', () => disk.rename(p('none'), p('c')))
  await go('folder into itself', () => disk.rename(p('a'), p('a/b')))
  await go('remove a full folder', () => disk.rmdir(p('a')))
  await go('remove a file as a folder', () => disk.rmdir(p('a/ü 1.md')))
  await go('too long', () => disk.stat(p('x'.repeat(300))))
  await go('remove the file', () => disk.unlink(p('a/ü 1.md')))
  await go('remove nothing', () => disk.unlink(p('a/ü 1.md')))
  await go('remove the folder', () => disk.rmdir(p('a')))
  return out
}
describe('the files on Android', () => {
  it('answers like Node, also when something is wrong', async () => {
    mkdirSync(root + '/node')
    mkdirSync(root + '/java')
    const [mine, real] = [await codes(java.disk, 'java/'), await codes(nodeDisk, root + '/node/')]
    expect(mine).toEqual(real)
    await expect(java.disk.unlink('java')).rejects.toMatchObject({ code: 'EISDIR' })
  })
  it('sees the same as Node', async () => {
    writeFileSync(root + '/Grüsse 🎉.md', 'hello')
    const [mine, real] = [await java.disk.stat('Grüsse 🎉.md'), await nodeDisk.stat(root + '/Grüsse 🎉.md')]
    expect(mine).toMatchObject({ dir: false, file: true, ino: real.ino, size: 5 })
    expect(Math.abs(mine.mtimeMs - real.mtimeMs)).toBeLessThan(1)
    expect((await java.disk.list('')).map(e => e.name).sort()).toEqual(['Grüsse 🎉.md', 'java', 'node'])
    expect((await java.disk.read('Grüsse 🎉.md', 1, 3)).toString()).toBe('ell')
    expect(await java.disk.read('Grüsse 🎉.md', 9, 3)).toHaveLength(0)
  })
  it('stays in its folder', async () => {
    for (const p of ['../x', 'a/../../x', '..', './x']) await expect(java.disk.stat(p)).rejects.toMatchObject({ code: 'EACCES' })
    await expect(java.disk.rmdir('')).rejects.toMatchObject({ code: 'EACCES' })
    expect((await java.attachment('../../etc/passwd')).status).toBe(404)
  })
  it('gives out pictures and parts of films like the server', async () => {
    writeFileSync(root + '/a.mp4', '0123456789')
    const get = async (range?: string) => { const a = await java.attachment('a.mp4', range); return [a.status, a.type, a.headers['content-range'], Buffer.from(a.body, 'base64').toString()] }
    expect(await get()).toEqual([200, 'video/mp4', undefined, '0123456789'])
    expect(await get('bytes=2-4')).toEqual([206, 'video/mp4', 'bytes 2-4/10', '234'])
    expect(await get('bytes=7-')).toEqual([206, 'video/mp4', 'bytes 7-9/10', '789'])
    expect(await get('bytes=-2')).toEqual([206, 'video/mp4', 'bytes 8-9/10', '89'])
    expect((await get('bytes=20-'))[0]).toBe(416)
    writeFileSync(root + '/page.html', '<script>1</script>')
    writeFileSync(root + '/secret.md', 'x')
    const page = await java.attachment('page.html')
    expect([page.type, page.headers['content-disposition'], page.headers['x-content-type-options']]).toEqual(['application/octet-stream', "attachment; filename*=UTF-8''page.html", 'nosniff'])
    expect((await java.attachment('secret.md')).status).toBe(404)
  })
  it('knows the same kinds of files as the server', () => {
    const [server, app] = ['../../server/src/attachments.ts', '../native/app/src/main/java/app/topaz_notes/Attachments.java'].map(f => readFileSync(new URL(f, import.meta.url), 'utf8')) as [string, string]
    const csp = /"(default-src 'none'[^"]+)"/
    expect(csp.exec(app)![1]).toBe(csp.exec(readFileSync(new URL('../../server/src/app.ts', import.meta.url), 'utf8'))![1])
    const known = [...server.matchAll(/(\w+): '((?:image|audio|video)\/[^']+)'/g)].map(m => [m[1], m[2]])
    expect(known.length).toBeGreaterThan(15)
    expect([...app.matchAll(/"(\w+)", "((?:image|audio|video)\/[^"]+)"/g)].map(m => [m[1], m[2]])).toEqual(known)
    expect(mediaType('a.PNG')).toBe('image/png')
  })
})
