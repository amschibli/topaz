import { useRef, useState } from 'react'
import { LARGEST, readPlugin, wantsMore, type PluginInfo, type Right } from '../../../shared/plugins.ts'
import { api } from '../api.ts'
import { t, translateMessage } from '../i18n.ts'
import { usePlugins } from '../plugins/plugins.ts'
import { McpServers } from './McpServers.tsx'
import { OwnTools } from './OwnTools.tsx'
import { settings } from './store.ts'
import { useAction, useLoad } from './useAction.ts'

const RIGHT: Record<Right, string> = {
  'note:read': t`Read the open note`, 'note:write': t`Write into the open note`,
  'notes:read': t`Read all your notes`, 'notes:write': t`Change all your notes and make new ones`,
}
function Wants({ info }: { info: PluginInfo }) {
  const reads = info.permissions.some(p => p.endsWith(':read'))
  return (
    <>
      <ul className="plugin-wants">
        {info.permissions.map(p => <li key={p}>{RIGHT[p]}</li>)}
        {info.hosts.map(h => <li key={h}>{t`Use the internet: ${h}`}</li>)}
        {info.themes.length > 0 && <li>{t`Add themes: ${info.themes.map(x => x.name).join(', ')}`}</li>}
        {!info.themes.length && !info.permissions.length && !info.hosts.length && <li>{t`Nothing. It cannot see your notes.`}</li>}
      </ul>
      {reads && info.hosts.length > 0 && <p className="error">{t`It can read notes and use the internet. So it could send your notes to ${info.hosts.join(', ')}. Only install it if you trust its author.`}</p>}
    </>
  )
}

const showIt = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest' })

/** The three ways to make Topaz do more. */
export const PluginsPart = () => (
  <>
    <p className="muted">{t`There are three ways to make Topaz do more: plugins that others have written, scripts of your own, and tools that the AI may use.`}</p>
    <Plugins />
    <OwnTools />
    <McpServers />
  </>
)

function Plugins() {
  const all = usePlugins()
  const [asked, setAsked] = useState<{ info: PluginInfo; code: string } | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const action = useAction()
  const { busy, message, setMessage, run, fail } = action
  useLoad(() => all.load(), action)
  const pick = async (f: File | undefined) => {
    if (!f) return
    setAsked(null)
    setMessage(null)
    try {
      if (f.size > 4 * LARGEST) throw new Error('This plugin is too large')
      const code = await f.text()
      setAsked({ info: readPlugin(code), code })
    } catch (e) { fail(new Error(translateMessage((e as Error).message))) }
  }
  const old = asked && all.installed.find(p => p.info.id === asked.info.id)
  return (
    <section>
      <h3>{t`Plugins`}</h3>
      <p className="muted">{t`Plugins add commands and panels that others have written. Each one runs locked away from Topaz, and can only do what you allow when you install it.`}</p>
      {all.installed.length > 0 && (
        <ul className="plugins">
          {all.installed.map(({ info, on }) => {
            const host = all.running.find(h => h.info.id === info.id)
            return (
              <li key={info.id}>
                <div className="setting toggle">
                  <div><label htmlFor={'plugin-' + info.id}>{info.name}</label><small>{[info.version, info.author, info.description].filter(Boolean).join(' · ')}</small></div>
                  <input id={'plugin-' + info.id} type="checkbox" role="switch" checked={on} disabled={busy} onChange={e => { const next = e.target.checked; void run(async () => { await api.switchPlugin(info.id, next); await all.load() }) }} />
                </div>
                <details><summary>{t`What it may do`}</summary><Wants info={info} /></details>
                {host?.problem && <p className="error">{t`This plugin reported a mistake: ${host.problem}`}</p>}
                <button type="button" className="link" disabled={busy} aria-label={t`Remove ${info.name}`} onClick={() => { if (confirm(t`Remove the plugin “${info.name}” and what it has stored? Your notes stay as they are.`)) void run(async () => { await api.removePlugin(info.id); await all.load(); if (settings.get().theme.startsWith(`plugin:${info.id}:`)) settings.set('theme', 'system') }) }}>{t`Remove`}</button>
              </li>
            )
          })}
        </ul>
      )}
      {asked && (
        // Below a long list, nobody would see the question.
        <div className="plugin-ask" ref={showIt} role="group" aria-label={t`Install “${asked.info.name}”?`}>
          <h3>{old ? t`Replace “${asked.info.name}” ${old.info.version} with ${asked.info.version}?` : t`Install “${asked.info.name}”?`}</h3>
          <p className="muted">{[asked.info.version, asked.info.author, asked.info.description].filter(Boolean).join(' · ')}</p>
          {old && wantsMore(asked.info, old.info) && <p className="error">{t`This version wants more than the one you have.`}</p>}
          <p>{t`It wants to:`}</p>
          <Wants info={asked.info} />
          <p className="muted">{t`Topaz has not checked this plugin. The name and the author are what the file says.`}</p>
          <div className="setting-actions">
            <button type="button" className="primary" disabled={busy} onClick={() => void run(async () => { await api.installPlugin(asked.code); await all.load(); setAsked(null); return asked.info.themes.length ? t`Installed. Choose the theme under Appearance.` : t`Installed. Its commands are in the list of commands (Ctrl+P).` })}>{t`Allow and install`}</button>
            <button type="button" disabled={busy} onClick={() => setAsked(null)}>{t`Cancel`}</button>
          </div>
        </div>
      )}
      {message && <p className={message.error ? 'error' : 'muted'} role="status">{message.text}</p>}
      <input ref={file} type="file" accept=".js" hidden aria-label={t`File of the plugin`} onChange={e => { void pick(e.target.files?.[0]); e.target.value = '' }} />
      {!asked && <div className="setting-actions"><button type="button" onClick={() => file.current!.click()}>{t`Install from a file`}</button></div>}
    </section>
  )
}
