// Runs the finished page of the app (www) in a browser, as Android would. Only the part written in Java is made up here, with the files of this computer.
// node android/test/app.mjs [folder for pictures]
import assert from 'node:assert/strict'
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'
import { javaDisk } from './javaDisk.ts'

const www = import.meta.dirname + '/../www'
const shots = process.argv[2]
const dir = mkdtempSync(join(tmpdir(), 'topaz-android-'))
const notes = join(dir, 'notes')
mkdirSync(notes)
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.webmanifest': 'application/json' }
const web = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  const file = join(www, path === '/' ? 'index.html' : path)
  if (!file.startsWith(join(www)) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end(); return }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' })
  createReadStream(file).pipe(res)
})
await new Promise(done => web.listen(0, '127.0.0.1', done))
const address = `http://localhost:${web.address().port}`

// ---- What FilesPlugin.java does ----
const java = javaDisk(notes)
const disk = java.disk
const saved = []
const opened = []
let slow = null
let folder = null
const at = path => join(notes, path)
const calls = {
  stat: o => disk.stat(o.path),
  list: async o => ({ entries: await disk.list(o.path) }),
  read: async o => ({ data: Buffer.from(await disk.read(o.path, o.from, o.length)).toString('base64') }),
  append: o => disk.append(o.path, Buffer.from(o.data, 'base64'), o.create),
  sync: o => disk.sync(o.path),
  rename: async o => { await slow; return disk.rename(o.from, o.to) },
  unlink: o => disk.unlink(o.path), mkdir: o => disk.mkdir(o.path), rmdir: o => disk.rmdir(o.path),
  saveAs: o => { saved.push({ ...o, data: [], ok: null }); return { id: saved.length - 1 } },
  saveMore: o => { saved[o.id].data.push(Buffer.from(o.data, 'base64')) },
  saveEnd: o => { saved[o.id].ok = o.ok },
  open: o => { opened.push(o.path) },
  folder: () => folder ?? {}, chooseFolder: () => (folder = { name: 'Copies', ok: true }), forgetFolder: () => { folder = null },
  copyNew: o => { saved.push({ ...o, copy: true, data: [], ok: null }); return { id: saved.length - 1, place: String(saved.length - 1) } },
  copySize: o => ({ size: Buffer.concat(saved[o.place].data).length }),
  copyDelete: o => { saved[o.place].copy = false },
}
async function onNative(message) {
  const { callbackId, pluginId, methodName, options } = JSON.parse(message)
  try { return JSON.stringify({ callbackId, pluginId, methodName, success: true, data: await calls[methodName](options) ?? {} }) } catch (e) {
    return JSON.stringify({ callbackId, pluginId, methodName, success: false, error: { message: e.message, code: e.code } })
  }
}
const bridge = readFileSync(join(createRequire(import.meta.url).resolve('@capacitor/android/package.json'), '../capacitor/src/main/assets/native-bridge.js'), 'utf8')
const before = `window.androidBridge = { postMessage: m => void window.toJava(m).then(data => window.androidBridge.onmessage({ data })) };
window.Capacitor = { PluginHeaders: [{ name: 'Files', methods: ${JSON.stringify(Object.keys(calls).map(name => ({ name, rtype: 'promise' })))} }] };\n${bridge}`

// ---- The device ----
const errors = []
const outside = []
async function start({ size = { width: 820, height: 1180 }, locale = 'en-GB' } = {}) {
  const context = await chromium.launchPersistentContext(join(dir, 'browser'), { viewport: size, hasTouch: true, locale })
  await context.exposeFunction('toJava', onNative)
  await context.addInitScript({ content: `if (window === top) { ${before} }` })
  await context.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.protocol.startsWith('http') && url.origin !== address) { outside.push(url.href); return route.abort() }
    if (url.pathname === '/api/attachment') {
      const a = await java.attachment(url.searchParams.get('path'), route.request().headers().range)
      return route.fulfill({ status: a.status, headers: a.headers, contentType: a.type, body: Buffer.from(a.body, 'base64') })
    }
    if (url.pathname.startsWith('/api/')) outside.push(url.href)
    return route.continue()
  })
  const page = context.pages()[0] ?? await context.newPage()
  page.setDefaultTimeout(10_000)
  page.on('pageerror', e => errors.push(String(e)))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text() + ' ' + m.location().url) })
  await page.goto(address)
  await page.locator('nav').first().waitFor({ timeout: 15_000 }).catch(e => { throw new Error('The app did not start: ' + errors.join('\n'), { cause: e }) })
  return { context, page }
}
const until = async (what, test, ms = 15_000) => {
  for (const end = Date.now() + ms; ;) {
    if (await test()) return
    if (Date.now() > end) throw new Error('Never happened: ' + what)
    await new Promise(done => setTimeout(done, 50))
  }
}
const files = (path = '') => readdirSync(at(path), { withFileTypes: true }).flatMap(e => (e.isDirectory() ? files(join(path, e.name)) : [join(path, e.name)]))
const textOf = path => (existsSync(at(path)) ? readFileSync(at(path), 'utf8') : '')
const picture = async (page, name) => { if (shots) { mkdirSync(shots, { recursive: true }); await page.screenshot({ path: join(shots, name + '.png') }) } }
let steps = 0
const step = async (name, fn) => { await fn(); steps++; console.log('ok   ' + name) }

