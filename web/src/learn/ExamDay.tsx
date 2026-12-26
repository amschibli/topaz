import { useEffect, useSyncExternalStore } from 'react'
import { questionsOf } from '../cards/deck.ts'
import type { CardConfig } from '../cards/useCardSettings.ts'
import { settings, useSettings } from '../settings/store.ts'
import type { Vault } from '../vault.ts'
import { startOfDay } from './plans.ts'

/** Notes once a day how many new cards each exam had in the morning. All devices share it, so they agree on what is left for today. */
export function ExamDay({ vault, config, day }: { vault: Vault; config: CardConfig; day: string }) {
  const { plans, examStart } = useSettings()
  const synced = useSyncExternalStore(vault.subscribe, () => vault.state.kind === 'synced')
  useEffect(() => {
    if (!synced || !config.settings || config.problem) return
    const next = () => startOfDay(plans, questionsOf(vault, config.settings!), day, settings.get().examStart)
    if (!next()) return
    let gone = false
    // Another device may have been first. Without an answer of the server it is left for later.
    void settings.sync().then(ok => {
      const start = ok && !gone && next()
      if (start) settings.set('examStart', start)
    })
    return () => { gone = true }
  }, [vault, synced, config.settings, config.problem, day, plans, examStart])
  return null
}
