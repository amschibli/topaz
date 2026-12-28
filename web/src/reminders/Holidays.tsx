import { X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { locale, t } from '../i18n.ts'
import { settings, useSettings } from '../settings/store.ts'
import { isNight } from './quiet.ts'

const DATE = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

/** Days without reminders. */
export function Holidays() {
  const s = useSettings()
  const [name, setName] = useState('')
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(today)
  const add = (e: FormEvent) => {
    e.preventDefault()
    settings.set('holidays', [...s.holidays.filter(h => h.to >= today()), { name: name.trim() || t`Holidays`, from, to: to < from ? from : to }].sort((a, b) => a.from.localeCompare(b.from)))
    setName('')
  }
  return (
    <section className="beyond-simple">
      <h3>{t`Holidays`}</h3>
      {s.remindTime !== 'off' && isNight(s.remindTime, s) && <p className="muted">{t`The overview of the day is set to ${s.remindTime}, which is in the quiet time. It comes at ${s.quietTo} instead.`}</p>}
      {s.remindEvening !== 'off' && isNight(s.remindEvening, s) && <p className="muted">{t`The reminder in the evening is set to ${s.remindEvening}, which is in the quiet time. It does not come.`}</p>}
      {s.holidays.length > 0 ? (
        <ul className="holidays">{s.holidays.map(h => (
          <li key={h.name + h.from + h.to} className={h.to < today() ? 'muted' : ''}><span>{h.name}</span><small>{h.from === h.to ? DATE.format(Date.parse(h.from)) : DATE.formatRange(Date.parse(h.from), Date.parse(h.to))}</small>
            <button className="icon" aria-label={t`Remove ${h.name}`} onClick={() => settings.set('holidays', s.holidays.filter(x => x !== h))}><X /></button></li>
        ))}</ul>
      ) : <p className="muted">{t`No reminders come on these days, also none about exams.`}</p>}
      <form className="holiday-form" onSubmit={add}>
        <label>{t`Name`}<input value={name} maxLength={60} autoComplete="off" placeholder={t`Holidays`} onChange={e => setName(e.target.value)} /></label>
        <label>{t`First day`}<input type="date" value={from} required onChange={e => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value) }} /></label>
        <label>{t`Last day`}<input type="date" value={to} min={from} required onChange={e => setTo(e.target.value)} /></label>
        <button>{t`Add`}</button>
      </form>
    </section>
  )
}
