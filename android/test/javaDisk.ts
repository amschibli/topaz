import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { DiskError, type Disk, type Stat } from '../src/node/disk.ts'

export interface Attachment { status: number; type: string; headers: Record<string, string>; body: string }
const b64 = (s: string | Uint8Array) => Buffer.from(s).toString('base64')
const text = (s: string) => Buffer.from(s, 'base64').toString()

/** The files of the app through its own Java code (Disk.java), which runs in a program of its own here. Needs a JDK. */
export function javaDisk(root = '/'): { disk: Disk; attachment(path: string, range?: string): Promise<Attachment>; stop(): void } {
  const java = import.meta.dirname + '/../native/app/src/main/java/app/topaz_notes/'
  const out = mkdtempSync(join(tmpdir(), 'topaz-java-'))
  execFileSync('javac', ['-Xlint:all,-serial', '-Werror', '-d', out, java + 'Disk.java', java + 'Attachments.java', import.meta.dirname + '/JavaDisk.java'], { stdio: 'inherit' })
  const program = spawn('java', ['-XX:TieredStopAtLevel=1', '-Dfile.encoding=UTF-8', '-Dsun.jnu.encoding=UTF-8', '-cp', out, 'app.topaz_notes.JavaDisk', root], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, LC_ALL: 'C.UTF-8' } })
  const waiting = new Map<number, { resolve(v: unknown): void; reject(e: Error): void }>()
  let count = 0
  createInterface({ input: program.stdout }).on('line', line => {
    const { id, value, error } = JSON.parse(line) as { id: number; value: unknown; error: { code: string; message: string } | null }
    const w = waiting.get(id)!
    waiting.delete(id)
    if (error) w.reject(new DiskError(error.code, text(error.message))); else w.resolve(value)
  })
  const ask = <T>(...args: (string | number | boolean)[]) => new Promise<T>((resolve, reject) => {
    waiting.set(++count, { resolve: resolve as (v: unknown) => void, reject })
    program.stdin.write(`${count} ${args.join(' ')}\n`)
  })
  // The tests use whole paths, the app those in its folder.
  const at = (path: string) => b64(path.replace(/^\//, ''))
  const plain = (e: Stat & { name: string }) => ({ ...e, name: text(e.name) })
  return {
    disk: {
      stat: async path => plain(await ask('stat', at(path))),
      list: async path => (await ask<(Stat & { name: string })[]>('list', at(path))).map(plain),
      read: async (path, from, length) => Buffer.from(await ask<string>('read', at(path), from, length), 'base64'),
      append: (path, data, create) => ask('append', at(path), b64(data), create),
      sync: path => ask('sync', at(path)), rename: (from, to) => ask('rename', at(from), at(to)),
      unlink: path => ask('unlink', at(path)), mkdir: path => ask('mkdir', at(path)), rmdir: path => ask('rmdir', at(path)),
    },
    attachment: async (path, range) => { const a = await ask<Attachment>('attachment', at(path), range ? b64(range) : ''); return { ...a, headers: Object.fromEntries(Object.entries(a.headers).map(([k, v]) => [k, text(v)])) } },
    stop() { program.kill(); rmSync(out, { recursive: true, force: true }) },
  }
}
