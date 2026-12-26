import { useEffect, useMemo, useRef, useState } from 'react'
import { t } from '../i18n.ts'
import { differences, whenOf } from './differences.ts'
import { partsOf } from './events.ts'
import { isStuck, outbox, useOutbox, type Change } from './outbox.ts'

/** Lets the user decide about changes that met another change of the same event, or that the calendar does not take. */
export function OutboxDialog({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const list = useOutbox().filter(isStuck)
  const [busy, setBusy] = useState(false)
  useEffect(() => { ref.current!.showModal() }, [])
  useEffect(() => { if (!list.length && !busy) onClose() }, [list.length, busy])
  const run = async (work: () => unknown) => { setBusy(true); try { await work() } finally { setBusy(false) } }
  return (
    <dialog ref={ref} className="outbox wide" onClose={onClose}>
      <h2>{t`Changes to the calendar`}</h2>
      {list.map(c => <Question key={`${c.calendar}/${c.id}`} change={c} busy={busy} run={run} />)}
      <div className="actions"><button onClick={onClose}>{t`Later`}</button></div>
    </dialog>
  )
}

function Question({ change: c, busy, run }: { change: Change; busy: boolean; run: (work: () => unknown) => Promise<void> }) {
  const { title, when, rows } = useMemo(() => {
    try {
      const [first] = partsOf(c.ics ?? c.other?.ics ?? c.was ?? '')
      return { title: first!.title || t`Untitled`, when: whenOf(first!), rows: c.ics !== null && c.other ? differences(c.ics, c.other.ics) : c.ics === null && c.other && c.was ? differences(c.was, c.other.ics) : [] }
    } catch { return { title: t`Untitled`, when: '', rows: [] } }
  }, [c])
  const mine = () => void run(() => outbox.keepMine(c))
  const other = () => void run(() => outbox.drop(c))
  const [text, yes, no] = c.error ? [t`The calendar does not take your change: ${c.error}`, t`Try again`, t`Discard my change`]
    : c.other === null ? [t`You changed this event, but it was deleted in the calendar in the meantime.`, t`Put it back`, t`Leave it deleted`]
    : c.ics === null ? [t`You deleted this event, but it was changed in the calendar in the meantime.`, t`Delete it anyway`, t`Keep the event`]
    : [t`You changed this event, and it was changed in the calendar in the meantime as well.`, t`Keep mine`, t`Keep the one in the calendar`]
  return (
    <section>
      <h3>{title}</h3>
      {when && <p className="muted">{when}</p>}
      <p>{text}</p>
      {c.other && (rows.length ? (
        <table>
          <thead><tr><th /><th>{c.ics === null ? t`Before` : t`Yours`}</th><th>{t`In the calendar`}</th></tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i}><th>{r.what}</th><td>{r.mine}</td><td>{r.other}</td></tr>)}</tbody>
        </table>
      ) : <p className="muted">{t`Title, time, place and notes are the same. Something else is different, such as a reminder or the guests.`}</p>)}
      <div className="deck-actions"><button disabled={busy} onClick={mine}>{yes}</button><button disabled={busy} onClick={other}>{no}</button></div>
    </section>
  )
}
