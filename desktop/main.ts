/**
 * Topaz as a program for Windows, macOS and Linux. It is the same server and the same page as everywhere else:
 * the server only listens on this computer, and the window logs in by itself.
 */
import { app, BrowserWindow, dialog, ipcMain, Menu, Notification, session, shell, systemPreferences, type MenuItemConstructorOptions } from 'electron'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { buildApp, COOKIE } from '../server/src/app.ts'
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
  })
  const user = store.firstUser() ?? await store.createUser(USER, randomBytes(32).toString('base64url'))
  const origin = `http://127.0.0.1:${await listen()}`

  /**
   * The browser part keeps its copy of the notes under the address. So the port must stay the same, once there is one.
   * If another program has it, starting on another port would leave changes behind that are not in the files yet.
   */
  async function listen(): Promise<number> {
    const file = join(dataDir, 'desktop.json')
    const known = existsSync(file) ? Number((JSON.parse(readFileSync(file, 'utf8')) as { port?: unknown }).port) : 0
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
  session.defaultSession.setPermissionCheckHandler((_contents, permission, from, details) => ALLOWED.has(permission) && isOwn(from) && details.mediaType !== 'video')
  session.defaultSession.setPermissionRequestHandler((_contents, permission, answer, details) => {
    const media = 'mediaTypes' in details ? details.mediaTypes ?? [] : []
    if (!ALLOWED.has(permission) || !isOwn(details.requestingUrl) || media.includes('video')) return answer(false)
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

  const handle = (name: string, run: () => unknown) => ipcMain.handle(name, event => {
    if (event.senderFrame !== window?.webContents.mainFrame || !isOwn(event.senderFrame?.url ?? '')) throw new Error('Not allowed')
    return run()
  })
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
    void Promise.allSettled([server.close(), session.defaultSession.cookies.flushStore()]).then(end)
  })
  await window.loadURL(origin + '/')
}
const shown = new Set<Notification>()
