import { useState } from 'react'
import { expiryText, type Expiry } from './expiry.ts'
import { t } from './i18n.ts'
import { dayName } from './when.ts'

/** Above a note whose date is near or over. */
export function ExpiryNotice({ list, today, onRenew }: { list: Expiry[]; today: string; onRenew: (day: string) => void }) {
  const [day, setDay] = useState<string | null>(null)
  const e = list[0]!
  const what = e.label ? `${e.label}: ` : ''
  return (
    <div className={`notice ${e.day < today ? 'over' : ''}`} role="group" aria-label={t`Expiry date`}>
      <span>{what + (e.day < today ? t`Ran out on ${dayName(e.day)} (${expiryText(e.day, today)}).` : t`Runs out on ${dayName(e.day)} (${expiryText(e.day, today)}).`)}{list.length > 1 && ' ' + (list.length === 2 ? t`One more in this note is near.` : t`${list.length - 1} more in this note are near.`)}</span>
      {e.alone && (day === null ? <button onClick={() => setDay('')}>{t`Renewed…`}</button> : (
        <form onSubmit={x => { x.preventDefault(); if (day > today) onRenew(day) }}>
          <label>{t`Valid until`} <input type="date" autoFocus required min={today} value={day} onChange={x => setDay(x.target.value)} /></label>
          <button className="primary">{t`Save`}</button>
        </form>
      ))}
    </div>
  )
}
