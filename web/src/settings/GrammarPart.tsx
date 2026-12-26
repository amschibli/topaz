import { X } from 'lucide-react'
import { api } from '../api.ts'
import { t } from '../i18n.ts'
import type { Settings } from './schema.ts'
import { settings } from './store.ts'
import { useAction } from './useAction.ts'

/** Whether the server answers, and what the user does not want to be told about. */
export function GrammarPart({ s }: { s: Settings }) {
  const { busy, message, run } = useAction()
  if (!s.grammarUrl.trim()) return null
  const test = () => run(async () => {
    // The server reads the address from the settings, so they have to be there first.
    await settings.sync()
    const { languages } = await api.testGrammar()
    return t`It works. The server knows ${languages} languages.`
  })
  const chips = (title: string, key: 'grammarWords' | 'grammarOff') => s[key].length > 0 && (
    <details className="grammar-words">
      <summary>{title} ({s[key].length})</summary>
      <ul className="chips">{[...s[key]].sort((a, b) => a.localeCompare(b)).map(w => <li key={w}>{w}<button type="button" className="icon" aria-label={t`Remove ${w}`} onClick={() => settings.set(key, s[key].filter(x => x !== w))}><X /></button></li>)}</ul>
    </details>
  )
  return (
    <section>
      <h3>{t`Grammar server`}</h3>
      <div className="setting-actions"><button type="button" disabled={busy} onClick={() => void test()}>{busy ? t`Checking…` : t`Test the connection`}</button></div>
      {message && <p className={message.error ? 'error' : 'muted'} role="status">{message.text}</p>}
      {chips(t`Your dictionary`, 'grammarWords')}
      {chips(t`Rules that are off`, 'grammarOff')}
    </section>
  )
}
