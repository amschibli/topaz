import { useEffect, useMemo, useRef, useState } from 'react'
import { formatDate } from '../../../shared/dates.ts'
import { addDays, dayDate } from '../calendar/events.ts'
import { hiddenCalendars } from '../calendar/hidden.ts'
import { occurrencesOf, useCalendar } from '../calendar/useCalendar.ts'
import { render } from '../cards/markdown.ts'
import { useReviewCounts } from '../cards/log.ts'
import { linksFor } from '../embeds.ts'
import type { Expiry } from '../expiry.ts'
import { isInside } from '../files.ts'
import { Html } from '../Html.tsx'
import { t } from '../i18n.ts'
import { useSettings } from '../settings/store.ts'
import type { Groups } from '../tasks/tasks.ts'
import { clock, firstWeekday, weekNumber } from '../time.ts'
import type { Vault } from '../vault.ts'
import type { VaultSettings } from '../vaultSettings.ts'
import { errorText } from '../workspace/desk.ts'
import { lastDays } from './journal.ts'
import { reviewText } from './review.ts'

interface Props { vault: Vault; dbName: string; settings: VaultSettings; tasks: Groups; expiries: Expiry[]; today: string; onOpen: (path: string) => void; onClose: () => void }

export const reviewPath = (folder: string, first: string) => [folder.trim().replace(/^\/+|\/+$/g, ''), formatDate(dayDate(addDays(first, 3)), 'GGGG-[W]WW') + '.md'].filter(Boolean).join('/')

/** The week at a glance. It becomes a note only when the user saves it. */
export function WeekReview({ vault, dbName, settings, tasks, expiries, today, onOpen, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const prefs = useSettings()
  const counts = useReviewCounts(dbName)
  const since = (dayDate(today).getDay() + 7 - firstWeekday()) % 7
  // In the first days of a week, there is more to say about the last one.
  const [back, setBack] = useState(since < 3 ? 1 : 0)
  const [error, setError] = useState('')
  const first = addDays(today, -since - back * 7)
  const { data, error: problem } = useCalendar(dbName, addDays(first, 7), addDays(first, 14), 'samidian-events:')
  useEffect(() => { ref.current!.showModal() }, [])

  const path = reviewPath(prefs.reviewFolder, first)
  const there = [...vault.notes.keys()].find(p => p.toLowerCase() === path.toLowerCase())
  const waiting = !data && !problem
  const text = useMemo(() => {
    if (waiting) return ''
    const skipped = [settings.templates.folder || 'Templates', ...prefs.ignoreTaskFolders.split(',')].map(f => f.trim().replace(/^\/+|\/+$/g, '').toLowerCase()).filter(Boolean)
    const hidden = hiddenCalendars()
    const events = data && occurrencesOf((data.events).filter(f => !hidden.includes(f.calendar)), addDays(first, 7), addDays(first, 14)).list.filter(o => !o.cancelled)
      .map(o => ({ day: o.firstDay < addDays(first, 7) ? addDays(first, 7) : o.firstDay, time: o.allDay ? '' : clock(o.start), title: o.title.replace(/\s+/g, ' ').trim() || t`Untitled` }))
    return reviewText({
      first, today, week: weekNumber(dayDate(addDays(first, 3))), notes: vault.notes.values(), skip: p => skipped.some(f => isInside(p.toLowerCase(), f)), tasks,
      days: lastDays(vault.notes, settings.daily, 14, dayDate(today)), counts, plans: prefs.plans, expiries, events: data?.calendars === null ? [] : events, link: p => `[[${vault.links.linkText(p, path)}]]`,
    })
  }, [waiting, data, first, today, tasks, counts, expiries, path, vault.textVersion, prefs, settings])
  const links = useMemo(() => linksFor(vault, path), [vault, path])

  const save = () => {
    try { vault.create(path, text) } catch (e) { return setError(errorText(e)) }
    onClose()
    onOpen(path)
  }
  return (
    <dialog ref={ref} className="summary week-review" onClose={onClose}>
      <form onSubmit={e => { e.preventDefault(); if (there) { onClose(); onOpen(there) } else save() }}>
        <h2>{t`Weekly review`}</h2>
        <label>{t`Week`}<select value={back} autoFocus onChange={e => setBack(Number(e.target.value))}><option value={0}>{t`This week`}</option><option value={1}>{t`Last week`}</option></select></label>
        {there ? <p>{t`There is a review of this week already.`}</p> : waiting ? <p className="muted" role="status">{t`Loading events…`}</p> : <Html className="md summary-text" html={render(text, links)} />}
        {!there && prefs.doneDate !== 'always' && <small className="muted">{t`Done tasks can only be listed if they have the day on which they were ticked. Settings, Calendar and tasks can add it to all of them.`}</small>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" onClick={onClose}>{t`Cancel`}</button>
          <button className="primary" disabled={!there && waiting}>{there ? t`Open` : t`Save as a note`}</button>
        </div>
      </form>
    </dialog>
  )
}
