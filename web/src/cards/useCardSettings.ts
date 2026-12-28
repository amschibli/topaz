import { useMemo } from 'react'
import { t } from '../i18n.ts'
import { useSettings } from '../settings/store.ts'
import { api } from '../api.ts'
import { useStoredSettings } from '../vaultSettings.ts'
import { ownCardSettings, readSettings, unsupported, type CardSettings } from './settings.ts'

export interface CardConfig {
  /** Null until they were loaded once on this device. */
  settings: CardSettings | null
  /** Why cards must not be reviewed or changed. */
  problem: string | null
}

const load = async () => (await api.cardSettings()).settings

/** The settings of the Spaced Repetition plugin in the vault. */
export function useCardSettings(dbName: string): CardConfig {
  const { settings: stored, error } = useStoredSettings('topaz-cards:', dbName, load, readSettings)
  const { cardSchedule, cardTags, cardReviewTags, cardLeaveOut, cardInline, cardInlineBoth, cardLines, cardLinesBoth, cardFolders, cardBury } = useSettings()
  // Cards are kept for each such object, so it must not be another one every time.
  const settings = useMemo(() => {
    const s = stored && ownCardSettings(stored, { cardTags, cardReviewTags, cardLeaveOut, cardInline, cardInlineBoth, cardLines, cardLinesBoth, cardFolders, cardBury })
    return s && cardSchedule === 'fsrs' ? { ...s, algorithm: 'FSRS' } : s
  }, [stored, cardSchedule, cardTags, cardReviewTags, cardLeaveOut, cardInline, cardInlineBoth, cardLines, cardLinesBoth, cardFolders, cardBury])
  // Without the real settings, a wrong guess could write schedules the plugin does not expect.
  if (!settings) return { settings, problem: error ? t`The flashcard settings of your vault could not be loaded: ${error}` : null }
  return { settings, problem: unsupported(stored!) }
}
