import { useEffect, useState, useSyncExternalStore } from 'react'
import { FileTexts } from './fileTexts.ts'
import type { Settings } from './settings/schema.ts'
import type { Vault } from './vault.ts'

/** The texts of pictures and PDF files, for as long as this vault is open. */
export function useFileTexts(vault: Vault, dbName: string, s: Settings): FileTexts {
  const [texts, setTexts] = useState(() => new FileTexts(vault, dbName))
  useEffect(() => {
    const f = new FileTexts(vault, dbName)
    setTexts(f)
    void f.start()
    let version = vault.listVersion
    const stop = vault.subscribe(() => { if (vault.listVersion !== version) { version = vault.listVersion; f.touch() } })
    const seen = () => { if (document.visibilityState === 'visible') { void f.pull().catch(() => {}); f.touch() } }
    document.addEventListener('visibilitychange', seen)
    return () => { stop(); document.removeEventListener('visibilitychange', seen); f.close() }
  }, [vault, dbName])
  texts.options = { ai: s.readAi, model: s.readModel, auto: s.readNew, pdfs: s.readPdfs }
  useEffect(() => { texts.touch() }, [texts, s.readAi, s.readModel, s.readNew, s.readPdfs])
  return texts
}
/** Draws again when a text was read. */
export const useTextsVersion = (f: FileTexts) => useSyncExternalStore(f.subscribe, () => f.version)
export const useReadState = (f: FileTexts) => useSyncExternalStore(f.subscribe, () => f.state)
