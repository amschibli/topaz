/**
 * Topaz as a program for Windows, macOS and Linux. It is the same server and the same page as everywhere else:
 * the server only listens on this computer, and the window logs in by itself.
 */
import { app, BrowserWindow, dialog, ipcMain, Menu, Notification, screen, session, shell, systemPreferences, WebContentsView, type MenuItemConstructorOptions, type WebContents } from 'electron'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { buildApp, COOKIE } from '../server/src/app.ts'
import type { Approve } from '../server/src/fullMode.ts'
import type { Notice } from '../server/src/reminders.ts'
import { folderProblem } from './folder.ts'

const WEBSITE = 'https://topaz-notes.app'
const REPO = 'https://github.com/amschibli/topaz'
const USER = 'Topaz'
const FIRST_PORT = 18100

/** The check of the finished program uses made-up notes in a folder of its own. */
const testDir = process.env.TOPAZ_DESKTOP_TEST
if (testDir) app.setPath('userData', join(testDir, 'data'))
const dataDir = app.getPath('userData')

/** Electron only knows the language once it is ready. */
const say = (en: string, de: string) => (app.getLocale().startsWith('de') ? de : en)

if (!app.requestSingleInstanceLock()) app.quit()
else {
  // Reading aloud on Linux.
  app.commandLine.appendSwitch('enable-speech-dispatcher')
  app.setAppUserModelId('app.topaz_notes.desktop')
  app.whenReady().then(start).catch(e => {
    console.error(e)
    if (testDir) writeFileSync(join(testDir, 'error.txt'), String(e))
    dialog.showErrorBox(say('Topaz could not start', 'Topaz konnte nicht starten'), e instanceof Error ? e.message : String(e))
    app.exit(1)
  })
}

