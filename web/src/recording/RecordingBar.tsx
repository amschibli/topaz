import { Pause, Play, Square } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { t } from '../i18n.ts'
import { nameOf } from '../links.ts'
import { recorder } from './recorder.ts'

export const clock = (s: number) => { const n = Math.floor(s); const m = Math.floor(n / 60) % 60; return (n >= 3600 ? `${Math.floor(n / 3600)}:${String(m).padStart(2, '0')}` : String(m)) + ':' + String(n % 60).padStart(2, '0') }

interface Props { /** Whether others are there too, who have to agree. */ isMeeting: (note: string) => boolean; vault: string; onSave: (file: File, note: string | null) => Promise<void>; onDiscard: (run: () => void) => void }

/** Shows on every page that a recording goes on. Also offers what is left of one that never ended. */
export function RecordingBar({ isMeeting, vault, onSave, onDiscard }: Props) {
  const s = useSyncExternalStore(recorder.subscribe, () => recorder.state)
  const [, tick] = useState(0)
  useEffect(() => { void recorder.look(vault) }, [vault])
  useEffect(() => {
    if (s.status !== 'recording') return
    const i = setInterval(() => tick(n => n + 1), 500)
    // Closing the window by mistake would end it.
    const ask = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', ask)
    return () => { clearInterval(i); window.removeEventListener('beforeunload', ask) }
  }, [s.status])
  if (s.status === 'idle' && !s.lost) return s.problem ? <div className="notice" role="alert"><span>{s.problem}</span><button onClick={() => recorder.dismiss()}>{t`Dismiss`}</button></div> : null
  const running = s.status === 'recording'
  if (s.status === 'idle') {
    return (
      <div className="notice" role="status">
        <span>{t`A recording (${clock(s.lost!.seconds)}) was not saved.`} {s.problem}</span>
        <button onClick={() => void recorder.save(onSave)}>{t`Save`}</button>
        <button onClick={() => onDiscard(() => void recorder.discard())}>{t`Discard`}</button>
      </div>
    )
  }
  return (
    <div className="notice recording" role="group" aria-label={t`Recording`}>
      <i className={running ? 'on' : ''} aria-hidden="true" />
      <time>{clock(recorder.seconds())}</time>
      <span>{s.problem || (s.status === 'paused' ? t`Paused` : s.status === 'saving' ? t`Saving…` : s.status === 'starting' ? t`Waiting for the microphone…` : s.note ? t`Goes to “${nameOf(s.note)}”` : t`Goes to your quick notes`)}{!!s.note && isMeeting(s.note) && <small>{t`Everyone in the meeting has to agree to the recording.`}</small>}</span>
      {running && <button className="icon" aria-label={t`Pause`} title={t`Pause`} onClick={() => recorder.pause()}><Pause /></button>}
      {s.status === 'paused' && <button className="icon" aria-label={t`Go on`} title={t`Go on`} onClick={() => recorder.resume()}><Play /></button>}
      {(running || s.status === 'paused') && <>
        <button onClick={() => onDiscard(() => void recorder.discard())}>{t`Discard`}</button>
        <button className="primary" onClick={() => void recorder.save(onSave)}><Square aria-hidden="true" /> {t`Stop and save`}</button>
      </>}
    </div>
  )
}
