import { useEffect, useState } from 'react'
import { api, type Login } from './api.ts'
import { t } from './i18n.ts'
import { deviceName } from './settings/Devices.tsx'
import { when } from './when.ts'

const OFTEN = 5 * 60_000
/** Logins the user knows, answered on a device that is new itself. It cannot vouch for others, so it only stops asking. */
const ANSWERED = 'samidian-logins'
const answered = (): string[] => { try { return JSON.parse(localStorage.getItem(ANSWERED) ?? '[]') as string[] } catch { return [] } }
const answer = (id: string) => { try { localStorage.setItem(ANSWERED, JSON.stringify([...answered(), id].slice(-20))) } catch { /* no space; it asks again */ } }

/** Asks whether a login on another device was the user. A device only asks about those that came after its own. */
export function LoginNotice({ onSettings }: { onSettings: () => void }) {
  const [list, setList] = useState<Login[]>([])
  const [gone, setGone] = useState<string | null>(null)
  const [known, setKnown] = useState(false)
  useEffect(() => {
    let last = 0
    const load = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < OFTEN) return
      last = Date.now()
      // Offline, there is nothing to ask.
      api.logins().then(all => { const here = all.find(l => l.here); const old = answered(); setKnown(!!here?.known); setList(all.filter(l => !l.known && !l.here && l.created > (here?.created ?? Infinity) && !old.includes(l.id))) }, () => {})
    }
    load()
    const timer = setInterval(load, OFTEN)
    document.addEventListener('visibilitychange', load)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', load) }
  }, [])
  const l = list[0]
  const done = async (work: Promise<unknown>, name: string | null) => { try { await work; setList(x => x.slice(1)); setGone(name) } catch { /* it stays, to try again */ } }
  if (gone) {
    return (
      <div className="notice" role="alert">
        <span>{t`${gone} is logged out. Someone may know your password, so change it now and remove all keys.`}</span>
        <button onClick={() => { setGone(null); onSettings() }}>{t`Change password`}</button>
        <button onClick={() => setGone(null)}>{t`Dismiss`}</button>
      </div>
    )
  }
  if (!l) return null
  return (
    <div className="notice" role="alert">
      <span>{t`New login: ${deviceName(l)}, ${when(l.created)}, from ${l.address}. Was this you?`}</span>
      <button onClick={() => void done(known ? api.knowLogin(l.id) : Promise.resolve(answer(l.id)), null)}>{t`Yes`}</button>
      <button onClick={() => void done(api.endLogin(l.id), deviceName(l))}>{t`No, log it out`}</button>
    </div>
  )
}
