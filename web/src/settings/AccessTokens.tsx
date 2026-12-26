import { useState } from 'react'
import { api, type AccessToken } from '../api.ts'
import { toClipboard } from '../clipboard.ts'
import { locale, t } from '../i18n.ts'
import { useAction, useLoad } from './useAction.ts'

const DATE = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' })
const EMPTY = { use: 'script' as 'script' | 'ai', name: '', add: true, read: false, place: 'daily', note: '', folder: '', days: '365' }

/** For scripts and servers. See server/src/access.ts for what a token can do. */
export function AccessTokens({ username }: { username: string }) {
  const [list, setList] = useState<AccessToken[] | null>(null)
  const [form, setForm] = useState<typeof EMPTY | null>(null)
  const [made, setMade] = useState<{ name: string; token: string; use: 'script' | 'ai' } | null>(null)
  const action = useAction()
  const { busy, message, setMessage, run } = action
  const load = async () => setList(await api.tokens())
  useLoad(load, action)
  const set = (c: Partial<typeof EMPTY>) => setForm(f => ({ ...f!, ...c }))
  const what = (k: AccessToken) => [
    k.add && (k.note ? t`adds to “${k.note.replace(/\.md$/i, '')}”` : t`adds to the daily note`), k.read && (k.folder ? t`reads “${k.folder}”` : t`reads all notes`),
    k.expires ? (k.expires < Date.now() ? t`no longer valid` : t`valid until ${DATE.format(k.expires)}`) : t`always valid`,
    k.used ? t`last used ${DATE.format(k.used)} from ${k.usedFrom ?? '?'}` : t`never used`,
  ].filter(Boolean).join(' · ')
  const connect = (token: string) => `claude mcp add --transport http --scope user topaz ${location.origin}/api/mcp --header "Authorization: Bearer ${token}"`
  const install = `curl -fsSL ${location.origin}/topaz.sh -o /usr/local/bin/topaz\nchmod +x /usr/local/bin/topaz\ntopaz login ${location.origin}`
  return (
    <section>
      <h3>{t`Access tokens`}</h3>
      <p className="muted">{t`With a token, a script, a server or an AI tool such as Claude Code can read your notes or add a line to them, as far as you allow it. It opens nothing else in Topaz.`}</p>
      {!!list?.length && (
        <ul className="key-list">
          {list.map(k => (
            <li key={k.id}>
              <span><strong>{k.name}</strong><small className="muted">{what(k)}</small></span>
              <button type="button" disabled={busy} aria-label={t`Remove ${k.name}`} onClick={() => { if (confirm(t`Remove the access token “${k.name}”? Whatever uses it stops working at once.`)) void run(async () => { await api.removeToken(k.id); await load() }) }}>{t`Remove`}</button>
            </li>
          ))}
        </ul>
      )}
      {made && (
        <div className="new-token" role="group" aria-label={t`New access token`}>
          <p><strong>{t`This is the token for “${made.name}”. It is shown only now.`}</strong></p>
          {made.use === 'ai' ? <>
            <p>{t`For Claude Code, run this in a terminal on your computer:`}</p>
            <Copy text={connect(made.token)} />
            <p>{t`After that, ask it for example: “What do my notes say about backups?”`}</p>
            <p className="muted">{t`Other AI tools need this address and the token:`} <code>{location.origin + '/api/mcp'}</code></p>
            <Copy text={made.token} />
          </> : <>
            <Copy text={made.token} />
            <p>{t`On the server, install the command with these lines, then paste the token when it asks for it:`}</p>
            <Copy text={install} />
            <p>{t`After that, for example:`} <code>topaz add "Backup done"</code></p>
          </>}
          <div className="setting-actions"><button type="button" onClick={() => setMade(null)}>{t`Done`}</button></div>
        </div>
      )}
      {form && (
        <form className="ai-provider" onSubmit={e => {
          e.preventDefault()
          const el = e.currentTarget
          const password = String(new FormData(el).get('password'))
          void run(async () => {
            const { token } = await api.addToken({
              name: form.name.trim(), add: form.add, read: form.read, note: form.place === 'note' ? form.note : '', folder: form.folder, days: Number(form.days),
              zone: Intl.DateTimeFormat().resolvedOptions().timeZone, password,
            })
            setMade({ name: form.name.trim(), token, use: form.use })
            setForm(null)
            await load()
          })
        }}>
          <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
          <label>{t`For`}<select value={form.use} autoFocus onChange={e => { const ai = e.target.value === 'ai'; set({ use: ai ? 'ai' : 'script', read: ai, add: !ai }) }}><option value="script">{t`A script or server`}</option><option value="ai">{t`An AI tool, such as Claude Code`}</option></select></label>
          <label>{t`Name`}<input value={form.name} required maxLength={40} autoComplete="off" autoCapitalize="none" placeholder={form.use === 'ai' ? 'claude-code' : 'web01'} onChange={e => set({ name: e.target.value })} />
            <small>{t`Stands in front of each line that is added, so you see where it came from.`}</small>
          </label>
          <label className="check"><input type="checkbox" checked={form.add} onChange={e => set({ add: e.target.checked })} />{t`May add lines`}</label>
          {form.add && <label>{t`Where`}<select value={form.place} onChange={e => set({ place: e.target.value })}><option value="daily">{t`Daily note`}</option><option value="note">{t`A certain note`}</option></select></label>}
          {form.add && form.place === 'note' && <label>{t`Note`}<input value={form.note} required autoComplete="off" autoCapitalize="none" placeholder={t`Servers/web01`} onChange={e => set({ note: e.target.value })} /></label>}
          <label className="check"><input type="checkbox" checked={form.read} onChange={e => set({ read: e.target.checked })} />{t`May read notes`}</label>
          {form.read && <label>{t`Only from this folder`}<input value={form.folder} autoComplete="off" autoCapitalize="none" placeholder={t`All notes`} onChange={e => set({ folder: e.target.value })} />
            <small>{form.use === 'ai' ? t`What the AI tool reads goes to the company behind it. Passwords and keys are hidden, unless you turned that off in the AI settings.` : t`Whoever gets into that server can read these notes too.`}</small></label>}
          <label>{t`Valid for`}<select value={form.days} onChange={e => set({ days: e.target.value })}>{[['30', t`30 days`], ['90', t`90 days`], ['365', t`1 year`], ['0', t`Always`]].map(([v, name]) => <option key={v} value={v}>{name}</option>)}</select></label>
          <label>{t`Current password`}<input type="password" name="password" required autoComplete="current-password" /></label>
          <div className="setting-actions">
            <button className="primary" disabled={busy || !(form.add || form.read)}>{t`Create`}</button>
            <button type="button" disabled={busy} onClick={() => { setForm(null); setMessage(null) }}>{t`Cancel`}</button>
          </div>
        </form>
      )}
      {message && <p className={message.error ? 'error' : 'muted'} role="status">{message.text}</p>}
      {!form && !made && <div className="setting-actions"><button type="button" onClick={() => { setForm(EMPTY); setMessage(null) }}>{t`New access token`}</button></div>}
    </section>
  )
}

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return <div className="copy-line"><pre>{text}</pre><button type="button" onClick={() => void toClipboard(text).then(() => { setDone(true); setTimeout(() => setDone(false), 2000) })}>{done ? t`Copied` : t`Copy`}</button></div>
}
