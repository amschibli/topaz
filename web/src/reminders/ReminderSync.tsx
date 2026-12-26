import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { api } from '../api.ts'
import { questionsOf } from '../cards/deck.ts'
import type { CardConfig } from '../cards/useCardSettings.ts'
import { useSettings } from '../settings/store.ts'
import type { Vault } from '../vault.ts'
import { TOO_OLD } from '../settings/backupWarning.ts'
import { t } from '../i18n.ts'
import { allExpiries, planExpiries } from '../expiry.ts'
import { eventNotes } from '../calendar/lessons.ts'
import { hiddenCalendars } from '../calendar/hidden.ts'
import { formatDate } from '../../../shared/dates.ts'
import { dayLines, planEvents, useComing } from './coming.ts'
import { planReminders } from './plan.ts'
import { keepPush, usePush } from './push.ts'
import { afterQuiet } from './quiet.ts'

/** Tells the server what to remind of on the next days, a moment after something changed. */
export function ReminderSync({ vault, dbName, config, templates }: { vault: Vault; dbName: string; config: CardConfig; templates?: string }) {
  const version = useSyncExternalStore(vault.subscribe, () => `${vault.textVersion} ${vault.listVersion} ${vault.state.kind === 'syncing' && !vault.notes.size}`)
  const push = usePush()
  const s = useSettings()
  const sent = useRef('')
  const [hour, setHour] = useState(0)
  useEffect(() => { void keepPush(dbName).catch(() => {}) }, [dbName])
  // Days go by in a window that stays open, and a failed try is repeated.
  useEffect(() => { const timer = setInterval(() => setHour(h => h + 1), 3600_000); return () => clearInterval(timer) }, [])
  const devices = push?.devices ?? 0
  // A device that was just turned on may follow after a time without reminders.
  useEffect(() => { sent.current = '' }, [devices])
  const today = formatDate(new Date(), 'YYYY-MM-DD')
  const coming = useComing(dbName, today, devices > 0 && (s.remindEvents || Object.keys(s.eventReminders).length > 0))
  const { remindEvents, remindLessons, reviewDay, eventReminders } = s
  const { remindTime, remindEvening, remindCards, remindExams, remindTasks, plans, examStart, ignoreTaskFolders, boardTasks, myNames, quietFrom, quietTo, quietDays, holidays } = s
  useEffect(() => {
    if (!devices || !config.settings || (vault.state.kind === 'syncing' && !vault.notes.size)) return
    const send = () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', hidden)
      const list = planReminders([...vault.notes.values()], config.problem ? [] : questionsOf(vault, config.settings!), config.problem ? null : config.settings,
        { remindTime, remindEvening, remindCards, remindExams, remindTasks, remindEvents, remindLessons, reviewDay, plans, examStart, ignoreTaskFolders, boardTasks, myNames, quietFrom, quietTo, quietDays, holidays }, new Date(), templates, {
          events: day => { const hidden = hiddenCalendars(); return dayLines((coming ?? []).filter(o => !hidden.includes(o.calendar)), day) },
          lessons: eventNotes(vault.notes.values(), today).filter(n => n.kind === 'lesson' && n.written).map(n => n.subject),
        })
      const text = JSON.stringify(list)
      if (text === sent.current) return
      sent.current = text
      api.setReminders('plan', list).catch(() => { sent.current = '' })
    }
    const timer = setTimeout(send, 3000)
    // On a phone the app may not get another chance.
    const hidden = () => { if (document.visibilityState === 'hidden') send() }
    document.addEventListener('visibilitychange', hidden)
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', hidden) }
  }, [version, devices, config.settings, config.problem, templates, hour, vault, remindTime, remindEvening, remindCards, remindExams, remindTasks, remindEvents, remindLessons, reviewDay, coming, today, plans, examStart, ignoreTaskFolders, boardTasks, myNames, quietFrom, quietTo, quietDays, holidays])
  const sentEvents = useRef('')
  useEffect(() => { sentEvents.current = '' }, [devices])
  useEffect(() => {
    // As long as the events are not known, those planned before stay.
    if (!devices || (!coming && Object.keys(eventReminders).length)) return
    const timer = setTimeout(() => {
      const list = planEvents(coming ?? [], eventReminders, { quietFrom, quietTo, quietDays, holidays }, Date.now())
      const text = JSON.stringify(list)
      if (text === sentEvents.current) return
      sentEvents.current = text
      api.setReminders('events', list).catch(() => { sentEvents.current = '' })
    }, 2000)
    return () => clearTimeout(timer)
  }, [devices, hour, coming, eventReminders, quietFrom, quietTo, quietDays, holidays])
  const sentExpiry = useRef('')
  useEffect(() => { sentExpiry.current = '' }, [devices])
  useEffect(() => {
    if (!devices || !vault.notes.size) return
    const timer = setTimeout(() => {
      const list = s.remindExpiry ? planExpiries(allExpiries(vault.notes.values(), Number(s.expiryDays), templates), new Date(), remindTime, { quietFrom, quietTo, quietDays, holidays }) : []
      const text = JSON.stringify(list)
      if (text === sentExpiry.current) return
      sentExpiry.current = text
      api.setReminders('expiry', list).catch(() => { sentExpiry.current = '' })
    }, 4000)
    return () => clearTimeout(timer)
  }, [version, devices, hour, vault, templates, s.remindExpiry, s.expiryDays, remindTime, quietFrom, quietTo, quietDays, holidays])
  // Written now, and put off by the server with each good backup. So it also arrives if backups just stop.
  useEffect(() => {
    if (!devices) return
    api.backup().then(b => {
      const now = Date.now()
      const at = afterQuiet(Math.max((b.last?.at ?? now) + TOO_OLD, b.last && now - b.last.at > TOO_OLD ? now + TOO_OLD / 2 : 0), { quietFrom, quietTo, quietDays, holidays })
      return api.setReminders('backup', b.on && s.backup !== 'off' && s.remindBackup ? [{ at, tag: 'backup', title: t`No backup for two days`, body: t`Topaz could not make one that can be read. Settings, Sync shows why.`, url: '#home' }] : [])
    }).catch(() => { /* next time */ })
  }, [devices, s.backup, s.remindBackup, quietFrom, quietTo, quietDays, holidays])
  return null
}
