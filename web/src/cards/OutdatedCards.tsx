import { useState } from 'react'
import { t } from '../i18n.ts'
import { nameOf } from '../links.ts'
import { cardLine } from './exam.ts'
import type { Change, Outdated } from './outdated.ts'
import { keepAsRight } from './useOutdated.ts'

export function ChangedText({ change }: { change: Change }) {
  return (
    <div className="changed-text">
      {change.before.map((l, i) => <p key={'b' + i}><del aria-label={t`Before: ${l}`}>− {l}</del></p>)}
      {change.after.map((l, i) => <p key={'a' + i}><ins aria-label={t`Now: ${l}`}>+ {l}</ins></p>)}
      {!change.after.length && <p className="muted">{t`This is no longer in the note.`}</p>}
    </div>
  )
}

/** Cards whose note has changed since they were written. */
export function OutdatedCards({ list, onOpen }: { list: Outdated[]; onOpen: (path: string, at: { from: number; to: number }) => void }) {
  const [all, setAll] = useState(false)
  if (!list.length) return null
  return (
    <section className="outdated" aria-label={t`Perhaps outdated`}>
      <h2>{t`Perhaps outdated`} <span className="muted">{list.length}</span></h2>
      <p className="muted">{t`The note says something else than when these cards were written. Change a card if it is no longer right.`}</p>
      <ul>
        {list.slice(0, all ? undefined : 5).map(o => (
          <li key={`${o.q.path} ${o.q.nth} ${o.key}`}>
            <p><strong>{cardLine(o.q.cards[0]!)}</strong> <small className="muted">{nameOf(o.q.path)}</small></p>
            <ChangedText change={o} />
            <div className="deck-actions">
              <button onClick={() => onOpen(o.q.path, { from: o.q.from, to: o.q.to })}>{t`Change the card`}</button>
              <button onClick={() => keepAsRight(o)}>{t`Still right`}</button>
            </div>
          </li>
        ))}
      </ul>
      {list.length > 5 && !all && <button onClick={() => setAll(true)}>{t`Show all`}</button>}
    </section>
  )
}
