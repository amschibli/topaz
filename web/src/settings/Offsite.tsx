import { useState } from 'react'
import { api, type BackupStatus, type OffsiteForm } from '../api.ts'
import { t, translateMessage } from '../i18n.ts'
import { when } from '../when.ts'
import { Unencrypted } from './Unencrypted.tsx'
import { useAction } from './useAction.ts'

const megabytes = (n: number) => `${(n / 2 ** 20).toFixed(1)} MB`
const LETTERS = 'abcdefghijkmnpqrstuvwxyz23456789'
/** 125 bits, without letters that look alike. */
export const suggestPassphrase = () => Array.from(crypto.getRandomValues(new Uint8Array(25)), (b, i) => (i && i % 5 === 0 ? '-' : '') + LETTERS[b % 32]).join('')
/** An address as people read it. */
export function placeText(url: string): string {
  try { const u = new URL(url); return u.host + decodeURIComponent(u.pathname).replace(/\/remote\.php\/(dav\/files\/[^/]+|webdav)/, '').replace(/\/$/, '') } catch { return url }
}

/** An encrypted copy of each backup in another place. `onSaved` makes the first one at once. */
export function Offsite({ status, local, username, onStatus, onSaved, busy }: { status: BackupStatus; local: boolean; username: string; onStatus: (b: BackupStatus) => void; onSaved: () => void; busy: boolean }) {
  const o = status.offsite
  const [form, setForm] = useState<OffsiteForm | null>(null)
  const [noted, setNoted] = useState(false)
  const action = useAction()
  const set = (c: Partial<OffsiteForm>) => setForm(f => ({ ...f!, ...c }))
  const begin = () => {
    action.setMessage(null)
    setNoted(false)
    setForm({ kind: local ? 'nextcloud' : 'same', url: '', folder: 'Topaz-Backup', ...o?.form, username: o && o.form.kind !== 'same' ? o.username : '', password: '', passphrase: '', keep: o?.keep ?? 7, every: o?.every ?? 1, whole: o?.whole ?? false, accountPassword: '' })
  }
  const save = () => action.run(async () => { onStatus(await api.setOffsite(form!)); setForm(null); onSaved() })
  const stop = () => {
    if (!confirm(t`Make no more encrypted copies? Those that are there stay.`)) return
    void action.run(async () => { onStatus(await api.removeOffsite()); return t`No more copies are made. Those that are there stay.` })
  }
  return (
    <section className="offsite">
      <h3>{t`Encrypted copy in another place`}</h3>
      <p className="muted">{t`The nightly backup is on the same disk as Topaz. A copy in another place also helps if that disk breaks. It is encrypted with a passphrase before it leaves your server.`}</p>
      {local && !o && <p className="muted">{t`Your notes are on that disk, too. So this copy matters all the more.`}</p>}
      {o && !form && (
        <>
          <dl className="facts">
            <dt>{t`Place`}</dt><dd>{placeText(o.place)}</dd>
            <dt>{t`Last copy`}</dt><dd>{o.last ? `${when(o.last.at)} · ${megabytes(o.last.bytes)}` : t`None yet`}</dd>
            <dt>{t`Contains`}</dt><dd className={o.whole === null ? 'error' : ''}>{o.whole ? t`Everything that a new server needs` : t`Only your notes and files, without accounts, settings and old versions`}</dd>
            {o.problem && <><dt>{t`Problem`}</dt><dd className="error">{translateMessage(o.problem)}</dd></>}
          </dl>
          {status.whole === 'choice' && !o.whole && <p className="muted">{t`This server has several accounts. After a loss, a new server cannot be started from this copy. You can include all accounts when you change it.`}</p>}
          <div className="setting-actions">
            <button type="button" disabled={busy || action.busy} onClick={begin}>{t`Change`}</button>
            <button type="button" disabled={busy || action.busy} onClick={stop}>{t`Stop`}</button>
          </div>
        </>
      )}
      {form && (
        <form className="ai-provider" onSubmit={e => { e.preventDefault(); void save() }}>
          <label>{t`Place`}
            <select value={form.kind} onChange={e => set({ kind: e.target.value as OffsiteForm['kind'] })}>
              {!local && <option value="same">{t`The account with my notes`}</option>}
              <option value="nextcloud">{local ? 'Nextcloud' : t`Another Nextcloud`}</option>
              <option value="webdav">{t`Another WebDAV server`}</option>
            </select>
            {form.kind === 'same' && <small>{t`Another server is safer: this one could be gone together with the notes.`}</small>}
          </label>
          {form.kind !== 'same' && (
            <>
              <label>{t`Address`}<input value={form.url} required inputMode="url" autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder="https://cloud.example.org" onChange={e => set({ url: e.target.value })} /><Unencrypted url={form.url} /></label>
              <label>{t`Username`}<input value={form.username} required autoCapitalize="none" autoComplete="off" spellCheck={false} onChange={e => set({ username: e.target.value })} /></label>
              <label>{t`Password`}<input type="password" value={form.password} required={o?.form.kind !== form.kind || o.form.url !== form.url.trim() || o.form.folder !== form.folder.trim() || o.username !== form.username.trim()} autoComplete="new-password" placeholder={o?.form.kind === form.kind ? t`Unchanged` : ''} onChange={e => set({ password: e.target.value })} />
                <small>{t`If the account can make app passwords, use one.`} {t`Stored encrypted on your server and never sent to the browser.`}</small>
              </label>
            </>
          )}
          <label>{t`Folder`}<input value={form.folder} required autoCapitalize="none" autoComplete="off" spellCheck={false} onChange={e => set({ folder: e.target.value })} />
            <small>{t`It is created if it does not exist. It must not be among your notes.`}</small>
          </label>
          <label>{t`Passphrase`}<input value={form.passphrase} required={!o} minLength={12} maxLength={200} autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder={o ? t`Unchanged` : ''} onChange={e => { set({ passphrase: e.target.value }); setNoted(false) }} />
            <small>{t`At least 12 characters. Without it nobody can open the copies, not even you, and Topaz cannot tell it to you later.`}</small>
          </label>
          <div className="setting-actions"><button type="button" onClick={() => { set({ passphrase: suggestPassphrase() }); setNoted(false) }}>{t`Suggest one`}</button></div>
          {form.passphrase && <label className="check"><input type="checkbox" required checked={noted} onChange={e => setNoted(e.target.checked)} />{t`I have saved the passphrase in a place that is not on this server`}</label>}
          {status.whole === 'choice' && (
            <label className="check"><input type="checkbox" checked={!!form.whole} onChange={e => set({ whole: e.target.checked })} />
              <span>{t`Include all accounts of this server`}<br /><small>{t`Only then can a new server be started from the copy. It then also holds the notes and stored passwords of the others, and whoever has the passphrase can read them. Without it, only your notes and files are in the copy.`}</small></span>
            </label>
          )}
          {status.whole === 'never' && <p className="muted">{t`This copy has only your notes and files. Accounts, settings and old versions are in the backup of whoever looks after this server.`}</p>}
          <label>{t`How often`}
            <select value={form.every} onChange={e => set({ every: Number(e.target.value) })}><option value={1}>{t`Every night`}</option><option value={7}>{t`Every week`}</option></select>
          </label>
          <label>{t`Copies to keep`}<select value={form.keep} onChange={e => set({ keep: Number(e.target.value) })}>{[3, 7, 14, 30].map(n => <option key={n}>{n}</option>)}</select></label>
          <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
          <label>{t`Your password for Topaz`}<input type="password" value={form.accountPassword} required autoComplete="current-password" onChange={e => set({ accountPassword: e.target.value })} />
            {status.whole !== 'never' && <small>{t`The copy also holds the passwords and keys stored in Topaz, so nobody else may choose where it goes.`}</small>}
          </label>
          <div className="setting-actions">
            <button className="primary" disabled={action.busy}>{action.busy ? t`Trying it out…` : t`Save and make a copy`}</button>
            <button type="button" disabled={action.busy} onClick={() => { setForm(null); action.setMessage(null) }}>{t`Cancel`}</button>
          </div>
        </form>
      )}
      {action.message && <p className={action.message.error ? 'error' : 'muted'} role="status">{action.message.text}</p>}
      {!o && !form && <div className="setting-actions"><button type="button" disabled={busy} onClick={begin}>{t`Set up an encrypted copy`}</button></div>}
    </section>
  )
}
