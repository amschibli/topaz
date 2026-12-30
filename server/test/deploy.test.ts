import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

// deploy.sh with a stand-in for ssh, which runs the command here. The update itself is tried with real containers in deploy/test-update.sh.
const root = join(import.meta.dirname, '../..')
let box: string
let clone: string
const server = (...p: string[]) => join(box, 'server', ...p)
const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Sam', '-c', 'user.email=sam@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: clone, stdio: 'pipe' })
const conf = (text: string) => writeFileSync(join(clone, 'deploy/deploy.conf'), text)
const deploy = (args: string[] = [], env: Record<string, string> = {}) => {
  const { TOPAZ_JUMP: _, ...rest } = process.env
  const r = spawnSync('sh', [join(clone, 'deploy/deploy.sh'), ...args], { env: { ...rest, PATH: join(box, 'bin') + ':' + process.env.PATH, SSH_LOG: join(box, 'ssh.txt'), ...env }, encoding: 'utf8' })
  return { code: r.status, out: r.stdout + r.stderr }
}
beforeEach(() => {
  box = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  clone = join(box, 'clone')
  mkdirSync(join(clone, 'deploy'), { recursive: true })
  mkdirSync(join(box, 'bin'))
  const program = (name: string, text: string) => { writeFileSync(join(box, 'bin', name), '#!/bin/sh\n' + text); chmodSync(join(box, 'bin', name), 0o755) }
  program('ssh', 'for last; do :; done\nn=$#; i=1\nfor a; do [ $i = $n ] || printf "%s " "$a" >> "$SSH_LOG"; i=$((i + 1)); done\necho >> "$SSH_LOG"\nexec sh -c "$last"\n')
  program('docker', 'exit 0\n')
  for (const f of ['.gitignore', 'compose.yaml', 'deploy/deploy.sh', 'deploy/deploy.conf.example']) cpSync(join(root, f), join(clone, f))
  writeFileSync(join(clone, 'deploy/update.sh'), 'echo "update.sh in $(pwd) with ${1:-nothing}"\n[ ! -d app.new ] || { rm -rf app; mv app.new app; }\n[ ! -f app/broken ] || exit 3\n')
  git('init', '-q')
  git('add', '.')
  git('commit', '-qm', 'First')
})
afterEach(() => rmSync(box, { recursive: true }))

describe.skipIf(process.platform !== 'linux')('deploy.sh', () => {
  it('sends the last commit and the settings of this server, which are not in Git', () => {
    conf(`TARGET=root@192.0.2.10\nJUMP=me@192.0.2.1\nDIR=${server()}\nBIND=0.0.0.0\nPORT=8080\nPROXY=192.0.2.5\nBACKUP_KEEP=3\n`)
    writeFileSync(join(clone, 'compose.override.yaml'), 'services: {}\n')
    expect(git('status', '--porcelain').toString()).toBe('')
    const r = deploy()
    expect(r).toMatchObject({ code: 0 })
    expect(r.out).toContain(`update.sh in ${server()} with update`)
    expect(r.out).toContain('With your compose.override.yaml')
    expect(readFileSync(server('app/.env'), 'utf8')).toBe('TOPAZ_BIND=0.0.0.0\nTOPAZ_PORT=8080\nTOPAZ_TRUST_PROXY=192.0.2.5\nTOPAZ_BACKUP_KEEP=3\n')
    expect(readFileSync(server('app/compose.override.yaml'), 'utf8')).toBe('services: {}\n')
    expect(existsSync(server('app/compose.yaml'))).toBe(true)
    // The addresses stay on this machine.
    expect(existsSync(server('app/deploy/deploy.conf'))).toBe(false)
    expect(readFileSync(join(box, 'ssh.txt'), 'utf8')).toBe('-J me@192.0.2.1 root@192.0.2.10 \n')
  })
  it('keeps to safe values if only the server is given, and goes back', () => {
    conf(`TARGET=topaz.example.com\nDIR=${server()}\n`)
    expect(deploy([], { TOPAZ_JUMP: 'other' }).code).toBe(0)
    expect(readFileSync(server('app/.env'), 'utf8')).toBe('TOPAZ_BIND=127.0.0.1\nTOPAZ_PORT=18000\nTOPAZ_TRUST_PROXY=\nTOPAZ_BACKUP_KEEP=7\n')
    expect(existsSync(server('app/compose.override.yaml'))).toBe(false)
    const back = deploy(['back'], { TOPAZ_JUMP: '' })
    expect(back).toMatchObject({ code: 0 })
    expect(back.out).toContain('with back')
    expect(readFileSync(join(box, 'ssh.txt'), 'utf8')).toBe('-J other topaz.example.com \ntopaz.example.com \n')
  })
  it('passes on that an update failed', () => {
    conf(`TARGET=topaz.example.com\nDIR=${server()}\n`)
    writeFileSync(join(clone, 'broken'), '')
    git('add', '.')
    git('commit', '-qm', 'Broken')
    expect(deploy().code).toBe(3)
  })
  it('says what is missing or wrong before it connects', () => {
    expect(deploy()).toEqual({ code: 1, out: 'deploy/deploy.conf is missing. Copy deploy/deploy.conf.example to it and fill in your server.\n' })
    for (const [line, name] of [['TARGET=', 'TARGET'], ['TARGET=-oProxyCommand=x', 'TARGET'], ['JUMP=-oProxyCommand=x', 'JUMP'], ['DIR=topaz', 'DIR'], ['DIR=/', 'DIR'], ['DIR=/opt/../etc', 'DIR'], [`DIR="/opt/a b"`, 'DIR'], [`DIR="/opt/x';id;'"`, 'DIR'], ['BIND=localhost', 'BIND'], ['PORT=80a', 'PORT'], ['PROXY=proxy.example.com', 'PROXY'], ['BACKUP_KEEP=-1', 'BACKUP_KEEP']]) {
      conf(`TARGET=topaz.example.com\n${line}\n`)
      const r = deploy()
      expect(r.code, line).toBe(1)
      expect(r.out, line).toContain(`${name} in deploy/deploy.conf must be`)
    }
    const help = deploy(['help'])
    expect(help.code).toBe(1)
    expect(help.out.split('\n').map(l => l.split('   ')[0])).toEqual(['deploy/deploy.sh setup', 'deploy/deploy.sh', 'deploy/deploy.sh back', ''])
    expect(existsSync(join(box, 'ssh.txt'))).toBe(false)
  })
  it('gives the image the label by which update.sh removes old ones', () => {
    const label = /--filter "label=([^"]+)"/.exec(readFileSync(join(root, 'deploy/update.sh'), 'utf8'))![1]!
    expect(readFileSync(join(root, 'Dockerfile'), 'utf8').split(/^FROM /m).find(s => /AS topaz\n/.test(s))).toContain('LABEL ' + label)
  })
  it('has an example that works once the server is filled in', () => {
    conf(readFileSync(join(root, 'deploy/deploy.conf.example'), 'utf8').replace('/opt/topaz', server()))
    expect(deploy().code).toBe(0)
  })
})
