import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { t } from './i18n.ts'
import { secretsOf } from './secrets.ts'
import { useSettings } from './settings/store.ts'
import type { Vault } from './vault.ts'

const KEY = 'samidian-secrets:'
/** How many findings the user accepted, for each note. Never the secrets themselves. */
function accepted(dbName: string): Record<string, number> {
  try { return (JSON.parse(localStorage.getItem(KEY + dbName) ?? '{}') as Record<string, number> | null) ?? {} } catch { return {} }
}

/** Says when the open note seems to contain a password, key or token. */
export function SecretNotice({ vault, dbName, path, onShow }: { vault: Vault; dbName: string; path: string; onShow: (at: { from: number; to: number }) => void }) {
  const { warnSecrets, aiHideSecrets } = useSettings()
  const version = useSyncExternalStore(vault.subscribe, () => vault.textVersion)
  // A half-typed word is no secret yet, so this waits for a pause.
  const [settled, setSettled] = useState(version)
  useEffect(() => { const timer = setTimeout(() => setSettled(version), 800); return () => clearTimeout(timer) }, [version])
  const [fine, setFine] = useState(() => accepted(dbName)[path] ?? 0)
  const found = useMemo(() => { const n = vault.notes.get(path); return n && warnSecrets ? secretsOf(n) : [] }, [vault, path, settled, warnSecrets])
  if (found.length <= fine) return null
  return (
    <div className="notice secret-notice" role="status">
      <span>{t`This note seems to contain a password, key or token.`} <small>{aiHideSecrets ? t`It is hidden from the AI.` : t`The AI can see it.`}</small></span>
      <button onClick={() => {
        // Looked up again, because the text may have moved.
        const now = secretsOf(vault.notes.get(path)!)
        const at = now[Math.min(fine, now.length - 1)]
        if (at) onShow(at)
      }}>{t`Show`}</button>
      <button onClick={() => {
        setFine(found.length)
        try { localStorage.setItem(KEY + dbName, JSON.stringify({ ...accepted(dbName), [path]: found.length })) } catch { /* no space; asks again next time */ }
      }}>{t`That is fine`}</button>
    </div>
  )
}
