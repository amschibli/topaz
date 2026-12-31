import { t } from './i18n.ts'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api, ApiError, setLoggedOutHandler, setOtherVaultHandler, type Session } from './api.ts'
import { ConnectVault, Login, Setup } from './Forms.tsx'
import { settings } from './settings/store.ts'
import { LOGGED_IN } from './settings/useAction.ts'
import { Crash } from './Crash.tsx'
import { finishForgetting, forgetDevice, keepDevice } from './forget.ts'
import { Workspace } from './Workspace.tsx'
import { problemOf } from './problem.ts'

const message = (e: unknown) => problemOf(e)

const REMEMBERED = 'topaz-session'
/** What belongs to a vault on this device is stored under this name. */
const dbNameOf = (s: { username: string; vault: { url: string } }) => `topaz:${s.username}:${s.vault.url}`

/** Remembers who was logged in, so the notes on this device open without a connection. */
async function loadSession(): Promise<Session> {
  try {
    const s = await api.session()
    if (s.state === 'ready') localStorage.setItem(REMEMBERED, JSON.stringify(s))
    return s
  } catch (e) {
    const old = localStorage.getItem(REMEMBERED)
    if (e instanceof ApiError && e.status === 0 && old) return JSON.parse(old) as Session
    throw e
  }
}

export function App({ reload = () => location.reload() }: { reload?: () => void }) {
  const [session, setSession] = useState<Session | null>(null)
  const [error, setError] = useState('')
  const [expired, setExpired] = useState(false)
  const [connecting, setConnecting] = useState(false)
  /** After logging out: something is still on this device. */
  const [left, setLeft] = useState(false)
  const leaving = useRef(false)
  const load = useCallback(async () => {
    try {
      const s = await loadSession()
      // A session can end by itself. What was not sent yet must stay; only logging out deletes it.
      if (s.state !== 'ready') setLeft(!await finishForgetting())
      else if (s.vault) keepDevice(dbNameOf({ username: s.username, vault: s.vault }))
      setSession(s)
      setError('')
      setExpired(false)
      setConnecting(false)
    } catch (e) { setError(message(e)) }
  }, [])
  useEffect(() => {
    setLoggedOutHandler(() => { if (!leaving.current) setExpired(true) })
    let asking = false
    setOtherVaultHandler(() => { if (asking || leaving.current) return; asking = true; void load().finally(() => { asking = false }) })
    void load()
  }, [load])

  const inside = session?.state === 'ready'
  // Logging out in another tab deletes what is on this device, so this one could not store anything any more, not even after a new
  // login. What is not stored yet still makes the browser ask first.
  useEffect(() => {
    if (!inside) return
    const heard = (e: StorageEvent) => { if (e.key === REMEMBERED && e.newValue === null) reload() }
    window.addEventListener('storage', heard)
    return () => window.removeEventListener('storage', heard)
  }, [inside])

  if (!session) {
    return <main className="gate">{error && <div className="card"><p role="alert">{error}</p><button className="primary" onClick={load}>{t`Try again`}</button></div>}</main>
  }
  if (session.state !== 'ready') {
    return <main className="gate">{session.state === 'setup' ? <Setup onDone={load} /> : <Login onDone={load} passkeys={session.passkeys} note={left ? t`You are logged out, but some of your notes are still on this device. Close all other tabs with Topaz and reload this page.` : undefined} />}</main>
  }
  if (!session.vault || connecting) {
    return (
      <main className="gate">
        <ConnectVault onDone={load} onCancel={session.vault ? () => setConnecting(false) : undefined} />
      </main>
    )
  }
  return (
    <>
      <Crash><Workspace
        key={dbNameOf({ username: session.username, vault: session.vault })}
        username={session.username}
        address={session.vault.url}
        dbName={dbNameOf({ username: session.username, vault: session.vault })}
        onChangeVault={session.vaultLocked ? undefined : () => setConnecting(true)}
        onLogout={async close => {
          const dbName = dbNameOf({ username: session.username, vault: session.vault! })
          await api.logout()
          leaving.current = true
          try {
            localStorage.removeItem(REMEMBERED)
            settings.forget()
            await close()
            await forgetDevice(dbName)
            await load()
          } finally { leaving.current = false }
        }}
      /></Crash>
      {/* On top of the workspace, so unsaved text survives an expired session. */}
      {expired && <SessionEnded onDone={async () => { await load(); window.dispatchEvent(new Event(LOGGED_IN)) }} passkeys={session.passkeys} />}
    </>
  )
}

/** A dialog, because settings and other windows are dialogs too: anything else would be below them. */
function SessionEnded(p: { onDone: () => void; passkeys?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => { ref.current!.showModal() }, [])
  return (
    <dialog ref={ref} className="gate overlay" onCancel={e => e.preventDefault()} onClose={() => ref.current?.showModal()}>
      <Login onDone={p.onDone} passkeys={p.passkeys} note={t`Your session ended. Log in again to keep saving.`} />
    </dialog>
  )
}
