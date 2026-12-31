import { useEffect, useState, useSyncExternalStore } from 'react'
import { toClipboard } from './clipboard.ts'
import { t } from './i18n.ts'
import type { Vault } from './vault.ts'

/** Stays for as long as this device cannot store anything, usually because it is full. What is not synced then is gone with the page. */
export function StorageNotice({ vault }: { vault: Vault }) {
  const count = useSyncExternalStore(vault.subscribe, () => (vault.storeFailed ? vault.unstored.length : -1))
  const [said, setSaid] = useState('')
  useEffect(() => { const timer = said && setTimeout(() => setSaid(''), 3000); return () => clearTimeout(timer || undefined) }, [said])
  if (count < 0) return null
  const copy = () => {
    const list = vault.unstored
    const text = list.length === 1 ? list[0]!.text : list.map(n => `<!-- ${n.path} -->\n\n${n.text.trimEnd()}\n`).join('\n')
    void toClipboard(text).then(() => setSaid(t`Copied`), () => setSaid(t`Not copied`))
  }
  return (
    <div className="notice" role="alert">
      <span>{t`Your changes cannot be stored on this device. Its storage may be full. Keep this page open until everything is synced, or copy your text to another place.`}</span>
      {count > 0 && <button onClick={copy}>{said || (count === 1 ? t`Copy the note` : t`Copy ${count} notes`)}</button>}
    </div>
  )
}
