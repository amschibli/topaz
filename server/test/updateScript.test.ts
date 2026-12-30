import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'

// update.sh with a stand-in for Docker, which only keeps names of images and one container. deploy/test-update.sh tries it with the real one.
const DOCKER = `#!/bin/sh
echo "$*" >> "$BOX/docker.txt"
tag() { case "$1" in *:*) echo "$BOX/tags/$1" ;; *) echo "$BOX/tags/$1:latest" ;; esac; }
id() { [ -f "$(tag "$1")" ] && cat "$(tag "$1")" || { [ -n "$1" ] && grep -lx "$1" "$BOX"/tags/* >/dev/null 2>&1 && echo "$1"; }; }
case "$1 $2" in
  "image inspect") id "$5" ;;
  "inspect -f") cat "$BOX/container" ;;
  tag\\ *) i=$(id "$2") || exit 1; echo "$i" > "$(tag "$3")" ;;
  "compose config") echo topaz ;;
  "compose ps") [ ! -f "$BOX/container" ] || echo c1 ;;
  "compose build") cat version > "$(tag topaz)" ;;
  "compose up") i=$(id topaz) || exit 1; echo "$i" > "$BOX/container"; case "$i" in *broken*) exit 1 ;; esac ;;
  "compose down") rm -f "$BOX/container" ;;
esac
`
let box: string
beforeEach(() => {
  box = mkdtempSync(join(tmpdir(), 'topaz-test-'))
  mkdirSync(join(box, 'bin')); mkdirSync(join(box, 'tags'))
  writeFileSync(join(box, 'bin/docker'), DOCKER)
  chmodSync(join(box, 'bin/docker'), 0o755)
})
afterEach(() => rmSync(box, { recursive: true }))
const sh = (command: string) => spawnSync('sh', ['-c', command], { cwd: box, encoding: 'utf8', env: { ...process.env, BOX: box, PATH: join(box, 'bin') + ':' + process.env.PATH } })
function update(version: string) {
  mkdirSync(join(box, 'app.new'), { recursive: true })
  writeFileSync(join(box, 'app.new/version'), version + '\n')
  const r = sh(`sh ${join(import.meta.dirname, '../../deploy/update.sh')}`)
  return { code: r.status, out: r.stdout + r.stderr }
}
const runs = () => [readFileSync(join(box, 'app/version'), 'utf8').trim(), existsSync(join(box, 'container')) ? readFileSync(join(box, 'container'), 'utf8').trim() : null]

it.each([['while it runs', ''], ['after docker compose down', 'cd app && docker compose down'], ['after its image was removed as well', 'cd app && docker compose down; rm "$BOX"/tags/*']])('goes back to the old version %s', (_when, before) => {
  expect(update('one')).toMatchObject({ code: 0 })
  expect(runs()).toEqual(['one', 'one'])
  if (before) expect(sh(before).status).toBe(0)
  const r = update('two-broken')
  expect(r.code).not.toBe(0)
  expect(r.out).toContain('The version from before runs again')
  expect(runs()).toEqual(['one', 'one'])
  expect(update('three').code).toBe(0)
  expect(runs()).toEqual(['three', 'three'])
})
it('has nothing to go back to at the first installation', () => {
  expect(update('one-broken').out).toContain('no version from before')
})
