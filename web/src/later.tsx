import { lazy, Suspense, type ComponentType, type ReactNode } from 'react'
import { t } from './i18n.ts'

const parts: (() => Promise<unknown>)[] = []
/** A part of the app that is only loaded when it is needed, or when nothing else is going on. `waiting` is shown until then. */
export function later<P extends object>(load: () => Promise<ComponentType<P>>, waiting: ReactNode = null): ComponentType<P> {
  const get = async () => ({ default: await load() })
  const Part = lazy(get) as unknown as ComponentType<P>
  parts.push(get)
  return function Later(props: P) { return <Suspense fallback={waiting}><Part {...props} /></Suspense> }
}
/** For a whole page instead of a dialog. */
export const PageLoads = () => <p className="empty muted">{t`Loading…`}</p>

/** Loads what is still missing, one after the other, so that everything opens at once and works offline. */
export async function loadRest() {
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return
  for (const get of parts) {
    await new Promise<void>(done => { if ('requestIdleCallback' in window) requestIdleCallback(() => done(), { timeout: 2000 }); else setTimeout(done, 100) })
    try { await get() } catch { return /* offline; it is loaded when it is needed */ }
  }
}
