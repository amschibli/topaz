import { useState } from 'react'
import { api } from '../api.ts'
import { t } from '../i18n.ts'
import { hostOf, MCP_CHANGED, type McpServer, type Mode } from '../own/mcp.ts'
import { Unencrypted } from './Unencrypted.tsx'
import { useAction, useLoad } from './useAction.ts'

const MODES: [Mode, string][] = [['ask', t`Ask me first`], ['always', t`Always allow`], ['off', t`Off`]]
const EMPTY = { name: '', url: '', token: '' }
const toolsText = (n: number) => (n === 1 ? t`${n} tool` : t`${n} tools`)

/** Servers whose tools the AI in the chat may use. */
export function McpServers() {
  const [servers, setServers] = useState<McpServer[] | null>(null)
  const [form, setForm] = useState<typeof EMPTY | null>(null)
  const action = useAction()
  const { busy, message, setMessage, run } = action
  const load = async () => setServers(await api.mcpServers())
  useLoad(load, action)
  const set = (c: Partial<typeof EMPTY>) => setForm(f => ({ ...f!, ...c }))
  const changed = async () => { await load(); window.dispatchEvent(new Event(MCP_CHANGED)) }
  const broken = (n: number) => (n ? ' ' + t`Left out because their description is broken: ${n}.` : '')
  const add = () => run(async () => {
    const { count, skipped } = await api.addMcpServer(form!)
    setForm(null)
    await changed()
    return t`Connected: ${toolsText(count)}. The AI asks you before it uses one. New chats know them.` + broken(skipped)
  })
  const refresh = (s: McpServer) => run(async () => {
    const { added, changed: other, removed, skipped } = await api.refreshMcpServer(s.id)
    await changed()
    return (added || other || removed ? t`New: ${added}, changed: ${other}, gone: ${removed}. The AI asks again before it uses the new and changed ones.` : t`Nothing has changed.`) + broken(skipped)
  })
  return (
    <section>
      <h3>{t`Tools for the AI`}</h3>
      <p className="muted">{t`The AI in the chat can use tools of your own MCP servers, for example to ask your monitoring. What they answer goes to your AI service.`}</p>
      {servers?.map(s => (
        <details key={s.id} className="mcp-server">
          <summary><strong>{s.name}</strong> <small className="muted">{hostOf(s.url)} · {toolsText(s.tools.length)}</small></summary>
          <ul className="calendar-accounts">
            {s.tools.map(x => (
              <li key={x.name}>
                <span><strong>{x.title}</strong><small className="muted">{x.description || x.name}</small>{x.readOnly && <small className="muted">{t`Says that it only reads.`}</small>}</span>
                <select value={x.mode} disabled={busy} aria-label={t`Use of ${x.title}`} onChange={e => { const mode = e.target.value as Mode; void run(async () => { await api.setMcpMode(s.id, x.name, mode); await changed() }) }}>{MODES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
              </li>
            ))}
          </ul>
          {s.tools.some(x => x.mode === 'always') && <p className="muted">{t`Always allow only tools that just read, on a server you trust. A note or a web page could talk the AI into using them.`}</p>}
          <div className="setting-actions">
            <button type="button" disabled={busy} onClick={() => void refresh(s)}>{t`Look for new tools`}</button>
            <button type="button" disabled={busy} aria-label={t`Remove ${s.name}`} onClick={() => { if (confirm(t`Remove “${s.name}” from Topaz? Nothing changes there.`)) void run(async () => { await api.removeMcpServer(s.id); await changed() }) }}>{t`Remove`}</button>
          </div>
        </details>
      ))}
      {form && (
        <form className="ai-provider" onSubmit={e => { e.preventDefault(); void add() }}>
          <label>{t`Name`}<input value={form.name} required maxLength={60} autoComplete="off" placeholder={t`Monitoring`} onChange={e => set({ name: e.target.value })} /></label>
          <label>{t`Address`}
            <input value={form.url} required inputMode="url" autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder={'https://tools.example.com/mcp'} onChange={e => set({ url: e.target.value })} />
            <Unencrypted url={form.url} />
            <small>{t`As the server of Topaz reaches it.`} {t`It needs the way over HTTP. Servers that only run as a program on your PC do not work.`}</small>
          </label>
          <label>{t`Token`}<input type="password" value={form.token} autoComplete="new-password" onChange={e => set({ token: e.target.value })} />
            <small>{t`Only if the server wants one.`} {t`Stored encrypted on your server and never sent to the browser.`}</small>
          </label>
          <div className="setting-actions">
            <button className="primary" disabled={busy}>{busy ? t`Connecting…` : t`Connect`}</button>
            <button type="button" disabled={busy} onClick={() => { setForm(null); setMessage(null) }}>{t`Cancel`}</button>
          </div>
        </form>
      )}
      {message && <p className={message.error ? 'error' : 'muted'} role="status">{message.text}</p>}
      {!form && servers && <div className="setting-actions"><button type="button" onClick={() => { setForm(EMPTY); setMessage(null) }}>{t`Add a server`}</button></div>}
    </section>
  )
}
