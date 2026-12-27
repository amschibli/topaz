import { t } from '../i18n.ts'
import type { Item } from './chats.ts'

export type Allowed = 'once' | 'always' | 'no'
/** A tool of the user that the AI wants to use, with everything that goes there, and later what came back. */
export function ToolUse({ item, onDecide }: { item: Extract<Item, { kind: 'tool' }>; onDecide: (a: Allowed) => void }) {
  const { title, server, host, input, status, result } = item
  return (
    <section className={`change tool-use ${status === 'open' ? 'open' : ''}`} aria-label={t`Use of ${title}`}>
      <p><strong>{title}</strong> <span className="muted">{server} · {host}</span></p>
      {input ? <pre tabIndex={0} aria-label={t`What goes to the tool`}>{input}</pre> : <p className="muted">{t`Nothing goes to the tool except that it is used.`}</p>}
      {status === 'open' && <p>{t`The AI wants to use this tool. What it answers goes to the AI.`}</p>}
      {result !== undefined && <details><summary>{status === 'failed' ? t`What went wrong` : t`Answer`}</summary><pre tabIndex={0}>{result || t`(empty)`}</pre></details>}
      <div className="actions">
        {status === 'open' ? (
          <>
            <button onClick={() => onDecide('no')}>{t`Don’t allow`}</button>
            <button onClick={() => onDecide('always')}>{t`Always allow`}</button>
            <button className="primary" onClick={() => onDecide('once')}>{t`Allow`}</button>
          </>
        ) : <span className="muted" role={status === 'running' ? 'status' : undefined}>{{ running: t`Running…`, done: t`Used`, failed: t`Did not work`, rejected: t`Not allowed` }[status]}</span>}
      </div>
    </section>
  )
}
