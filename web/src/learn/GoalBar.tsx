import { Check, Target } from 'lucide-react'
import { cardsText, t } from '../i18n.ts'
import type { Goal } from './goal.ts'

/** The goal of today and how much of it is done. */
export function GoalBar({ goal, onSettings }: { goal: Goal; onSettings?: () => void }) {
  const text = goal.kind === 'cards' ? t`${goal.done} of ${goal.target} cards` : t`${goal.done} of ${goal.target} minutes`
  return (
    <section className={`goal ${goal.reached ? 'reached' : ''}`} aria-label={t`Daily goal`}>
      <p>{goal.reached ? <Check /> : <Target />}<strong>{goal.reached ? t`Daily goal reached` : t`Daily goal`}</strong><span>{!goal.reached ? text : goal.done < goal.target ? t`Nothing more to learn today` : goal.kind === 'cards' ? cardsText(goal.done) : t`${goal.done} minutes`}</span>
        {onSettings && <button className="link" onClick={onSettings}>{t`Adjust`}</button>}</p>
      <div role="progressbar" aria-label={t`Daily goal`} aria-valuemin={0} aria-valuemax={goal.target} aria-valuenow={Math.min(goal.done, goal.target)} aria-valuetext={text}><i style={{ width: `${goal.reached ? 100 : (goal.done / goal.target) * 100}%` }} /></div>
    </section>
  )
}
