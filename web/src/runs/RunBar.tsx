import { useEffect, useState } from 'react'
import { ListChecks } from 'lucide-react'
import { t } from '../i18n.ts'
import { durationText, type Run, type Step, type StepState } from './runs.ts'

/** How far a run is, and what comes next. */
export function RunBar({ run, steps, onMark, onShow, onFinish }: { run: Run; steps: Step[]; onMark: (step: Step, state: StepState) => void; onShow: (step: Step) => void; onFinish: () => void }) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 20_000); return () => clearInterval(timer) }, [])
  const through = steps.filter(s => s.state !== 'open').length
  const next = steps.find(s => s.state === 'open')
  const failed = steps.filter(s => s.state === 'failed').length
  return (
    <section className="run-bar" aria-label={t`Runbook`}>
      <div className="run-progress" role="progressbar" aria-label={t`Steps`} aria-valuenow={through} aria-valuemin={0} aria-valuemax={steps.length} aria-valuetext={t`${through} of ${steps.length} steps`}>
        {steps.map((s, i) => <i key={i} className={s.state} />)}
      </div>
      <p className="muted"><ListChecks />{t`${through} of ${steps.length} steps`}{run.started && ` · ${durationText(run.started, now)}`}{failed > 0 && ` · ${t`${failed} with a problem`}`}</p>
      {next ? <button className="link next-step" title={t`Show in the note`} onClick={() => onShow(next)}>{next.text}</button> : <strong className="next-step">{t`All steps are through.`}</strong>}
      <div className="run-actions">
        {next && (
          <>
            <button className="primary" onClick={() => onMark(next, 'done')}>{t`Done`}</button>
            <button onClick={() => onMark(next, 'failed')}>{t`Problem…`}</button>
            <button onClick={() => onMark(next, 'skipped')}>{t`Skip…`}</button>
          </>
        )}
        <button className={next ? '' : 'primary'} onClick={onFinish}>{t`Finish`}</button>
      </div>
    </section>
  )
}
