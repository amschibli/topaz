import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { Invite } from './Forms.tsx'
import { startClip } from './clip/inbox.ts'
import { registerServiceWorker } from './pwa.ts'
import { redrawDiagrams } from './rich.ts'
import { onColors, startLook } from './settings/store.ts'
import { startViewer } from './viewer.ts'
import '@fontsource-variable/atkinson-hyperlegible-next/wght.css'
import '@fontsource-variable/atkinson-hyperlegible-next/wght-italic.css'
import '@fontsource-variable/atkinson-hyperlegible-mono/wght.css'
import '@fontsource-variable/source-serif-4/wght.css'
import '@fontsource-variable/source-serif-4/wght-italic.css'
import './styles.css'

startLook()
onColors(redrawDiagrams)
startViewer()

/** Someone with a link to one note or folder. The secret is behind the "#", which browsers never send to a server. A note of a folder follows it. */
const shared = () => /^#shared\/([\w-]{43})(?:\/|$)/.exec(location.hash)?.[1]
const secret = shared()
/** Someone with a link for an account or a new password. */
const invited = () => /^#invite\/([\w-]{43})$/.exec(location.hash)?.[1]
const root = createRoot(document.getElementById('root')!)
if (secret) {
  void import('./share/SharedPage.tsx').then(({ SharedPage }) => root.render(<SharedPage secret={secret} />))
} else if (invited()) {
  root.render(<Invite secret={invited()!} onDone={() => { history.replaceState(null, '', location.pathname); location.reload() }} />)
} else {
  startClip()
  root.render(<App />)
  void registerServiceWorker().catch(() => {})
}
// Such an address can also be put into a tab where the app is open, and the other way round.
window.addEventListener('hashchange', () => { if (shared() !== secret || invited()) location.reload() })
