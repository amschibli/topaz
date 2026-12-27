// The only things that the page can ask of the program. See web/src/desktop.ts.
const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('topazDesktop', {
  folder: () => ipcRenderer.invoke('folder'),
  chooseFolder: () => ipcRenderer.invoke('choose-folder'),
  openFolder: () => ipcRenderer.invoke('open-folder'),
})
