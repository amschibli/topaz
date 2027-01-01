// Starts the program like a person would and uses it, with made-up notes in a new folder: node check.mjs [the finished program]
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'

const program = process.argv[2] ? resolve(process.argv[2]) : createRequire(import.meta.url)('electron')
const extra = [...(process.argv[2] ? [] : [import.meta.dirname]), ...(process.env.TOPAZ_DESKTOP_ARGS ?? '').split(' ').filter(Boolean)]
const DEBUG = 18199
const dir = mkdtempSync(join(tmpdir(), 'topaz-desktop-'))
const notes = join(dir, 'Topaz')
let child, browser, page, log = ''
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function until(what, test, seconds = 30) {
  let last
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(200)) { try { const v = await test(); if (v) return v } catch (e) { last = e } }
  throw new Error(`${what} did not happen${last ? ': ' + last.message : ''}`)
}
const same = (is, should, what) => { if (JSON.stringify(is) !== JSON.stringify(should)) throw new Error(`${what}: ${JSON.stringify(is)} instead of ${JSON.stringify(should)}`) }
const ended = () => child.exitCode !== null || child.signalCode !== null

function launch() {
  child = spawn(program, [...extra, `--remote-debugging-port=${DEBUG}`, '--lang=en-US'], { env: { ...process.env, TOPAZ_DESKTOP_TEST: dir, TOPAZ_CLAUDE_CODE_PATH: join(import.meta.dirname, '../server/test/fake-claude.mjs') }, stdio: ['ignore', 'pipe', 'pipe'] })
  for (const s of [child.stdout, child.stderr]) s.on('data', d => { log += d })
}
async function open() {
  launch()
  browser = await until('The start', () => { if (ended()) throw new Error('it ended'); return chromium.connectOverCDP(`http://127.0.0.1:${DEBUG}`) }, 60)
  page = await until('The window', () => browser.contexts()[0].pages().find(p => p.url().startsWith('http://127.0.0.1:')))
  page.setDefaultTimeout(20_000)
}
/** Quits it as the menu does. A page that closes itself would skip what comes before the end. */
async function close() {
  void (await browser.newBrowserCDPSession()).send('Browser.close').catch(() => {})
  await until('The end', ended)
  await browser.close().catch(() => {})
}
const call = (method, url, body) => page.evaluate(async ([method, url, body]) => {
  const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) })
  return { status: res.status, body: await res.json().catch(() => null) }
}, [method, url, body])
const save = (path, content, base) => call('PUT', '/api/file', { path, content, baseEtag: base?.etag ?? null, baseContent: base?.content ?? '' })
const disk = path => readFileSync(join(notes, path), 'utf8')

