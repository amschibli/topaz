// The only things that the page can ask of the program. See web/src/desktop.ts.
const { contextBridge, ipcRenderer, webFrame } = require('electron')
// How high the question of Claude Code is that the program shows within the chat, or null. The page cannot answer it.
let height = null
const listeners = new Set()
ipcRenderer.on('asks', (_e, h) => { height = h; for (const f of listeners) f(h) })
// The size chosen in the settings, or with Ctrl and + or −. Electron forgets it when the program ends.
const clamp = n => Math.min(2, Math.max(0.5, n))
try {
  const stored = Number(localStorage.getItem('topaz-zoom'))
  if (Number.isFinite(stored) && stored > 0) webFrame.setZoomFactor(clamp(stored))
} catch { /* opaque origin */ }
// Every change of the size changes how much fits into the window.
window.addEventListener('resize', () => { try { localStorage.setItem('topaz-zoom', String(clamp(webFrame.getZoomFactor()))) } catch {} })
contextBridge.exposeInMainWorld('topazDesktop', {
  folder: () => ipcRenderer.invoke('folder'),
  chooseFolder: () => ipcRenderer.invoke('choose-folder'),
  openFolder: () => ipcRenderer.invoke('open-folder'),
  onQuestion: f => { listeners.add(f); f(height); return () => { listeners.delete(f) } },
  placeQuestion: rect => ipcRenderer.invoke('place-question', rect),
  focusQuestion: () => ipcRenderer.invoke('focus-question'),
  zoom: () => webFrame.getZoomFactor(),
  setZoom: factor => { const n = Number(factor); if (Number.isFinite(n)) webFrame.setZoomFactor(clamp(n)) },
})