async function start() {
  let picked: string | null = null
  let window: BrowserWindow | null = null
  const folder = (): string => picked ?? store.localFolder(user.id) ?? join(testDir ?? app.getPath('documents'), 'Topaz')

  const { app: server, store } = await buildApp({
    dataDir: join(dataDir, 'topaz'),
    // Browsers treat 127.0.0.1 as safe, but there is no HTTPS.
    secureCookie: false,
    webDir: app.isPackaged ? join(process.resourcesPath, 'web') : join(import.meta.dirname, '../../web/dist'),
    backup: { keep: 3 },
    claudeCode: { user: USER, path: process.env.TOPAZ_CLAUDE_CODE_PATH || undefined },
    localFolder: () => { mkdirSync(folder(), { recursive: true }); return folder() },
    notify,
    approve,
  })
  type Rect = { x: number; y: number; width: number; height: number }
  /** Puts the open question where the page has kept a place for it. */
  let placeQuestion: ((r: Rect | null) => void) | null = null
  let focusQuestion: (() => void) | null = null
  // It belongs to the program and not to the page, also where it is shown within the chat. So nothing in a note can press its buttons.
  async function approve({ kind, text, path, edit, about }: Parameters<Approve>[0], signal: AbortSignal): ReturnType<Approve> {
    // The page only says whether it is dark. If it said the colours, it could make a text invisible.
    const looks = window?.webContents.executeJavaScript('getComputedStyle(document.documentElement).colorScheme === "dark" || (getComputedStyle(document.documentElement).colorScheme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches)').catch(() => false)
    const dark = await Promise.race([looks, new Promise(done => setTimeout(done, 500))]) === true
    if (signal.aborted) return 'no'
    const command = kind === 'command', auto = kind === 'auto'
    const question = {
      dark, lang: say('en', 'de'), text, edit,
      title: auto ? say('Turn on the auto mode for this chat?', 'Auto-Modus für diesen Chat einschalten?') : command ? say('Claude Code wants to run a command', 'Claude Code möchte einen Befehl ausführen')
        : edit ? say(`Claude Code wants to change “${path}”`, `Claude Code möchte «${path}» ändern`) : say(`Claude Code wants to write “${path}”`, `Claude Code möchte «${path}» schreiben`),
      'about-label': about ? say('What Claude says it is for', 'Wofür, laut Claude') : '',
      'about-text': auto ? say('Claude Code then changes files and runs commands without asking you. It checks them itself and stops what looks risky, but it can be wrong.', 'Claude Code ändert dann Dateien und führt Befehle aus, ohne dich zu fragen. Es prüft sie selbst und stoppt, was riskant aussieht. Dabei kann es sich irren.') : about,
      note: auto ? say('Commands can also reach files outside of your notes. Topaz copies your notes before the first command, but not other files.', 'Befehle können auch Dateien ausserhalb deiner Notizen erreichen. Topaz kopiert vor dem ersten Befehl deine Notizen, aber keine anderen Dateien.')
        : command ? say('A command can also change files outside of your notes. Only allow it if you understand it.', 'Ein Befehl kann auch Dateien ausserhalb deiner Notizen ändern. Erlaube ihn nur, wenn du ihn verstehst.') : '',
      'files-label': kind === 'write' ? say('Allow all changes to files for this question', 'Für diese Frage alle Änderungen an Dateien erlauben') : '',
      more: say('There is more below. Scroll to see all of it.', 'Es geht weiter unten weiter. Scrolle, um alles zu sehen.'),
      no: auto ? say('No, ask me', 'Nein, frag mich') : say('Don’t allow', 'Nicht erlauben'), yes: auto ? say('Turn on', 'Einschalten') : say('Allow', 'Erlauben'),
    }
    type Answer = 'once' | 'files' | 'no'
    const webPreferences = { preload: join(import.meta.dirname, 'ask.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false }
    const show = (contents: WebContents, inside: boolean, onHeight: (h: number) => void) => new Promise<Answer>((done, fail) => {
      contents.ipc.handle('question', () => ({ ...question, inside }))
      contents.ipc.on('height', (_e, h: unknown) => { if (typeof h === 'number' && Number.isFinite(h)) onHeight(h) })
      contents.ipc.on('answer', (_e, a: unknown) => done(a === 'once' || (a === 'files' && kind === 'write') ? a : 'no'))
      contents.loadFile(join(import.meta.dirname, 'ask.html')).catch(fail)
    })
    /** Null if the chat cannot be seen. */
    const inChat = async (window: BrowserWindow): Promise<Answer | null> => {
      const view = new WebContentsView({ webPreferences }), page = window.webContents
      view.setBackgroundColor(dark ? '#1b1e20' : '#ffffff')
      view.setBorderRadius(12)
      view.setVisible(false)
      window.contentView.addChildView(view)
      let end = () => {}
      try {
        const placed = new Promise<boolean>(done => {
          let last = ''
          placeQuestion = r => {
            // The page may be zoomed.
            const zoom = Math.min(2, Math.max(0.5, page.getZoomFactor())), [w = 0, h = 0] = window.getContentSize()
            const at = r && { x: Math.round(r.x * zoom), y: Math.round(r.y * zoom), width: Math.round(r.width * zoom), height: Math.round(r.height * zoom) }
            // Never so small, or so far outside, that somebody could not see what they allow.
            const seen = !!at && !!r && r.width >= 240 && r.height >= 120 && at.width >= 240 && at.height >= 120 && at.x >= 0 && at.y >= 0 && at.x + at.width <= w + 1 && at.y + at.height <= h + 1
            if (at && seen) {
              view.webContents.setZoomFactor(zoom)
              view.setBounds(at)
              done(true)
            }
            view.setVisible(seen)
            const now = JSON.stringify([seen, at?.x, at?.y, at?.width, at?.height, zoom])
            if (now !== last) view.webContents.send('moved')
            last = now
          }
        })
        focusQuestion = () => view.webContents.focus()
        page.send('asks', 220)
        if (!await Promise.race([placed, new Promise<boolean>(done => setTimeout(() => done(false), 1200))])) return null
        return await Promise.race([
          show(view.webContents, true, h => page.send('asks', Math.max(140, Math.min(h, 2000)))),
          new Promise<Answer>(done => { end = () => done('no'); signal.addEventListener('abort', end); window.on('closed', end) }),
        ])
      } finally {
        placeQuestion = focusQuestion = null
        signal.removeEventListener('abort', end)
        if (!window.isDestroyed()) {
          window.removeListener('closed', end)
          page.send('asks', null)
          window.contentView.removeChildView(view)
          page.focus()
        }
        view.webContents.close()
      }
    }
    const answer = window && window.isVisible() && !window.isMinimized() ? await inChat(window) : null
    if (answer || signal.aborted || !window || window.isDestroyed()) return answer ?? 'no'

    // The chat is closed or another one is open.
    const area = (window ? screen.getDisplayMatching(window.getBounds()) : screen.getPrimaryDisplay()).workArea
    const width = Math.max(360, Math.min(640, area.width - 40)), most = Math.max(360, area.height * 0.8)
    const win = new BrowserWindow({
      ...(window && { parent: window, modal: true }), show: false, useContentSize: true, width, height: 300, minimizable: false, maximizable: false, fullscreenable: false,
      title: 'Topaz', autoHideMenuBar: true, backgroundColor: dark ? '#1b1e20' : '#ffffff', webPreferences,
    })
    win.removeMenu()
    win.setMinimumSize(360, 220)
    win.setContentSize(width, 300)
    const stop = () => { if (!win.isDestroyed()) win.destroy() }
    signal.addEventListener('abort', stop)
    try {
      return await Promise.race([
        new Promise<Answer>(done => win.on('closed', () => done('no'))),
        show(win.webContents, false, height => {
          if (win.isVisible()) return
          const high = Math.round(Math.min(Math.max(height, 180), most)), over = window?.getBounds() ?? area
          const x = Math.min(area.x + area.width - width, Math.max(area.x, Math.round(over.x + (over.width - width) / 2)))
          const y = Math.min(area.y + area.height - high, Math.max(area.y, Math.round(over.y + (over.height - high) / 2)))
          win.setPosition(x, y)
          win.setContentSize(width, high)
          win.show()
        }),
      ])
    } finally {
      signal.removeEventListener('abort', stop)
      stop()
    }
  }
  const user = store.firstUser() ?? await store.createUser(USER, randomBytes(32).toString('base64url'))
  let boundPort = 0
  server.addHook('onRequest', async (req, reply) => {
    if (boundPort && req.headers.host !== `127.0.0.1:${boundPort}`) return reply.code(403).send({ error: 'Not allowed' })
  })
  boundPort = await listen()
  const origin = `http://127.0.0.1:${boundPort}`

  /**
   * The browser part keeps its copy of the notes under the address. So the port must stay the same, once there is one.
   * If another program has it, starting on another port would leave changes behind that are not in the files yet.
   */
  async function listen(): Promise<number> {
    const file = join(dataDir, 'desktop.json')
    let known = 0
    if (existsSync(file)) {
      try {
        const p = Number((JSON.parse(readFileSync(file, 'utf8')) as { port?: unknown }).port)
        if (Number.isInteger(p) && p >= 1024 && p <= 65535) known = p
      } catch { /* ignore corrupted desktop.json and pick a fresh port */ }
    }
    for (let port = known || FIRST_PORT; ; port++) {
      try { await server.listen({ host: '127.0.0.1', port }) } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE' && (e as NodeJS.ErrnoException).code !== 'EACCES') throw e
        if (!known && port < FIRST_PORT + 50) continue
        throw new Error(say(`Another program is using port ${port}, which Topaz needs. Close that program or restart the computer, and then start Topaz again. Your notes are not affected.`,
          `Ein anderes Programm verwendet den Port ${port}, den Topaz braucht. Schliesse dieses Programm oder starte den Computer neu, und starte Topaz dann nochmals. Deine Notizen sind nicht betroffen.`))
      }
      if (!known) {
        writeFileSync(file + '.new', JSON.stringify({ port }))
        renameSync(file + '.new', file)
      }
      return port
    }
  }

  /** Puts the login into the window, so that nobody has to type one. */
  async function login() {
    const jar = session.defaultSession.cookies
    let token = (await jar.get({ url: origin, name: COOKIE }))[0]?.value
    if (token && store.sessionUser(token)) store.renewSession(token)
    else token = store.createSession(user.id)
    await jar.set({ url: origin, name: COOKIE, value: token, path: '/', httpOnly: true, sameSite: 'strict', expirationDate: Date.now() / 1000 + 30 * 24 * 3600 })
  }
  await login()
  setInterval(() => void login().catch(console.error), 24 * 3600_000)

  const isOwn = (url: string) => { try { return new URL(url).origin === origin } catch { return false } }
  const openOutside = (url: string) => { if (/^(?:https?:\/\/|mailto:)/i.test(url)) void shell.openExternal(url) }

  // The page may use the microphone, notifications and the clipboard. Nobody else gets anything.
  const ALLOWED = new Set(['media', 'notifications', 'clipboard-read', 'clipboard-sanitized-write', 'fullscreen', 'persistent-storage', 'speaker-selection'])
  session.defaultSession.setPermissionCheckHandler((contents, permission, from, details) =>
    contents === window?.webContents && details.isMainFrame && ALLOWED.has(permission) && isOwn(from) && details.mediaType !== 'video')
  session.defaultSession.setPermissionRequestHandler((contents, permission, answer, details) => {
    const media = 'mediaTypes' in details ? details.mediaTypes ?? [] : []
    const secOrigin = 'securityOrigin' in details && typeof details.securityOrigin === 'string' ? details.securityOrigin : details.requestingUrl
    if (contents !== window?.webContents || !details.isMainFrame || !ALLOWED.has(permission) || !isOwn(details.requestingUrl) || !isOwn(secOrigin)) return answer(false)
    if (permission === 'media' && (!media.length || !media.every(m => m === 'audio'))) return answer(false)
    if (permission === 'media' && process.platform === 'darwin') return void systemPreferences.askForMediaAccess('microphone').then(answer, () => answer(false))
    answer(true)
  })

  app.on('web-contents-created', (_event, contents) => {
    // The window always shows Topaz. Other pages open in the browser, where the user sees their address.
    contents.on('will-navigate', (event, url) => { if (!isOwn(url)) { event.preventDefault(); openOutside(url) } })
    contents.setWindowOpenHandler(({ url }) => {
      if (!isOwn(url) && !url.startsWith(`blob:${origin}/`)) { openOutside(url); return { action: 'deny' } }
      // A file of the notes, such as a PDF or a picture.
      return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, plugins: true, preload: undefined } } }
    })
    contents.on('will-attach-webview', event => event.preventDefault())
    // Without this, a right click on text shows nothing at all.
    contents.on('context-menu', (_e, p) => {
      const items: MenuItemConstructorOptions[] = [
        ...p.dictionarySuggestions.map(word => ({ label: word, click: () => contents.replaceMisspelling(word) })),
        ...(p.dictionarySuggestions.length ? [{ type: 'separator' as const }] : []),
        ...(p.isEditable ? [{ role: 'cut' as const, label: say('Cut', 'Ausschneiden'), enabled: p.editFlags.canCut }] : []),
        ...(p.isEditable || p.selectionText ? [{ role: 'copy' as const, label: say('Copy', 'Kopieren'), enabled: p.editFlags.canCopy }] : []),
        ...(p.isEditable ? [{ role: 'paste' as const, label: say('Paste', 'Einfügen'), enabled: p.editFlags.canPaste }] : []),
      ]
      if (items.length) Menu.buildFromTemplate(items).popup()
    })
  })

  const handle = (name: string, run: (arg: unknown) => unknown) => ipcMain.handle(name, (event, arg: unknown) => {
    if (event.senderFrame !== window?.webContents.mainFrame || !isOwn(event.senderFrame?.url ?? '')) throw new Error('Not allowed')
    return run(arg)
  })
  handle('place-question', arg => {
    const r = arg as Rect | null
    placeQuestion?.(r && [r.x, r.y, r.width, r.height].every(n => Number.isFinite(n)) ? r : null)
  })
  handle('focus-question', () => focusQuestion?.())
  const openFolder = async () => {
    const problem = await shell.openPath(store.localFolder(user.id) ?? folder())
    if (problem) dialog.showErrorBox('Topaz', problem)
  }
  handle('folder', folder)
  handle('open-folder', openFolder)
  handle('choose-folder', async () => {
    const { filePaths: [path] } = await dialog.showOpenDialog(window!, { defaultPath: folder(), properties: ['openDirectory', 'createDirectory'] })
    if (!path) return null
    const problem = folderProblem(path, homedir(), dataDir)
    if (problem) {
      await dialog.showMessageBox(window!, { type: 'warning', message: problem === 'too-much'
        ? say('Please choose a folder only for your notes. This one contains your whole home folder or drive.', 'Bitte wähle einen Ordner nur für deine Notizen. Dieser enthält deinen ganzen Benutzerordner oder das ganze Laufwerk.')
        : say('Topaz keeps its own data in this folder. Please choose another one.', 'In diesem Ordner hat Topaz seine eigenen Daten. Bitte wähle einen anderen.') })
      return null
    }
    return picked = path
  })

  function notify(r: Notice) {
    const n = new Notification({ title: r.title, body: r.body })
    // Without this, it could be cleaned up before anybody clicks on it.
    shown.add(n)
    n.on('close', () => shown.delete(n))
    n.on('failed', () => shown.delete(n))
    n.on('click', () => {
      shown.delete(n)
      show()
      void window?.webContents.executeJavaScript(`location.hash = ${JSON.stringify(r.url)}`).catch(() => {})
    })
    n.show()
  }
  const show = () => {
    if (!window) return
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
  }

  const mac = process.platform === 'darwin'
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{ role: 'appMenu' as const }] : []),
    { label: say('File', 'Datei'), submenu: [
      { label: say('Open the folder with the notes', 'Ordner mit den Notizen öffnen'), click: () => void openFolder() },
      ...(mac ? [] : [{ type: 'separator' as const }, { role: 'quit' as const, label: say('Quit', 'Beenden') }]),
    ] },
    { role: 'editMenu', label: say('Edit', 'Bearbeiten') },
    { label: say('View', 'Ansicht'), submenu: [
      { role: 'reload', label: say('Reload', 'Neu laden') }, { type: 'separator' },
      { role: 'resetZoom', label: say('Normal size', 'Normale Grösse') }, { role: 'zoomIn', label: say('Larger', 'Grösser') }, { role: 'zoomOut', label: say('Smaller', 'Kleiner') },
      { type: 'separator' }, { role: 'togglefullscreen', label: say('Full screen', 'Vollbild') },
    ] },
    ...(mac ? [{ role: 'windowMenu' as const }] : []),
    { role: 'help', label: say('Help', 'Hilfe'), submenu: [
      { label: `Topaz ${app.getVersion()}`, enabled: false },
      { label: say('Look for a newer version', 'Nach einer neueren Version schauen'), click: () => openOutside(REPO + '/releases') },
      { label: say('Website', 'Website'), click: () => openOutside(WEBSITE) },
    ] },
  ]))

  window = new BrowserWindow({
    width: 1280, height: 860, minWidth: 360, minHeight: 480, show: false, title: 'Topaz', autoHideMenuBar: true,
    ...(process.platform === 'linux' && { icon: join(import.meta.dirname, 'icon.png') }),
    webPreferences: {
      preload: join(import.meta.dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false,
      // On Linux, Electron would fetch the word lists from Google without asking.
      spellcheck: process.platform !== 'linux',
    },
  })
  window.once('ready-to-show', show)
  let closing = false
  window.on('close', event => {
    if (closing) return
    // The page first saves the last words. If it hangs, or a server does not answer, they stay on this device until the next start.
    closing = true
    event.preventDefault()
    window!.hide()
    const saved = window!.webContents.executeJavaScript('window.topazClosing?.()').catch(console.error)
    void Promise.race([saved, new Promise(r => setTimeout(r, 5000))]).then(() => window?.close())
  })
  window.webContents.on('will-prevent-unload', event => {
    show()
    const stay = dialog.showMessageBoxSync(window!, {
      type: 'warning', message: say('Not everything is saved yet.', 'Es ist noch nicht alles gespeichert.'),
      buttons: [say('Stay', 'Bleiben'), say('Close anyway', 'Trotzdem schliessen')], defaultId: 0, cancelId: 0, noLink: true,
    }) === 0
    if (stay) closing = false
    else event.preventDefault()
  })
  // Also ends the program if a PDF is still open in a window of its own.
  window.on('closed', () => { window = null; app.quit() })
  app.on('second-instance', show)
  app.on('activate', show)

  // The database is closed before the program ends.
  let stopping = false
  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', event => {
    event.preventDefault()
    if (stopping) return
    stopping = true
    // Not quit() again: that does nothing any more once it was held up here.
    const end = () => app.exit(0)
    setTimeout(end, 5000)
    // What the page remembers, such as the widths of the side bars and the size of everything.
    session.defaultSession.flushStorageData()
    // End open streams (e.g. AI responses) immediately so server.close() runs onClose and closes SQLite cleanly.
    server.server.closeAllConnections?.()
    void Promise.allSettled([server.close(), session.defaultSession.cookies.flushStore()]).then(end)
  })
  await window.loadURL(origin + '/')
}
const shown = new Set<Notification>()
