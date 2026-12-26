import { TriangleAlert } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { locale, t, tasksText } from '../i18n.ts'
import { clock } from '../time.ts'
import { clashes, lanes } from './day.ts'
import { dayDate, dayKey, type Occurrence } from './events.ts'
import type { Drag, Ghost } from './useDrag.ts'

const DAY = 24 * 60
const WEEKDAY = new Intl.DateTimeFormat(locale, { weekday: 'short' })
const LONG = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' })
const minuteOf = (d: Date) => d.getHours() * 60 + d.getMinutes()
/** The moment at this minute of a day, also on the days with 23 or 25 hours. */
export const atMinute = (day: string, minute: number) => { const d = dayDate(day); d.setMinutes(minute); return d }

interface Props {
  days: string[]
  today: string
  /** The selected day. */
  day: string
  byDay: ReadonlyMap<string, Occurrence[]>
  /** How many tasks are due. */
  tasks: (day: string) => number
  color: (calendar: string) => CSSProperties
  canChange: (o: Occurrence) => boolean
  canAdd: boolean
  ghost: Ghost | null
  begin: (e: PointerEvent, d: Drag) => void
  wasDragged: () => boolean
  onDay: (day: string) => void
  onOpen: (o: Occurrence, day: string) => void
  onNew: (start: Date) => void
  onMove: (o: Occurrence, start: Date, end: Date) => void
}

/** Days next to each other, with their hours. */
export function WeekView({ days, today, day, byDay, tasks, color, canChange, canAdd, ghost, begin, wasDragged, onDay, onOpen, onNew, onMove }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(timer) }, [])
  // Begins with the first event, or with the morning.
  useLayoutEffect(() => {
    const first = Math.min(8 * 60, ...days.flatMap(d => (byDay.get(d) ?? []).filter(o => !o.allDay && o.firstDay === d).map(o => minuteOf(o.start))))
    const el = box.current!
    el.scrollTop = Math.max(0, (first - 30) / DAY * el.querySelector('.hours-day')!.getBoundingClientRect().height)
  }, [])
  const columns = useMemo(() => days.map(d => {
    const all = byDay.get(d) ?? []
    const timed = all.filter(o => !o.allDay && !(o.firstDay < d && o.lastDay > d))
    const parts = timed.map(o => {
      const start = o.firstDay < d ? 0 : minuteOf(o.start)
      return { o, start, end: o.lastDay > d ? DAY : Math.max(start, o.end > o.start && !minuteOf(o.end) ? DAY : minuteOf(o.end)) }
    })
    // Short events need some height to be read, so what follows at once goes next to them.
    const place = lanes(parts.map(p => ({ start: p.start, end: Math.max(p.end, p.start + 20) })))
    return { day: d, whole: all.filter(o => !timed.includes(o)), parts: parts.map((p, i) => ({ ...p, ...place[i]! })), clash: clashes(all) }
  }), [days, byDay])
  const top = (minute: number) => `${minute / DAY * 100}%`

  return (
    <div className="hours" ref={box} style={{ '--days': days.length, ...(clock(new Date(2000, 0, 1, 11)).length > 5 && { '--scale': '64px' }) } as CSSProperties}>
      <div className="hours-head">
        <span />
        {columns.map(c => {
          const due = tasks(c.day)
          return (
            <div key={c.day} className={`${c.day === today ? 'today' : ''} ${c.day === day ? 'selected' : ''}`}>
              <button className="hours-date" aria-pressed={c.day === day} aria-label={LONG.format(dayDate(c.day))} onClick={() => onDay(c.day)}><span>{WEEKDAY.format(dayDate(c.day))}</span> <strong>{Number(c.day.slice(8))}</strong></button>
              {c.whole.map(o => <button key={o.key} className={`day-item ${o.cancelled ? 'cancelled' : ''}`} style={color(o.file.calendar)} onClick={() => onOpen(o, c.day)}>{o.title || t`Untitled`}</button>)}
              {due > 0 && <button className="day-item due" onClick={() => onDay(c.day)}>{tasksText(due)}</button>}
            </div>
          )
        })}
      </div>
      <div className="hours-body">
        <div className="hours-scale" aria-hidden="true">{Array.from({ length: 23 }, (_, i) => <span key={i} style={{ top: top((i + 1) * 60) }}>{clock(new Date(2000, 0, 1, i + 1))}</span>)}</div>
        {columns.map(c => (
          <div key={c.day} className={`hours-day ${c.day === today ? 'today' : ''}`} data-day={c.day} onClick={e => {
            if (!canAdd || e.target !== e.currentTarget || wasDragged()) return
            const r = e.currentTarget.getBoundingClientRect()
            onNew(atMinute(c.day, Math.min(DAY - 30, Math.floor((e.clientY - r.top) / r.height * DAY / 30) * 30)))
          }}>
            {c.parts.map(({ o, start, end, lane, of }) => {
              const others = c.clash.get(o.key)
              const warning = others && t`At the same time: ${[...new Set(others.map(x => x.title || t`Untitled`))].join(', ')}`
              const unsent = o.file.waiting && t`Not in the calendar yet`
              const title = o.title || t`Untitled`
              const movable = canChange(o) && o.firstDay === c.day
              const length = Math.round((o.end.getTime() - o.start.getTime()) / 60_000)
              const drop = (g: Ghost) => { if (g.day !== c.day || g.start !== start || g.end !== start + length) onMove(o, atMinute(g.day, g.start), atMinute(g.day, g.end)) }
              return (
                <button key={o.key} className={`hours-event ${o.cancelled ? 'cancelled' : ''} ${movable ? 'movable' : ''} ${end - start < 40 ? 'short' : ''} ${ghost && ghost.key === o.key ? 'moving' : ''} ${o.end < now ? 'past' : ''} ${o.file.waiting ? 'waiting' : ''}`}
                  style={{ ...color(o.file.calendar), top: top(start), height: top(end - start), left: `${lane / of * 100}%`, width: `${100 / of}%` }}
                  aria-label={[title, `${clock(o.start)} – ${clock(o.end)}`, o.location, warning, unsent].filter(Boolean).join(', ')} title={[warning, unsent].filter(Boolean).join('\n') || undefined}
                  onClick={() => { if (!wasDragged()) onOpen(o, c.day) }}
                  onPointerDown={e => {
                    if (!movable) return
                    const r = e.currentTarget.parentElement!.getBoundingClientRect()
                    const grab = (e.clientY - r.top) / r.height * DAY - start
                    begin(e, { key: o.key, title, length, grab, drop, ...((e.target as Element).classList.contains('grip') && { only: { day: c.day, start } }) })
                  }}>
                  <strong>{others && <TriangleAlert />}{title}</strong>
                  <span>{clock(o.start)}{o.location && ` · ${o.location}`}</span>
                  {movable && o.lastDay === c.day && <i className="grip" />}
                </button>
              )
            })}
            {ghost?.day === c.day && <div className="hours-event ghost" style={{ top: top(ghost.start), height: top(Math.min(DAY, ghost.end) - ghost.start) }}><strong>{ghost.title}</strong><span>{clock(atMinute(c.day, ghost.start))} – {clock(atMinute(c.day, ghost.end))}</span></div>}
            {c.day === dayKey(now) && <div className="hours-now" style={{ top: top(minuteOf(now)) }} />}
          </div>
        ))}
      </div>
    </div>
  )
}
