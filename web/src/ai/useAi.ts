import { t } from '../i18n.ts'
import { useEffect, useState } from 'react'
import { api, type AiStatus, type AiStyle } from '../api.ts'
import { settings } from '../settings/store.ts'

/** The answer settings of now. A conversation keeps those it started with. */
export function aiStyle(spoken = false): AiStyle {
  const s = settings.get()
  return { length: s.aiLength, effort: s.aiEffort, language: s.aiLanguage, instructions: s.aiInstructions, spoken }
}

/** Whether an AI is set up. Null while that is not known. */
export function useAiReady(): { ready: boolean | null; problem: string; status: AiStatus | null; use: (id: string) => Promise<void> } {
  const [status, setStatus] = useState<AiStatus | null>(null)
  const [problem, setProblem] = useState('')
  useEffect(() => {
    const check = () => api.ai().then(s => { setStatus(s); setProblem('') }, e => setProblem(e instanceof Error ? e.message : t`Something went wrong`))
    void check()
    window.addEventListener('samidian-ai', check)
    window.addEventListener('online', check)
    return () => { window.removeEventListener('samidian-ai', check); window.removeEventListener('online', check) }
  }, [])
  const use = async (id: string) => {
    try { await api.useAi(id) } catch (e) { setProblem(e instanceof Error ? e.message : t`Something went wrong`) }
    window.dispatchEvent(new Event('samidian-ai'))
  }
  return { ready: status && !!status.ai, problem, status, use }
}
