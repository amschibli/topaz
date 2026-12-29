// The only things that the page can ask of the program. See web/src/desktop.ts.
const { contextBridge, ipcRenderer } = require('electron')
// How high the question of Claude Code is that the program shows within the chat, or null. The page cannot answer it.
let height = null
const listeners = new Set()
ipcRenderer.on('asks', (_e, h) => { height = h; for (const f of listeners) f(h) })
contextBridge.exposeInMainWorld('topazDesktop', {
  folder: () => ipcRenderer.invoke('folder'),
  chooseFolder: () => ipcRenderer.invoke('choose-folder'),
  openFolder: () => ipcRenderer.invoke('open-folder'),
  onQuestion: f => { listeners.add(f); f(height); return () => { listeners.delete(f) } },
  placeQuestion: rect => ipcRenderer.invoke('place-question', rect),
  focusQuestion: () => ipcRenderer.invoke('focus-question'),
})
