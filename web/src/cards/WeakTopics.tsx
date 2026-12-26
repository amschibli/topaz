import { TrendingDown } from 'lucide-react'
import { useState } from 'react'
import { t } from '../i18n.ts'
import { setExam } from './exam.ts'
import type { Question } from './parse.ts'
import type { CardSettings } from './settings.ts'
import { bestView, share, topicRound, weakTopics, type By } from './topics.ts'

/** What the user forgets most, by deck or by note, with a button to practise exactly that. */
export function WeakTopics({ questions, settings, dbName, most = 5 }: { questions: Question[]; settings: CardSettings; dbName: string; most?: number }) {
  const [by, setBy] = useState<By>(() => bestView(questions))
  const [all, setAll] = useState(false)
  const views = { deck: weakTopics(questions, settings, 'deck'), note: weakTopics(questions, settings, 'note') }
  if (!views.deck.length && !views.note.length) return null
  const list = views[by]
  return (
    <section className="weak-topics" aria-label={t`Weak topics`}>
      <header>
        <h2><TrendingDown />{t`Weak topics`}</h2>
        <div className="tabs" role="group" aria-label={t`Group by`}>
          {([['deck', t`Decks`], ['note', t`Notes`]] as const).map(([id, name]) => <button key={id} aria-pressed={by === id} onClick={() => setBy(id)}>{name}</button>)}
        </div>
      </header>
      <p className="muted">{t`Here you often answer with Again or Hard, and the cards have not sunk in yet.`}</p>
      {!list.length && <p className="muted">{t`Nothing here in this view.`}</p>}
      <ul>
        {list.slice(0, all ? undefined : most).map(topic => (
          <li key={topic.id}>
            <span><strong>{topic.name}</strong><small className="muted">{t`${topic.weak.length} of ${topic.seen} cards are weak`}</small><i aria-hidden="true"><b style={{ width: `${Math.round(share(topic) * 100)}%` }} /></i></span>
            <button aria-label={t`Practice ${topic.name}`} onClick={() => { setExam(dbName, { items: topicRound(topic), at: 0, wrong: [] }); location.hash = '#exam' }}>{t`Practice`}</button>
          </li>
        ))}
      </ul>
      {!all && list.length > most && <button className="link" onClick={() => setAll(true)}>{t`${list.length - most} more`}</button>}
    </section>
  )
}
