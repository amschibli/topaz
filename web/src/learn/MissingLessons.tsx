import { Copy, NotebookPen, X } from 'lucide-react'
import { useMemo, useState, useSyncExternalStore } from 'react'
import { addDays, dayDate, dayKey, type Occurrence } from '../calendar/events.ts'
import { hiddenCalendars } from '../calendar/hidden.ts'
import { findLesson } from '../calendar/lessons.ts'
import { useKept } from '../calendar/kept.ts'
import { outbox, useOutbox } from '../calendar/outbox.ts'
import { occurrencesOf } from '../calendar/useCalendar.ts'
import { toClipboard } from '../clipboard.ts'
import { locale, t } from '../i18n.ts'
import { settings, useSettings } from '../settings/store.ts'
import { clock } from '../time.ts'
import type { Vault } from '../vault.ts'
import type { Notice } from '../workspace/desk.ts'
import { BACK, missingLessons, type Missing } from './missing.ts'

const DATE = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short' })
const FEW = 5
interface Props { vault: Vault; dbName: string; onLesson: (o: Occurrence) => void; onNotice: (n: Notice) => void }

/** Lessons of the last two weeks without notes, for example after a few days in bed. */
export function MissingLessons({ vault, dbName, onLesson, onNotice }: Props) {
  const { noteKinds, noNotesFor, lessonsDone } = useSettings()
  useSyncExternalStore(vault.subscribe, () => `${vault.textVersion} ${vault.listVersion}`)
  const [all, setAll] = useState(false)
  const today = dayKey(new Date())
  const from = addDays(today, -BACK)
  const data = useKept(dbName, from, addDays(today, 1))
  const changes = useOutbox()
  const list = useMemo(() => {
    const hidden = hiddenCalendars()
    const events = occurrencesOf(outbox.over(data?.events ?? []).filter(f => !hidden.includes(f.calendar)), from, addDays(today, 1)).list
    return missingLessons(events, vault.notes, { kinds: noteKinds, now: Date.now(), never: noNotesFor, done: lessonsDone, find: o => findLesson(vault, o) })
  }, [data, changes, vault, vault.textVersion, vault.listVersion, noteKinds, noNotesFor, lessonsDone, today])
  if (!list.length) return null

  const day = (m: Missing) => DATE.format(m.event.start)
  const dismiss = (m: Missing) => {
    // Older ones no longer show up anyway.
    settings.set('lessonsDone', [...lessonsDone.filter(k => k.slice(0, 10) >= from), m.key])
    onNotice({ text: t`“${m.subject}” on ${day(m)} needs no notes.`, action: { label: t`Never for “${m.subject}”`, run: () => settings.set('noNotesFor', [settings.get().noNotesFor.trim(), m.subject.replaceAll(',', ' ')].filter(Boolean).join(', ')) } })
  }
  const copy = () => toClipboard([t`Hi! I missed these lessons. Could you send me your notes?`, '', ...[...list].reverse().map(m => `- ${m.subject}, ${day(m)}`)].join('\n'))
    .then(() => onNotice({ text: t`Copied, with a question for your notes. You can paste it into a message.` }), () => onNotice({ text: t`It could not be copied.` }))
  return (
    <section className="missing-lessons">
      <h2><NotebookPen />{t`Lessons without notes`}</h2>
      <ul className="note-links">{(all ? list : list.slice(0, FEW)).map(m => (
        <li key={m.key}>
          <button onClick={() => onLesson(m.event)} title={m.empty ? t`Open the empty note` : t`Create a note`}><span>{m.subject}</span><small>{[day(m), clock(m.event.start), m.empty && t`empty note`].filter(Boolean).join(' · ')}</small></button>
          <button className="icon" aria-label={t`${m.subject} on ${day(m)} needs no notes`} title={t`Needs no notes`} onClick={() => dismiss(m)}><X /></button>
        </li>
      ))}</ul>
      <div className="deck-actions">
        {list.length > FEW && !all && <button onClick={() => setAll(true)}>{t`${list.length - FEW} more`}</button>}
        <button className="with-icon" onClick={() => void copy()}><Copy />{t`Ask someone for notes`}</button>
      </div>
    </section>
  )
}
