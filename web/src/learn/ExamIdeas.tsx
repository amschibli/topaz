import { useMemo } from 'react'
import { addDays, dayDate, dayKey, expand } from '../calendar/events.ts'
import { useCalendar } from '../calendar/useCalendar.ts'
import { t } from '../i18n.ts'
import type { Plan } from './plans.ts'

const EXAM = /exam|pr(?:ü|ue)fung|klausur|\btest\b|\bquiz|\bLAP\b/i
/** Events of the next three months that sound like an exam. */
export function ExamIdeas({ dbName, plans, onPick }: { dbName: string; plans: Plan[]; onPick: (name: string, date: string) => void }) {
  const today = dayKey(new Date())
  const to = addDays(today, 92)
  const { data } = useCalendar(dbName, today, to, 'samidian-exams:')
  const found = useMemo(() => {
    const seen = new Set(plans.map(p => p.date + p.name))
    return (data?.events ?? []).filter(f => EXAM.test(f.ics)).flatMap(f => { try { return expand(f, dayDate(today), dayDate(to)) } catch { return [] } })
      .filter(o => EXAM.test(o.title) && !o.cancelled && o.firstDay >= today).sort((a, b) => a.firstDay.localeCompare(b.firstDay))
      .filter(o => { const key = o.firstDay + o.title; return !seen.has(key) && !!seen.add(key) }).slice(0, 5)
  }, [data, plans, today, to])
  if (!found.length) return null
  return (
    <div className="exam-ideas">
      <span className="muted">{t`From your calendar:`}</span>
      {found.map(o => <button key={o.key} onClick={() => onPick(o.title, o.firstDay)}>{o.title} <small className="muted">{o.firstDay}</small></button>)}
    </div>
  )
}
