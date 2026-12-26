import { t } from './i18n.ts'
import { useEffect, useState } from 'react'
import { COPIES } from './calendar/kept.ts'
import { KEY as OUTBOX } from './calendar/outbox.ts'
import type { Settings } from './settings/schema.ts'

/** The settings of Obsidian that Topaz follows. See server/src/vaultSettings.ts. */
export interface VaultSettings {
  attachmentFolder: string
  daily: { folder: string; format: string; template: string }
  templates: { folder: string; dateFormat: string; timeFormat: string }
}

/** Samidian is what the app was called before. The names stay, because what is stored on the devices would be lost otherwise. */
const PREFIXES = [...COPIES, OUTBOX, 'samidian-cards:', 'samidian-vault:', 'samidian-coming:', 'samidian-recent:', 'samidian-last:', 'samidian-reviews:', 'samidian-secrets:', 'samidian-focus:', 'samidian-push:', 'samidian-exam:', 'samidian-folds:', 'samidian-tabs:', 'samidian-pdf:', 'samidian-listen:']
export const forgetSettings = (dbName: string) => { for (const p of PREFIXES) { localStorage.removeItem(p + dbName); sessionStorage.removeItem(p + dbName) } }

/** Settings from the vault, with a copy on this device for offline use. Null until they were loaded once. */
export function useStoredSettings<T>(prefix: string, dbName: string, fetchRaw: () => Promise<unknown>, read: (raw: unknown) => T): { settings: T | null; error: string } {
  const key = prefix + dbName
  const [settings, setSettings] = useState<T | null>(() => {
    try {
      const text = localStorage.getItem(key)
      return text ? read(JSON.parse(text)) : null
    } catch { return null }
  })
  const [error, setError] = useState('')
  useEffect(() => {
    let gone = false
    const load = async () => {
      try {
        const next = read(await fetchRaw())
        if (gone) return
        setError('')
        // Keeps the same object if nothing changed, so nothing is computed again.
        setSettings(old => (JSON.stringify(old) === JSON.stringify(next) ? old : next))
        localStorage.setItem(key, JSON.stringify(next))
      } catch (e) { if (!gone) setError(e instanceof Error ? e.message : t`Something went wrong`) }
    }
    const visible = () => { if (document.visibilityState === 'visible') void load() }
    void load()
    window.addEventListener('online', load)
    document.addEventListener('visibilitychange', visible)
    return () => { gone = true; window.removeEventListener('online', load); document.removeEventListener('visibilitychange', visible) }
  }, [key])
  return { settings, error }
}

/** The settings that apply: those of Obsidian, or the user's own. */
export function effectiveSettings(vault: VaultSettings | null, s: Settings): VaultSettings | null {
  if (!s.ownFolders) return vault
  const clean = (f: string) => f.trim().replace(/^\/+|\/+$/g, '')
  return {
    attachmentFolder: s.attachmentFolder.trim(),
    daily: { folder: clean(s.dailyFolder), format: clean(s.dailyFormat) || 'YYYY-MM-DD', template: clean(s.dailyTemplate) },
    templates: { folder: clean(s.templateFolder), dateFormat: vault?.templates.dateFormat ?? 'YYYY-MM-DD', timeFormat: vault?.templates.timeFormat ?? 'HH:mm' },
  }
}

/** Folder for new attachments of a note, as set in Obsidian. */
export function attachmentFolder(setting: string, noteFolder: string): string {
  const clean = (s: string) => s.replace(/^\/+|\/+$/g, '')
  if (!setting.startsWith('./')) return clean(setting)
  return [noteFolder, clean(setting.slice(2))].filter(Boolean).join('/')
}
