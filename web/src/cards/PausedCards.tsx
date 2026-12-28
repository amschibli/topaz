import { Play } from 'lucide-react'
import { useState } from 'react'
import { t } from '../i18n.ts'
import type { Vault } from '../vault.ts'
import { pauseCard, type Item } from './deck.ts'
import { cardLine } from './exam.ts'
import { CardList } from './Exam.tsx'
import type { Question } from './parse.ts'
import type { CardSettings } from './settings.ts'

/** Cards that are never asked, until the user wants them back. */
export function PausedCards({ vault, questions, settings, onOpen }: { vault: Vault; questions: Question[]; settings: CardSettings; onOpen: (path: string, at: { from: number; to: number }) => void }) {
  const [all, setAll] = useState(false)
  const list = questions.flatMap(q => q.cards.flatMap((c, index): Item[] => (c.locked === 'suspended' ? [{ q, index }] : [])))
  if (!list.length) return null
  return (
    <section className="difficult" aria-label={t`Paused cards`}>
      <h2>{t`Paused cards`} <span className="muted">{list.length}</span></h2>
      <p className="muted">{t`Topaz does not ask these until you continue them. They keep their dates.`}</p>
      <CardList items={all ? list : list.slice(0, 5)} onOpen={onOpen} extra={i => <button className="icon" aria-label={t`Continue: ${cardLine(i.q.cards[i.index]!)}`} title={t`Continue`} onClick={() => pauseCard(vault, i, false, settings)}><Play /></button>} />
      {!all && list.length > 5 && <div className="deck-actions"><button onClick={() => setAll(true)}>{t`Show all`}</button></div>}
    </section>
  )
}
