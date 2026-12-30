import { useEffect, useState, useSyncExternalStore } from 'react'
import { api } from './api.ts'
import { forgetMeaning, Meaning, type Near } from './meaning.ts'
import { passing, readQuery } from './search.ts'
import type { Settings } from './settings/schema.ts'
import type { Vault } from './vault.ts'

/** The index for the search by meaning, as long as it is turned on. */
export function useMeaning(vault: Vault, dbName: string, s: Settings): Meaning | null {
  const [meaning, setMeaning] = useState<Meaning | null>(null)
  useEffect(() => {
    const { meaningAi: ai, meaningModel: model } = s
    if (!ai || !model) { forgetMeaning(dbName).catch(() => { /* storage is blocked, so there is none */ }); return }
    const m = new Meaning(dbName, () => vault.notes.values(), (kind, texts, signal) => api.embed(ai, model, kind, texts, signal), { ai, model, hideSecrets: s.aiHideSecrets })
    let version = ''
    const look = () => { const now = `${vault.listVersion} ${vault.textVersion}`; if (now !== version) { m.touch(version ? undefined : 1500); version = now } }
    const online = () => m.touch(1500)
    look()
    const stop = vault.subscribe(look)
    window.addEventListener('online', online)
    setMeaning(m)
    return () => { stop(); window.removeEventListener('online', online); m.close(); setMeaning(null) }
  }, [vault, dbName, s.meaningAi, s.meaningModel, s.aiHideSecrets])
  return meaning
}
const noopSubscribe = () => () => {}
export const useMeaningState = (m: Meaning | null) => useSyncExternalStore(m?.subscribe ?? noopSubscribe, () => m?.state ?? null)

/** What is close to the text of the search, a moment after the last letter. */
export function useNear(m: Meaning | null, vault: Vault, query: string): { near: Near[]; problem: string } {
  const [found, setFound] = useState<{ near: Near[]; problem: string }>({ near: [], problem: '' })
  const done = useMeaningState(m)?.done
  useEffect(() => {
    if (!m || !readQuery(query).plain) { setFound({ near: [], problem: '' }); return }
    const stop = new AbortController()
    const timer = setTimeout(() => {
      m.near(readQuery(query).plain, passing(vault.notes.values(), query, { times: vault.times }), 6, stop.signal)
        .then(near => { if (!stop.signal.aborted) setFound({ near, problem: '' }) }, e => { if (!stop.signal.aborted) setFound({ near: [], problem: e instanceof Error ? e.message : String(e) }) })
    }, 350)
    return () => { clearTimeout(timer); stop.abort() }
  }, [m, vault, query, done])
  return found
}