let { context, page } = await start()
const ask = (method, path, body) => page.evaluate(async ([method, path, body]) => { const r = await fetch('/api' + path, { method, ...(body && { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }) }); return { status: r.status, body: await r.json().catch(() => null) } }, [method, path, body])
try {
  await step('starts without a login and without a form', async () => {
    const { body } = await ask('GET', '/session')
    assert.equal(body.state, 'ready')
    assert.ok(body.vault)
    await picture(page, '1-start')
    const welcome = page.locator('.welcome')
    await welcome.getByRole('button', { name: /^Everything/ }).click()
    assert.equal(await welcome.getByText('Calendar', { exact: true }).count(), 0)
    await picture(page, '1-tips')
    // There are no notes yet, so the example is offered. The steps below want to be alone with their files.
    const example = welcome.getByRole('checkbox', { name: /^Add an example/ })
    await until('the example is chosen', () => example.isChecked())
    await example.uncheck()
    await welcome.getByRole('button', { name: 'Let’s go' }).click()
  })
  await step('writes a note into a real file', async () => {
    await page.getByRole('button', { name: /^New note/ }).first().click()
    await page.getByLabel('Name', { exact: true }).fill('School/Physics')
    await page.getByRole('button', { name: 'Create', exact: true }).click()
    await page.locator('.cm-content').first().waitFor()
    await page.locator('.cm-content').first().click()
    await page.keyboard.type('Water boils at 100 degrees. Zürich.')
    await until('the note is a file', () => files().some(f => f.endsWith('.md') && textOf(f).includes('Zürich.')))
    assert.deepEqual(files().filter(f => f.endsWith('.tmp')), [])
    await picture(page, '2-note')
  })
  const note = 'School/Physics.md'
  await step('takes writing with a pen, and shows it in the note', async () => {
    await page.getByRole('button', { name: 'Write by hand' }).first().click()
    const r = await page.locator('.drawing-stage > svg').boundingBox()
    await page.mouse.move(r.x + 60, r.y + 60)
    await page.mouse.down()
    await page.mouse.move(r.x + 200, r.y + 120, { steps: 5 })
    await page.mouse.up()
    await picture(page, '3-pen')
    await page.getByRole('button', { name: 'Save and close' }).click()
    await until('the drawing is a file', () => files().some(f => f.endsWith('.svg')))
    const img = page.locator('.cm-content .md-media img').first()
    await img.waitFor()
    await until('the drawing is visible', () => img.evaluate(i => i.complete && i.naturalWidth > 0))
    await until('the note has the drawing', () => /!\[\[Drawing/.test(textOf(note)))
  })
  await step('takes files, also large ones', async () => {
    const buffer = Buffer.concat([readFileSync(join(www, 'app-512.png')), Buffer.alloc(3_000_000, 7)])
    await page.getByLabel('Files to insert').setInputFiles({ name: 'leaf.png', mimeType: 'image/png', buffer })
    await until('the file is there', () => files().some(f => /leaf.*\.png$/.test(f) && readFileSync(at(f)).equals(buffer)))
  })
  await step('keeps what was written when the app is stopped at the worst moment', async () => {
    // The device takes long to finish the file, and then the app is gone.
    let go
    slow = new Promise(done => { go = done })
    // Not in the middle of the note, where the drawing is.
    await page.locator('.cm-line', { hasText: 'Water boils' }).click()
    await page.keyboard.press('Control+End')
    await page.keyboard.type('\nThe last words.')
    await until('the page has the last words', async () => (await page.locator('.cm-content').first().innerText()).includes('The last words.'))
    await page.waitForTimeout(2500)
    assert.doesNotMatch(textOf(note), /last words/)
    await context.close()
    slow = null
    go()
    await new Promise(done => setTimeout(done, 300))
    assert.match(textOf(note), /Water boils/)
    ;({ context, page } = await start())
    await page.getByText('Physics', { exact: true }).first().waitFor()
    await until('the last words are in the file', () => /Zürich\.[^]*The last words\./.test(textOf(note)))
    assert.equal(textOf(note).match(/last words/g).length, 1)
    // No second version of the note.
    assert.deepEqual(files().filter(f => f.endsWith('.md')), [note])
  })
  await step('sees a file that another app has written', async () => {
    writeFileSync(at('From outside.md'), '# From outside\n\nHello\n\n#flashcards\n\nCapital of France?::Paris\n')
    await ask('GET', '/session')
    await page.reload()
    await page.getByText('From outside', { exact: true }).first().waitFor({ timeout: 20_000 })
  })
  await step('learns flashcards and remembers it', async () => {
    await page.getByRole('button', { name: /^Flashcards/ }).first().click()
    await page.waitForTimeout(500)
    await picture(page, '4-cards')
    await page.locator('main').getByRole('button', { name: /flashcards/ }).first().click()
    await page.getByRole('button', { name: 'Show answer' }).click()
    await page.getByText('Paris').first().waitFor()
    await page.getByRole('button', { name: /^Good/ }).click()
    await until('the note knows when it is due again', () => /<!--SR:!20/.test(textOf('From outside.md')))
  })
  await step('takes flashcards from a table, and writes them into one', async () => {
    await page.goto(address + '/#cards')
    await page.getByRole('button', { name: 'Import and export…' }).click()
    await page.getByRole('menuitem', { name: 'Import a table…' }).click()
    await page.getByLabel('Cards as text').fill('Question;Answer\nCell;smallest unit of life\nHull;keeps it together')
    await page.getByLabel('Name of the deck').fill('Biology')
    await picture(page, 'table-import')
    await page.getByRole('button', { name: 'Import', exact: true }).click()
    await until('the cards are in a note', () => /Cell::smallest unit of life\n\nHull::keeps it together/.test(textOf('Flashcards/Biology.md')))
    await page.getByRole('button', { name: 'Import and export…' }).click()
    await page.getByRole('menuitem', { name: 'Export as a table…' }).click()
    await page.getByRole('dialog').getByLabel('Deck').selectOption('flashcards/Biology')
    await picture(page, 'table-export')
    await page.getByRole('button', { name: 'Export 2 cards' }).click()
    await until('the table is saved', () => saved.at(-1)?.name === 'Biology.csv' && saved.at(-1).ok)
    assert.equal(Buffer.concat(saved.at(-1).data).toString(), '\uFEFFCell,smallest unit of life\r\nHull,keeps it together\r\n')
  })
  await step('says what the app cannot do yet', async () => {
    assert.equal(await page.getByRole('button', { name: 'Ask AI' }).count(), 0)
    await page.goto(address + '/#home')
    await page.getByRole('button', { name: 'Settings' }).first().click()
    await page.getByRole('button', { name: 'Sync', exact: true }).click()
    await page.getByText('The notes are only in this app.').waitFor()
    assert.equal(await page.getByRole('button', { name: 'Copy now' }).count(), 0)
    await picture(page, '5-sync')
    await page.getByRole('button', { name: 'AI', exact: true }).click()
    await page.getByText('This is a first test version').waitFor()
    await page.keyboard.press('Escape')
  })
  await step('is refused if a file is not there', async () => { assert.equal((await ask('POST', '/read', { paths: ['nothing.md'] })).body[0].status, 404) })
  await step('works with nothing left waiting and no request going out', () => { assert.deepEqual(outside, []) })
  await step('saves the notes as a ZIP file where the user wants', async () => {
    await page.evaluate(() => { const a = document.createElement('a'); a.href = '/api/export'; a.download = ''; a.click() })
    await until('the ZIP file is saved', () => /\.zip$/.test(saved.at(-1)?.name) && saved.at(-1).ok)
    const zip = Buffer.concat(saved.at(-1).data)
    assert.equal(zip.subarray(0, 2).toString(), 'PK')
    assert.ok(zip.includes('From outside.md'))
  })
  await step('puts a copy into a folder of the user, and brings notes back from it', async () => {
    const copies = () => saved.filter(s => s.copy && s.ok)
    const settings = async () => {
      await page.goto(address + '/#home')
      await page.getByRole('button', { name: 'Settings' }).first().click()
      await page.getByRole('button', { name: 'Sync', exact: true }).click()
    }
    await settings()
    await page.getByRole('button', { name: 'Choose a folder…' }).click()
    await page.getByText('The copy is written.').waitFor()
    assert.equal(copies().length, 1)
    assert.match(copies()[0].name, /^Topaz \d{4}-\d\d-\d\d \d\d\.\d\d\.zip$/)
    await picture(page, '5-copies')
    const zip = Buffer.concat(copies()[0].data)
    const before = textOf('From outside.md')
    // A day later it does so by itself, if something has changed.
    await page.keyboard.press('Escape')
    rmSync(at('From outside.md'))
    await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('topaz-copies')); s.copies[0].at -= 86_400_000; localStorage.setItem('topaz-copies', JSON.stringify(s)) })
    await page.reload()
    await until('the next copy', () => copies().length === 2, 20_000)
    assert.ok(!Buffer.concat(copies()[1].data).includes('From outside.md'))
    // What was lost comes back, and what is there stays as it is.
    const others = files().filter(f => f !== 'From outside.md').map(f => [f, readFileSync(at(f)).toString('base64')])
    await settings()
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Bring back from ZIP…' }).click()
    await (await chooser).setFiles({ name: 'copy.zip', mimeType: 'application/zip', buffer: zip })
    await until('the note is back', () => textOf('From outside.md') === before && before !== '')
    for (const [f, data] of others) assert.equal(readFileSync(at(f)).toString('base64'), data, f)
    // The folder is gone, for example with its card.
    folder = { name: 'Copies', ok: false }
    await settings()
    await page.getByText('Topaz can no longer write into the folder “Copies”. Choose it again.').waitFor()
    await page.getByRole('button', { name: 'No more copies' }).click()
    await page.getByText('The notes are only in this app.').waitFor()
    assert.equal(folder, null)
    await page.keyboard.press('Escape')
  })
  await step('saves a folder as a Word file, and offers no PDF, which an app cannot print', async () => {
    await page.locator('aside button.folder', { hasText: 'School' }).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Export as one document…' }).click()
    const dialog = page.getByRole('dialog', { name: 'Export as one document' })
    await dialog.getByRole('button', { name: 'Word file' }).waitFor()
    assert.equal(await dialog.getByRole('button', { name: 'PDF file' }).count(), 0)
    await picture(page, 'book')
    await dialog.getByRole('button', { name: 'Word file' }).click()
    await until('the Word file is saved', () => saved.at(-1)?.name === 'School.docx' && saved.at(-1).ok)
    const file = Buffer.concat(saved.at(-1).data)
    assert.equal(file.subarray(0, 2).toString(), 'PK')
    assert.ok(file.includes('word/document.xml'))
  })
  await step('keeps events without any account', async () => {
    await page.goto(address + '/#calendar')
    await page.getByText('“New event” writes something into your calendar.', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'New event' }).click()
    const dialog = page.locator('.event-dialog')
    await dialog.getByLabel('Title').fill('Dentist')
    // There is nothing to choose.
    assert.equal(await dialog.getByLabel('Calendar').count(), 0)
    await picture(page, '4-event')
    await dialog.getByRole('button', { name: 'Save' }).click()
    const event = page.locator('.agenda .events button', { hasText: 'Dentist' })
    await event.waitFor()
    await until('the event is in a file', () => /SUMMARY:Dentist/.test(textOf('Topaz-Calendar.ics')))
    await page.reload()
    await event.waitFor()
    await picture(page, '4-calendar')
  })
  await step('offers in the simple mode only what the app can do', async () => {
    await ask('PATCH', '/preferences', { simple: true, welcome: true })
    await page.goto(address + '/#/' + note)
    await page.reload()
    const welcome = page.locator('.welcome')
    await welcome.getByRole('button', { name: /^Simple/ }).click()
    assert.equal(await welcome.getByText('Calendar', { exact: true }).count(), 0)
    await picture(page, '5-simple-tips')
    await welcome.getByRole('button', { name: 'Let’s go' }).click()
    await page.getByLabel('Note menu').click()
    assert.deepEqual(await page.locator('.menu-items button').allTextContents(), ['Rename or move', 'Delete'])
    await page.keyboard.press('Escape')
    await page.locator('.cm-line').first().click()
    await page.locator('.simple-bar').getByRole('button', { name: 'Create flashcard' }).click()
    const card = page.getByRole('dialog', { name: 'Create flashcard' })
    await card.getByLabel('Question').fill('Who boils?')
    await card.getByLabel('Answer').fill('Water')
    await card.getByRole('button', { name: 'Create', exact: true }).click()
    await until('the card is in the file', () => files().some(f => f.endsWith('.md') && textOf(f).includes('Who boils?::Water')))
    await picture(page, '5-simple')
    await ask('PATCH', '/preferences', { simple: false })
  })
  await step('looks right on a phone, in German', async () => {
    await context.close()
    ;({ context, page } = await start({ size: { width: 390, height: 844 }, locale: 'de-CH' }))
    await picture(page, '6-phone')
    // The clock and the bar at the bottom lie above the page.
    const cdp = await context.newCDPSession(page)
    // A long press opens the menu of a folder, and it stays when the finger is lifted.
    await page.goto(address + '/#home')
    await page.getByRole('button', { name: 'Notizen', exact: true }).click()
    const folderRow = page.locator('aside button.folder', { hasText: 'School' })
    await folderRow.waitFor()
    await page.waitForTimeout(400)
    const row = await folderRow.boundingBox()
    const finger = { x: row.x + 60, y: row.y + row.height / 2 }
    const menu = page.getByRole('menu')
    const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
    // Android asks for the menu while the finger is still down. A browser on a computer does not.
    const press = async () => {
      await touch('touchStart', [finger])
      await page.waitForTimeout(700)
      if (!await menu.isVisible()) await folderRow.evaluate((el, { x, y }) => el.dispatchEvent(new PointerEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerType: 'touch' })), finger)
      await menu.waitFor()
    }
    await press()
    await page.waitForTimeout(200)
    await touch('touchEnd', [])
    await page.waitForTimeout(400)
    assert.ok(await menu.isVisible(), 'the menu stays when the finger is lifted')
    // A tap beside it closes it, and a tap on an entry works.
    await page.touchscreen.tap(25, 480)
    await menu.waitFor({ state: 'detached' })
    await press()
    await touch('touchEnd', [])
    await menu.getByRole('menuitem').first().tap()
    await menu.waitFor({ state: 'detached' })
    await page.keyboard.press('Escape')
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 40, bottom: 20 } })
    await page.goto(address + '/#home')
    await page.reload()
    await page.getByRole('button', { name: 'Notizen', exact: true }).click()
    await page.getByRole('button', { name: 'Einstellungen' }).first().click()
    await page.getByRole('button', { name: 'Synchronisation', exact: true }).click()
    const heading = page.locator('.settings-body h2')
    await heading.waitFor()
    assert.ok((await heading.boundingBox()).y >= 40, 'the title is below the clock')
    assert.equal(await page.getByText('Nächtliche Sicherung').count(), 0)
    await page.getByRole('button', { name: 'Ordner wählen…' }).waitFor()
    await page.waitForTimeout(300)
    await picture(page, '6-phone-sync')
    await page.keyboard.press('Escape')
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: {} })
    await page.goto(address + '/#cards')
    await page.getByRole('button', { name: 'Import und Export…' }).click()
    await page.getByRole('menuitem', { name: 'Tabelle importieren…' }).click()
    await page.getByLabel('Karten als Text').fill('Zelle;kleinste Einheit\nKern;enthält die DNA')
    await page.waitForTimeout(400)
    await picture(page, '7-phone-table')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  })
} finally {
  await picture(page, 'last')
  await context.close().catch(() => {})
  web.close()
  java.stop()
  rmSync(dir, { recursive: true, force: true })
  if (errors.length) console.log('Errors in the page:\n' + [...new Set(errors)].join('\n'))
}
assert.deepEqual(errors, [])
console.log(`All good: ${steps} steps`)