const steps = {
  async 'starts without a login and asks where the notes are'() {
    await open()
    await page.getByRole('heading', { name: 'Where are your notes?' }).waitFor()
    await page.locator('.chosen-folder code', { hasText: notes }).waitFor()
    await page.getByRole('button', { name: 'Start', exact: true }).click()
    await until('The folder', () => existsSync(notes))
    await page.locator('.sidebar, aside, nav').first().waitFor()
    // Somebody new is greeted, but only once.
    await page.locator('.welcome').getByRole('button', { name: 'Bring back from ZIP…' }).waitFor()
    await page.locator('.welcome').getByRole('button', { name: /^Everything/ }).click()
    // There are no notes yet, so the example is offered. The steps below want to be alone with their files.
    const example = page.locator('.welcome').getByRole('checkbox', { name: /^Add an example/ })
    await until('The choice of the example', () => example.isChecked())
    await example.uncheck()
    await page.locator('.welcome').getByRole('button', { name: 'Let’s go' }).click()
    await until('The end of the greeting', async () => (await call('GET', '/api/preferences')).body.welcome === false)
  },
  async 'a note written in the window is a file in the folder'() {
    same((await save('School/Käse & Co.md', 'one\n')).status, 200, 'saving')
    await page.reload()
    await page.evaluate(() => { location.hash = '#/' + encodeURIComponent('School') + '/' + encodeURIComponent('Käse & Co.md') })
    const editor = page.locator('.cm-content').first()
    await editor.waitFor()
    await editor.click()
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
    await page.keyboard.type('typed here')
    await until('Saving', () => disk('School/Käse & Co.md').includes('typed here'))
  },
  async 'files keep their promises on this system'() {
    const one = (await save('Note.md', 'one\n')).body
    const two = (await save('Note.md', 'two\n', one)).body
    same(two.status, 'saved', 'saving again')
    const listed = (await call('GET', '/api/tree')).body.find(e => e.path === 'Note.md')
    same(listed.etag, two.etag, 'the version in the list')
    writeFileSync(join(notes, 'Note.md'), 'from another program\n')
    const clash = (await save('Note.md', 'mine\n', two)).body
    same(clash.status, 'conflict', 'a change by another program')
    same([disk('Note.md'), disk(clash.conflictPath)], ['from another program\n', 'mine\n'], 'both texts')
    same((await call('POST', '/api/move', { from: 'Note.md', to: 'note.md' })).status, 200, 'another spelling')
    same(readdirSync(notes).filter(n => /^note\.md$/i.test(n)), ['note.md'], 'the new spelling')
    same((await call('POST', '/api/move', { from: 'note.md', to: 'Deep/Er/Note.md' })).status, 200, 'moving')
    const { etag } = (await call('GET', '/api/tree')).body.find(e => e.path === 'Deep/Er/Note.md')
    same((await call('DELETE', `/api/file?path=Deep/Er/Note.md&etag=${encodeURIComponent(etag)}`)).status, 200, 'deleting')
    if (process.platform === 'win32') for (const bad of ['a:b.md', 'NUL.md', 'what?.md']) same((await save(bad, 'x')).status, 403, bad)
    same(readdirSync(notes).filter(n => n.startsWith('.')), [], 'nothing left over')
  },
  async 'a change by another program appears in the window'() {
    mkdirSync(join(notes, 'Other'))
    writeFileSync(join(notes, 'Other/From outside.md'), 'made-up text of another program\n')
    await page.reload()
    await page.evaluate(() => { location.hash = '#/Other/' + encodeURIComponent('From outside.md') })
    await page.locator('.cm-content', { hasText: 'made-up text of another program' }).first().waitFor()
  },
  async 'makes a backup'() {
    same((await call('POST', '/api/backup')).status, 200, 'the start')
    const b = await until('The backup', async () => { const { body } = await call('GET', '/api/backup'); return !body.running && body })
    if (b.error || !readdirSync(join(dir, 'data/topaz/backups')).some(d => /^\d{4}-/.test(d))) throw new Error('no backup: ' + JSON.stringify(b))
  },
  async 'runs a plugin'() {
    const code = `/* topaz-plugin {"id":"hello","name":"Hello","version":"1"} */ topaz.panel.show([{ heading: 'It runs' }])`
    same((await call('PUT', '/api/plugins', { code })).status, 200, 'installing')
    await page.reload()
    await page.locator('.plugin-panel').getByRole('heading', { name: 'It runs' }).waitFor()
    same((await call('DELETE', '/api/plugins?id=hello')).status, 200, 'removing')
    await page.reload()
    await page.locator('.cm-content').first().waitFor()
    same(await page.locator('.plugin-panel').count(), 0, 'panels after removing')
  },
  async 'asks Claude Code, which a made-up program stands for'() {
    // Windows cannot start a script like a program.
    if (process.platform === 'win32') return
    await page.keyboard.press('Control+,')
    await page.locator('.settings').getByRole('button', { name: 'AI', exact: true }).click()
    const form = page.locator('form.ai-provider').first()
    await form.getByRole('radio', { name: 'Claude Code' }).check()
    if (await form.locator('input[type=password]').count()) throw new Error('It asks for a key')
    await form.getByRole('button', { name: 'Test connection' }).click()
    await form.getByText(/^Connected/).waitFor()
    await form.getByRole('button', { name: 'Save and use' }).click()
    await form.getByText('Saved.').waitFor()
    if (process.env.PICTURE) await page.screenshot({ path: process.env.PICTURE })
    await page.keyboard.press('Escape')
    await page.keyboard.press('Alt+a')
    await page.getByLabel('Message to the AI').fill('Hi')
    await page.locator('.assistant').getByRole('button', { name: 'Ask', exact: true }).click()
    await page.locator('.assistant .md', { hasText: 'Hello from the stand-in.' }).waitFor()
    await page.getByRole('button', { name: 'Close chat' }).click()
  },
  async 'lets Claude Code work in the folder, after it has asked'() {
    if (process.platform === 'win32') return
    await page.keyboard.press('Alt+a')
    const chat = page.locator('.assistant')
    await chat.getByRole('button', { name: 'New chat' }).click()
    const picture = async (of, name) => { if (process.env.PICTURE) await of.screenshot({ path: `${process.env.PICTURE}.${name}.png` }) }
    // The question belongs to the program. The page has no way to answer it.
    const asks = title => until(title, async () => { for (const p of browser.contexts()[0].pages()) if (p.url().endsWith('ask.html') && await p.getByRole('heading', { name: title }).count()) return p })
    const ask = async text => {
      await page.getByLabel('Message to the AI').fill(text)
      await chat.getByRole('button', { name: 'Ask', exact: true }).click()
    }
    await chat.getByLabel('What Claude Code may do').selectOption('ask')
    await picture(page, 'full')
    await ask('Write a file')
    const first = await asks('Claude Code wants to write “By Claude.md”')
    await first.getByText('MADEBYCLAUDE').waitFor()
    await picture(first, 'write')
    // It is within the chat, and not in a window of its own.
    const place = await chat.locator('.program-asks').boundingBox()
    const size = await until('The place in the chat', async () => { const s = await first.evaluate(() => [innerWidth, innerHeight]); return Math.abs(s[0] - place.width) < 2 && s })
    if (Math.abs(size[1] - (await chat.locator('.program-asks').boundingBox()).height) > 2) throw new Error('It does not fill its place')
    // Somebody who is typing must not allow anything.
    await first.keyboard.press('Enter')
    await sleep(700)
    if (existsSync(join(notes, 'By Claude.md'))) throw new Error('Enter allowed it')
    await first.getByRole('button', { name: 'Allow', exact: true }).click()
    const second = await asks('Claude Code wants to run a command')
    // It waits while the chat is closed, and is there again afterwards.
    await page.getByRole('button', { name: 'Close chat' }).click()
    await sleep(500)
    await page.keyboard.press('Alt+a')
    await chat.locator('.program-asks').waitFor()
    await picture(page, 'place')
    same(disk('By Claude.md'), 'MADEBYCLAUDE', 'the file')
    await second.getByText('echo not this').waitFor()
    await picture(second, 'command')
    await second.getByRole('button', { name: 'Don’t allow' }).click()
    await chat.getByText('Hello from the stand-in.').waitFor()
    await chat.locator('.step', { hasText: 'Did not work or was not allowed:' }).locator('code', { hasText: 'echo not this' }).waitFor()
    await picture(page, 'steps')
    // The auto mode is asked about once.
    await chat.getByRole('button', { name: 'New chat' }).click()
    await chat.getByLabel('What Claude Code may do').selectOption('auto')
    // It has the colors of the theme, and nothing is left empty below the buttons.
    const theme = { bg: '#1e1e2e', side: '#181825', raised: '#313244', line: '#45475a', edge: '#7f849c', text: '#cdd6f4', muted: '#bac2de', accent: '#89b4fa', 'on-accent': '#11111b' }
    await page.evaluate(theme => { const root = document.documentElement; root.dataset.theme = 'dark'; for (const [k, v] of Object.entries(theme)) root.style.setProperty('--' + k, v) }, theme)
    await ask('Again')
    const third = await asks('Turn on the auto mode for this chat?')
    same(await third.evaluate(() => [getComputedStyle(document.body).backgroundColor, getComputedStyle(document.body).color, document.fonts.check('1em Topaz')]), ['rgb(30, 30, 46)', 'rgb(205, 214, 244)', true], 'the look of the question')
    await until('The right height', () => third.evaluate(() => Math.abs(innerHeight - 2 - document.querySelector('main').getBoundingClientRect().height) < 2))
    await picture(page, 'auto-place')
    await picture(third, 'auto')
    await third.getByRole('button', { name: 'Turn on' }).click()
    await chat.getByText('Hello from the stand-in.').waitFor()
    await chat.locator('.step', { hasText: 'Ran:' }).locator('code', { hasText: 'echo not this' }).waitFor()
    if (!readdirSync(join(dir, 'data/topaz/before-claude')).length) throw new Error('The notes were not copied')
    // With the chat closed, nobody could see the question there. So it has a window.
    await chat.getByRole('button', { name: 'New chat' }).click()
    await chat.getByLabel('What Claude Code may do').selectOption('ask')
    await ask('Later')
    await page.getByRole('button', { name: 'Close chat' }).click()
    const fourth = await asks('Claude Code wants to write “By Claude.md”')
    await until('The window', () => fourth.evaluate(() => !('inside' in document.documentElement.dataset) && innerWidth >= 360 && innerHeight >= 180))
    await fourth.getByRole('button', { name: 'Don’t allow' }).click()
    await (await asks('Claude Code wants to run a command')).getByRole('button', { name: 'Don’t allow' }).click()
    await page.keyboard.press('Alt+a')
    await chat.getByText('Hello from the stand-in.').waitFor()
    // It is among the notes at once.
    await page.getByRole('button', { name: 'Close chat' }).click()
    await until('The new note', async () => (await call('GET', '/api/tree')).body.some(e => e.path === 'By Claude.md'))
    rmSync(join(notes, 'By Claude.md'))
  },
  async 'reminders need no push service, and sharing is not offered'() {
    same((await call('GET', '/api/reminders')).body, { publicKey: '', devices: 1, on: true }, 'the state')
    same((await call('POST', '/api/reminders/test', { tag: 'test', title: 'Topaz', body: 'made-up', url: '#learn' })).status, 200, 'a test')
    same(await page.getByText('Share by link').count(), 0, 'sharing')
  },
  async 'the page cannot reach the computer, and others cannot reach the notes'() {
    same(await page.evaluate(() => [typeof require, typeof process, Object.keys(window.topazDesktop).sort().join()]), ['undefined', 'undefined', 'chooseFolder,focusQuestion,folder,onQuestion,openFolder,placeQuestion,setZoom,zoom'], 'the page')
    const origin = new URL(page.url()).origin
    same((await fetch(origin + '/api/tree')).status, 401, 'without the login')
    const before = page.url()
    await page.evaluate(() => { location.href = 'file:///' })
    await sleep(500)
    same(page.url(), before, 'leaving Topaz')
  },
  async 'starting it twice shows the same window'() {
    const second = spawn(program, [...extra], { env: { ...process.env, TOPAZ_DESKTOP_TEST: dir }, stdio: 'ignore' })
    await until('The end of the second one', () => second.exitCode !== null)
    if (ended()) throw new Error('the first one ended')
  },
  async 'draws everything smaller when asked'() {
    const wide = () => page.evaluate(() => innerWidth)
    const before = await wide()
    await page.evaluate(() => window.topazDesktop.setZoom(0.8))
    await until('The smaller size', async () => await wide() > before * 1.2)
  },
  async 'the last words are saved when the window is closed'() {
    const editor = page.locator('.cm-content').first()
    await editor.click()
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
    await page.keyboard.type('last words')
    await close()
    if (!disk('Other/From outside.md').includes('last words')) throw new Error('they are not in the file')
  },
  async 'everything is still there after another start'() {
    await open()
    same((await call('GET', '/api/session')).body.state, 'ready', 'the login')
    same(await page.evaluate(() => Math.round(window.topazDesktop.zoom() * 100)), 80, 'the size after another start')
    same((await call('GET', '/api/tree')).body.filter(e => e.type === 'file' && !e.path.includes('conflict')).map(e => e.path).sort(), ['Other/From outside.md', 'School/Käse & Co.md'], 'the notes')
    await close()
  },
  async 'does not start on another port, because changes could wait under the first one'() {
    const { port } = JSON.parse(readFileSync(join(dir, 'data/desktop.json'), 'utf8'))
    const other = createServer().listen(port, '127.0.0.1')
    await new Promise(r => other.once('listening', r))
    launch()
    // It shows a window with the reason, and waits.
    await until('The message', () => readFileSync(join(dir, 'error.txt'), 'utf8').includes(`port ${port}`))
    child.kill('SIGKILL')
    other.close()
    await until('The end', ended)
  },
}
let failed = false
for (const [name, run] of Object.entries(steps)) {
  try { await run(); console.log('ok  ' + name) } catch (e) {
    failed = true
    console.log(`FAILED  ${name}\n${e.stack}\n--- the program said:\n${log.slice(-4000)}`)
    await page?.screenshot({ path: 'failed.png' }).catch(() => {})
    break
  }
}
if (child && !ended()) { child.kill('SIGKILL'); await until('The end', ended).catch(() => {}) }
await browser?.close().catch(() => {})
rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
console.log(failed ? 'Not good' : 'All good')
process.exit(failed ? 1 : 0)
