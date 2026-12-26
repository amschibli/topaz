import { Timer } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { t } from '../i18n.ts'
import { remindFocus } from '../reminders/push.ts'
import { chime, minutesOf, takeFocus, useFocus } from './focus.ts'

/** Shows the time left on every page, and ends the timer. */
export function FocusBar({ dbName, onEnd }: { dbName: string; onEnd: (minutes: number, topic: string, at: Date, complete: boolean) => void }) {
  const focus = useFocus(dbName)
  const [now, setNow] = useState(Date.now)
  const end = useRef(onEnd)
  end.current = onEnd
  useEffect(() => {
    if (!focus) return
    const tick = () => {
      const over = focus.from + focus.minutes * 60_000
      setNow(Date.now())
      if (Date.now() < over) return
      const f = takeFocus(dbName)
      if (!f) return
      chime()
      end.current(f.minutes, f.topic, new Date(over), true)
    }
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [focus, dbName])
  if (!focus) return null
  const left = Math.max(0, Math.ceil((focus.from + focus.minutes * 60_000 - now) / 1000))
  return (
    <div className="focus-bar" role="timer" aria-label={t`Focus timer`}>
      <Timer />
      <strong>{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</strong>
      <span>{focus.topic || t`Focus`}</span>
      <button onClick={() => { const f = takeFocus(dbName); remindFocus(null); if (f) onEnd(minutesOf(f), f.topic, new Date(), false) }}>{t`Stop`}</button>
    </div>
  )
}
