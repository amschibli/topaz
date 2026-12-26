import { useState } from 'react'
import { api, type MailAccount } from '../api.ts'
import { t } from '../i18n.ts'
import { mailStatus, MAILS_CHANGED } from '../mail/useMails.ts'
import { useAction, useLoad } from './useAction.ts'

const EMPTY = { name: '', host: '', port: '993', username: '', password: '', folder: '', as: 'note' as 'note' | 'task', all: false }

/** Mailboxes with a folder whose mails become notes. */
export function MailAccounts() {
  const [accounts, setAccounts] = useState<MailAccount[] | null>(null)
  const [form, setForm] = useState<typeof EMPTY | null>(null)
  /** Known once the server has let us in. */
  const [folders, setFolders] = useState<string[] | null>(null)
  const action = useAction()
  const { busy, message, setMessage, run } = action
  const load = async () => setAccounts(await api.mailAccounts())
  useLoad(load, action)
  const set = (c: Partial<typeof EMPTY>) => setForm(f => ({ ...f!, ...c }))
  const close = () => { setForm(null); setFolders(null) }
  const changed = async () => { await load(); window.dispatchEvent(new Event(MAILS_CHANGED)) }
  const next = () => run(async () => {
    const { folders } = await api.mailFolders(form!)
    // Everything that comes in would become a note, so the inbox is not the first choice.
    set({ folder: folders.find(f => /(^|[./])topaz$/i.test(f)) ?? folders.find(f => !/^inbox$/i.test(f) && /not(es|iz)/i.test(f)) ?? '' })
    setFolders(folders)
  })
  const add = () => run(async () => {
    await api.addMailAccount(form!)
    close()
    await changed()
    return t`Connected. New mails in this folder become notes while Topaz is open.`
  })
  return (
    <section>
      <h3>{t`Mail`}</h3>
      <p className="muted">{t`Mails in one folder of your mailbox become notes, with their attachments. Move or forward a mail there to keep it. Topaz only reads: nothing in your mailbox changes. If the subject begins with “Task:”, the mail becomes a task.`}</p>
      {!!accounts?.length && (
        <ul className="calendar-accounts">
          {accounts.map(a => (
            <li key={a.id}>
              <span><strong>{a.name}</strong><small className="muted">{a.host} · {a.folder} · {a.as === 'task' ? t`becomes a task` : t`becomes a note`}</small></span>
              <button type="button" disabled={busy} aria-label={t`Remove ${a.name}`} onClick={() => { if (confirm(t`Remove “${a.name}” from Topaz? Nothing changes there.`)) void run(async () => { await api.removeMailAccount(a.id); await changed() }) }}>{t`Remove`}</button>
            </li>
          ))}
        </ul>
      )}
      {!form && mailStatus.failed.map(f => <p key={f} className="error">{f}</p>)}
      {form && (
        <form className="ai-provider" onSubmit={e => { e.preventDefault(); void (folders ? add() : next()) }}>
          {!folders ? (
            <>
              <label>{t`Mail server (IMAP)`}<input value={form.host} required inputMode="url" autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder="imap.example.com" onChange={e => set({ host: e.target.value })} />
                <small>{t`Your provider calls it “incoming mail” or “IMAP”. The connection is always encrypted.`}</small></label>
              <label>{t`Port`}<input value={form.port} required inputMode="numeric" pattern="\d+" autoComplete="off" onChange={e => set({ port: e.target.value })} /></label>
              <label>{t`User name`}<input value={form.username} required autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder="anna@example.com" onChange={e => set({ username: e.target.value })} /></label>
              <label>{t`Password`}<input type="password" value={form.password} required autoComplete="new-password" onChange={e => set({ password: e.target.value })} />
                <small>{t`With Gmail and other accounts with a second step, make an app password. Many schools and companies with Microsoft 365 do not allow this kind of access.`} {t`Stored encrypted on your server and never sent to the browser.`}</small></label>
            </>
          ) : (
            <>
              <label>{t`Folder`}
                <select value={form.folder} required onChange={e => set({ folder: e.target.value })}><option value="" disabled>{t`Choose a folder…`}</option>{folders.map(f => <option key={f}>{f}</option>)}</select>
                <small>{/^inbox$/i.test(form.folder) ? t`Every mail that comes in will become a note. A folder of its own is better.` : t`Best is a folder of its own, for example “Topaz”. You make it in your mail program.`}</small></label>
              <label>{t`A mail becomes`}<select value={form.as} onChange={e => set({ as: e.target.value as 'note' | 'task' })}><option value="note">{t`a note`}</option><option value="task">{t`a task, with a link to its note`}</option></select></label>
              <label>{t`Name`}<input value={form.name} maxLength={60} autoComplete="off" placeholder={form.username} onChange={e => set({ name: e.target.value })} /></label>
              <label className="check"><input type="checkbox" checked={form.all} onChange={e => set({ all: e.target.checked })} />{t`Also take the mails that are in the folder already`}</label>
            </>
          )}
          <div className="setting-actions">
            <button className="primary" disabled={busy}>{busy ? t`Connecting…` : folders ? t`Connect` : t`Next`}</button>
            <button type="button" disabled={busy} onClick={() => { close(); setMessage(null) }}>{t`Cancel`}</button>
          </div>
        </form>
      )}
      {message && <p className={message.error ? 'error' : 'muted'} role="status">{message.text}</p>}
      {!form && accounts && (
        <div className="setting-actions">
          <button type="button" onClick={() => { setForm(EMPTY); setFolders(null); setMessage(null) }}>{t`Add mailbox`}</button>
          {accounts.length > 0 && <button type="button" onClick={() => window.dispatchEvent(new Event(MAILS_CHANGED))}>{t`Look for mails now`}</button>}
        </div>
      )}
    </section>
  )
}
