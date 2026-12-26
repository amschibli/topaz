import { useEffect, useState } from 'react'
import { t } from '../i18n.ts'

/** Sent to the window when the user has logged in again after the session ended. */
export const LOGGED_IN = 'samidian-login'

/** Loads something when it is first shown, and once more after a new login. */
export function useLoad(load: () => Promise<unknown>, { fail, setMessage }: Pick<ReturnType<typeof useAction>, 'fail' | 'setMessage'>) {
  useEffect(() => {
    const run = () => { load().then(() => setMessage(null), fail) }
    run()
    window.addEventListener(LOGGED_IN, run)
    return () => window.removeEventListener(LOGGED_IN, run)
  }, [])
}

/** Runs something that takes a moment, and says how it went. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null)
  const fail = (e: unknown) => setMessage({ text: e instanceof Error ? e.message : t`Something went wrong`, error: true })
  async function run(fn: () => Promise<string | void>) {
    setBusy(true)
    setMessage(null)
    try { const text = await fn(); if (text) setMessage({ text }) } catch (e) { fail(e) } finally { setBusy(false) }
  }
  return { busy, message, setMessage, run, fail }
}
