import { t } from '../i18n.ts'
import { api } from '../api.ts'
import { useStoredSettings } from '../vaultSettings.ts'
import { readSettings, unsupported, type CardSettings } from './settings.ts'

export interface CardConfig {
  /** Null until they were loaded once on this device. */
  settings: CardSettings | null
  /** Why cards must not be reviewed or changed. */
  problem: string | null
}

const load = async () => (await api.cardSettings()).settings

/** The settings of the Spaced Repetition plugin in the vault. */
export function useCardSettings(dbName: string): CardConfig {
  const { settings, error } = useStoredSettings('samidian-cards:', dbName, load, readSettings)
  // Without the real settings, a wrong guess could write schedules the plugin does not expect.
  if (!settings) return { settings, problem: error ? t`The flashcard settings of your vault could not be loaded: ${error}` : null }
  return { settings, problem: unsupported(settings) }
}
