import { t } from './i18n.ts'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { KeyRound } from 'lucide-react'
import { api } from './api.ts'
import { desktop } from './desktop.ts'
import { loginWithPasskey, passkeysPossible } from './passkeys.ts'
import { Unencrypted } from './settings/Unencrypted.tsx'

function Form(p: { title: string; intro: ReactNode; submit: string; children: ReactNode; /** Another way than filling in the form. */ other?: { label: string; run: () => Promise<unknown> }; onSubmit: (f: Record<string, string>) => Promise<unknown>; onDone: () => void; onCancel?: () => void }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const values = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    void run(() => p.onSubmit(values))
  }
  async function run(fn: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try {
      await fn()
      p.onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : t`Something went wrong`)
    } finally { setBusy(false) }
  }
  return (
    <form className="card" onSubmit={submit}>
      <img className="logo" src="/logo.svg" alt="" width="56" height="56" />
      <h1>{p.title}</h1>
      <p>{p.intro}</p>
      {p.children}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        {p.onCancel && <button type="button" onClick={p.onCancel}>{t`Cancel`}</button>}
        <button className="primary" disabled={busy}>{busy ? t`One moment…` : p.submit}</button>
      </div>
      {p.other && <button type="button" className="other-way" disabled={busy} onClick={() => void run(p.other!.run)}><KeyRound />{p.other.label}</button>}
    </form>
  )
}
function Field(p: { label: string; name: string; type?: string; hint?: string; autoComplete?: string; defaultValue?: string; optional?: boolean; minLength?: number; address?: boolean }) {
  const [typed, setTyped] = useState('')
  return (
    <label>
      {p.label}
      <input name={p.name} type={p.type ?? 'text'} autoComplete={p.autoComplete ?? 'off'} autoCapitalize="none"
        defaultValue={p.defaultValue} required={!p.optional} minLength={p.minLength} onInput={p.address ? e => setTyped(e.currentTarget.value) : undefined} />
      {p.address && <Unencrypted url={typed} />}
      {p.hint && <small>{p.hint}</small>}
    </label>
  )
}

export const Login = (p: { onDone: () => void; note?: string; passkeys?: boolean }) => (
  <Form title="Topaz" intro={p.note ?? t`Log in to open your notes.`} submit={t`Log in`} onDone={p.onDone}
    other={p.passkeys && passkeysPossible() ? { label: t`Log in with a passkey`, run: loginWithPasskey } : undefined}
    onSubmit={f => api.login({ username: f.username!, password: f.password! })}>
    <Field label={t`Username`} name="username" autoComplete="username" />
    <Field label={t`Password`} name="password" type="password" autoComplete="current-password" />
    <details className="forgotten">
      <summary>{t`Password forgotten?`}</summary>
      <p>{t`Ask the person who runs this Topaz for a link to choose a new password.`}</p>
      <p>{t`If that is you, run this on the server, in the folder with compose.yaml. It shows a new password.`}</p>
      <pre>{'docker compose exec topaz node server/src/password.ts'}</pre>
    </details>
  </Form>
)

/** For someone with a link: a new account, or a new password for the one they have. */
export function Invite({ secret, onDone }: { secret: string; onDone: () => void }) {
  const [state, setState] = useState<{ username: string | null } | { problem: string } | null>(null)
  useEffect(() => {
    void (async () => {
      const s = await api.session()
      // The notes of someone else would stay on this device.
      if (s.state === 'ready') return setState({ problem: t`You are logged in as ${s.username} here. Log out first, or open the link in a private window.` })
      setState(await api.invite(secret))
    })().catch(e => setState({ problem: e instanceof Error ? e.message : t`Something went wrong` }))
  }, [secret])
  if (!state) return <main className="gate" />
  if ('problem' in state) return <main className="gate"><div className="card"><p role="alert">{state.problem}</p><button className="primary" onClick={onDone}>{t`Open Topaz`}</button></div></main>
  const { username } = state
  return (
    <main className="gate">
      <Form title={username ? t`New password` : t`Welcome to Topaz`} submit={username ? t`Save` : t`Create account`} onDone={onDone}
        intro={username ? t`Choose a new password for ${username}. All your other devices are logged out.` : t`Someone has invited you. Choose a name and a password. Your notes are yours alone, the other people here do not see them.`}
        onSubmit={f => api.useInvite(secret, { username: username ?? f.username!, password: f.password! })}>
        {username ? <input type="text" name="username" autoComplete="username" value={username} readOnly hidden /> : <Field label={t`Username`} name="username" autoComplete="username" />}
        <Field label={t`Password`} name="password" type="password" autoComplete="new-password" minLength={10} hint={t`At least 10 characters`} />
      </Form>
    </main>
  )
}

