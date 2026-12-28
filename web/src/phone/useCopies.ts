import { useEffect, useRef } from 'react'
import type { Vault } from '../vault.ts'
import { copyNews, copyPlace, makeCopy } from './copies.ts'

/** Copies the notes once a day while the app is open. `tell` shows what the user has to do about it. */
export function useCopies(vault: Vault, ready: boolean, tell: (text: string) => void) {
  const say = useRef(tell)
  say.current = tell
  useEffect(() => {
    if (!copyPlace() || !ready) return
    const look = async () => {
      if (document.hidden) return
      await makeCopy(vault, false).catch(() => { /* it is in the news */ })
      const text = await copyNews(vault).catch(() => null)
      if (text) say.current(text)
    }
    // Not at once, so that the app starts quickly.
    const first = setTimeout(() => void look(), 5000)
    const timer = setInterval(() => void look(), 5 * 60_000)
    return () => { clearTimeout(first); clearInterval(timer) }
  }, [vault, ready])
}
