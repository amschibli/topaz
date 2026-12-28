import { useEffect, useMemo, useRef, useState } from 'react'
import { toClipboard } from '../clipboard.ts'
import { locale, t } from '../i18n.ts'
import { TIMES } from '../settings/schema.ts'
import { settings, useSettings } from '../settings/store.ts'
import { clock, firstWeekday } from '../time.ts'
import { isBusy, spanOf } from './day.ts'
import { addDays, dayDate, dayKey, type Occurrence } from './events.ts'
import { freeDays } from './free.ts'
import { freeText } from './freeText.ts'
import { hiddenCalendars } from './hidden.ts'
import { occurrencesOf, useCalendar } from './useCalendar.ts'
import { problemOf } from '../problem.ts'

const DATE = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' })
const DAY = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short' })
const RANGES = [['week', t`This week`], ['next', t`Next week`], ['7', t`The next 7 days`], ['14', t`The next 14 days`]] as const
type Range = (typeof RANGES)[number][0]

/** Free times as text, to answer when others want to meet. */
export function FreeDialog({ dbName, onClose }: { dbName: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const s = useSettings()
  const today = dayKey(new Date())
  const toNext = 7 - (new Date().getDay() + 7 - firstWeekday()) % 7
  // At the end of a week, everyone asks about the next one.
  const [range, setRange] = useState<Range>(toNext > 3 ? 'week' : 'next')
  const [least, setLeast] = useState('30')
  const { data, error } = useCalendar(dbName, today, addDays(today, 14), 'topaz-next:')
  /** Whole days that the user counts differently than usual. */
  const [other, setOther] = useState<ReadonlySet<string>>(new Set())
  const [edited, setEdited] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  useEffect(() => { ref.current!.showModal() }, [])

  const days = useMemo(() => {
    const [from, count] = range === 'week' ? [0, toNext] : range === 'next' ? [toNext, 7] : [0, Number(range)]
    return Array.from({ length: count }, (_, i) => addDays(today, from + i)).filter(d => d < addDays(today, 14))
  }, [range, today, toNext])
  const hidden = hiddenCalendars()
  const { list } = useMemo(() => occurrencesOf((data?.events ?? []).filter(f => !hidden.includes(f.calendar)), today, addDays(today, 14)), [data, today, hidden.join()])
  const whole = list.filter(o => o.allDay && !o.cancelled && o.lastDay >= days[0]! && o.firstDay <= days.at(-1)!)
  // Birthdays and the like say that they take no time.
  const counts = (o: Occurrence) => o.free === other.has(o.key)
  const busy = [...list.filter(isBusy), ...whole.filter(counts)].map(spanOf)
  const text = freeText(freeDays(days, busy, s, Number(least), Date.now()), d => DATE.format(dayDate(d)), clock)
  useEffect(() => { setEdited(null); setMessage('') }, [text])
  const left = (data?.calendars ?? []).filter(c => hidden.includes(c.id))
  const hour = (key: 'freeFrom' | 'freeTo', label: string) => <label>{label}<select value={s[key]} onChange={e => settings.set(key, e.target.value)}>{TIMES.map(([v, name]) => <option key={v} value={v}>{name}</option>)}</select></label>

  return (
    <dialog ref={ref} className="free-times" onClose={onClose}>
      <form onSubmit={async e => { e.preventDefault(); try { await toClipboard(edited ?? text); setMessage(t`Copied.`) } catch (x) { setMessage(problemOf(x)) } }}>
        <h2>{t`When am I free?`}</h2>
        <div className="pair">
          <label>{t`Days`}<select value={range} autoFocus onChange={e => setRange(e.target.value as Range)}>{RANGES.map(([v, name]) => <option key={v} value={v}>{name}</option>)}</select></label>
          <label>{t`At least`}<select value={least} onChange={e => setLeast(e.target.value)}>{['15', '30', '45', '60', '90', '120'].map(n => <option key={n} value={n}>{`${n} min`}</option>)}</select></label>
          {hour('freeFrom', t`From`)}
          {hour('freeTo', t`Until`)}
        </div>
        <label className="check"><input type="checkbox" checked={s.freeWeekend} onChange={e => settings.set('freeWeekend', e.target.checked)} />{t`Also on Saturday and Sunday`}</label>
        {whole.length > 0 && (
          <fieldset><legend>{t`I am away on these days`}</legend>
            {whole.map(o => <label key={o.key} className="check"><input type="checkbox" checked={counts(o)} onChange={() => setOther(old => { const n = new Set(old); if (!n.delete(o.key)) n.add(o.key); return n })} />{o.title || t`Untitled`} <span className="muted">{o.firstDay === o.lastDay ? DAY.format(o.start) : `${DAY.format(o.start)} – ${DAY.format(dayDate(o.lastDay))}`}</span></label>)}
          </fieldset>
        )}
        {!data && <p className="muted" role="status">{error || t`Loading events…`}</p>}
        {!!data?.failed.length && <p className="error">{t`These calendars could not be loaded, so the times may be wrong: ${data.failed.join(', ')}`}</p>}
        {data && error && <p className="error">{t`Events may be out of date: ${error}`}</p>}
        {data && data.calendars === null && <p className="error">{t`There are no calendars here yet. Add an account in the settings.`}</p>}
        {left.length > 0 && <p className="muted">{t`Calendars you have hidden are not counted: ${left.map(c => c.name).join(', ')}`}</p>}
        {data?.calendars && (text ? <label>{t`Text`}<textarea rows={Math.min(12, days.length + 3)} value={edited ?? text} onChange={e => setEdited(e.target.value)} /></label> : <p>{t`There is no free time on these days.`}</p>)}
        <div className="actions">
          <span className="first muted" role="status">{message}</span>
          <button type="button" onClick={onClose}>{t`Close`}</button>
          <button className="primary" disabled={!text || !data?.calendars}>{t`Copy`}</button>
        </div>
      </form>
    </dialog>
  )
}