export const Setup = (p: { onDone: () => void }) => (
  <Form title={t`Set up Topaz`} intro={t`Create your account. The setup code is in the server's log.`} submit={t`Create account`} onDone={p.onDone}
    onSubmit={f => api.setup({ code: f.code!, username: f.username!, password: f.password! })}>
    <Field label={t`Setup code`} name="code" />
    <Field label={t`Username`} name="username" autoComplete="username" />
    <Field label={t`Password`} name="password" type="password" autoComplete="new-password" minLength={10} hint={t`At least 10 characters`} />
  </Form>
)

export function ConnectVault(p: { onDone: () => void; onCancel?: () => void }) {
  const [kind, setKind] = useState('local')
  const [local, nc] = [kind === 'local', kind === 'nextcloud']
  const [folder, setFolder] = useState('')
  useEffect(() => { void desktop?.folder().then(setFolder) }, [])
  return (
    <Form title={t`Where are your notes?`} intro={local ? desktop ? t`Topaz keeps them as plain files in a folder on this computer. You need nothing else.` : t`Topaz keeps them as plain files on its own server. You need nothing else.` : t`Choose the folder that holds your notes. Use a copy of your vault while you try Topaz out.`}
      submit={local ? t`Start` : t`Connect`} onDone={p.onDone} onCancel={p.onCancel}
      onSubmit={f => api.connectVault(local ? { kind } : { kind, url: f.url!, username: f.username!, password: f.password!, folder: f.folder ?? '' })}>
      <fieldset>
        <legend>{t`Place`}</legend>
        <label><input type="radio" name="kind" checked={local} onChange={() => setKind('local')} /> {desktop ? t`On this computer` : t`On this server`}</label>
        <label><input type="radio" name="kind" checked={nc} onChange={() => setKind('nextcloud')} /> Nextcloud</label>
        <label><input type="radio" name="kind" checked={kind === 'webdav'} onChange={() => setKind('webdav')} /> {t`Other WebDAV`}</label>
      </fieldset>
      {local && desktop && <>
        <p className="chosen-folder"><code>{folder}</code> <button type="button" onClick={() => void desktop!.chooseFolder().then(f => { if (f) setFolder(f) })}>{t`Choose another folder`}</button></p>
        <p><small>{t`You can also choose a folder that already has notes, for example a vault of Obsidian. Topaz then works in this folder.`}</small></p>
      </>}
      {local && <p><small>{p.onCancel && !desktop ? t`The notes you have now stay where they are and do not come along. To take them with you, first choose “Download as ZIP” in Settings, Sync. Unpack it, and upload the folder here.` : t`Next, you can upload files and whole folders, or start with an empty page.`}</small></p>}
      {!local && <>
      <Field label={nc ? t`Nextcloud address` : t`WebDAV address`} name="url" type="url" address hint={nc ? t`For example https://cloud.example.com` : undefined} />
      <Field label={t`Username`} name="username" hint={nc ? t`Your Nextcloud username, not your email address` : undefined} />
      <Field label={nc ? t`App password` : t`Password`} name="password" type="password"
        hint={nc ? t`Create one in Nextcloud under Personal settings, Security` : undefined} />
      <Field label={t`Vault folder`} name="folder" optional hint={t`For example Notes/Vault. Leave empty for the top folder.`} />
      </>}
    </Form>
  )
}
