import { CloudUpload } from 'lucide-react'
import { t } from '../i18n.ts'
import { isStuck, outbox, useOutbox } from './outbox.ts'

/** On every page, but only if the user has to decide something. */
export function OutboxNotice({ onShow }: { onShow: () => void }) {
  const n = useOutbox().filter(isStuck).length
  if (!n) return null
  return (
    <div className="notice" role="alert">
      <span>{n === 1 ? t`One of your changes to the calendar needs a decision.` : t`${n} of your changes to the calendar need a decision.`}</span>
      <button onClick={onShow}>{t`Look at it`}</button>
    </div>
  )
}
/** How many changes wait for a connection. */
export function OutboxLine() {
  const n = useOutbox().filter(c => !c.sent && !isStuck(c)).length
  if (!n) return null
  return <p className="unsent" role="status"><CloudUpload />{n === 1 ? t`1 change is only on this device and waits for a connection.` : t`${n} changes are only on this device and wait for a connection.`}{outbox.problem && ` (${outbox.problem})`}</p>
}
