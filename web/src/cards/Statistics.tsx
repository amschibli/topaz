import { locale, t } from '../i18n.ts'
import { useState, type KeyboardEvent } from 'react'
import type { DayCounts } from '../api.ts'
import type { Question } from './parse.ts'
import { niceMax, statsOf } from './stats.ts'

const DAY = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const SHORT = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' })

export function Statistics({ questions, counts, today }: { questions: Question[]; counts: DayCounts; today: string }) {
  const s = statsOf(questions, counts, today)
  const reviewed = s.behind.some(b => b.count)
  return (
    <section className="statistics" aria-label={t`Statistics`}>
      <h2>{t`Statistics`}</h2>
      <dl>
        <div><dt>{t`New`}</dt><dd>{s.fresh}</dd></div>
        <div><dt title={t`Seen again within three weeks`}>{t`Learning`}</dt><dd>{s.young}</dd></div>
        <div><dt title={t`Seen again after three weeks or more`}>{t`Learned well`}</dt><dd>{s.mature}</dd></div>
        <div><dt>{t`Days in a row`}</dt><dd>{s.streak}</dd></div>
        {s.remembered !== null && <div><dt title={t`Answers other than Again in the last 30 days`}>{t`Remembered`}</dt><dd>{Math.round(s.remembered * 100)}%</dd></div>}
      </dl>
      <Bars title={t`Cards due in the next 30 days`} bars={s.ahead} />
      {reviewed ? <Bars title={t`Answers in the last 30 days`} bars={s.behind} /> : <p className="muted">{t`Your answers per day show up here once you review in Topaz.`}</p>}
    </section>
  )
}

function Bars({ title, bars }: { title: string; bars: { day: string; count: number }[] }) {
  const [active, setActive] = useState<number | null>(null)
  const max = niceMax(Math.max(...bars.map(b => b.count)))
  const onKey = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (!step) return
    e.preventDefault()
    setActive(i => Math.max(0, Math.min(bars.length - 1, (i ?? (step > 0 ? -1 : bars.length)) + step)))
  }
  const shown = active === null ? null : bars[active]!
  return (
    <figure>
      <figcaption>{title}</figcaption>
      <div className="plot" tabIndex={0} role="group" aria-label={t`${title}. Arrow keys move through the days.`} onKeyDown={onKey} onFocus={() => setActive(a => a ?? 0)} onBlur={() => setActive(null)} onPointerLeave={() => setActive(null)}>
        <div className="y" aria-hidden="true"><span>{max}</span><span>{max / 2}</span><span>0</span></div>
        <div className="columns" aria-hidden="true">
          {bars.map((b, i) => (
            <div key={b.day} className={i === active ? 'active' : ''} onPointerEnter={() => setActive(i)} onPointerDown={() => setActive(i)}>
              <i style={{ height: `${(b.count / max) * 100}%` }} />
              {i % 7 === 0 && <small>{SHORT.format(Date.parse(b.day))}</small>}
            </div>
          ))}
        </div>
        {shown && <p className="tip" style={{ '--at': (active! + .5) / bars.length } as React.CSSProperties} role="status"><strong>{shown.count}</strong> {DAY.format(Date.parse(shown.day))}</p>}
      </div>
      <details>
        <summary>{t`Show as table`}</summary>
        <table><thead><tr><th>{t`Day`}</th><th>{t`Cards`}</th></tr></thead><tbody>{bars.map(b => <tr key={b.day}><td>{DAY.format(Date.parse(b.day))}</td><td>{b.count}</td></tr>)}</tbody></table>
      </details>
    </figure>
  )
}
