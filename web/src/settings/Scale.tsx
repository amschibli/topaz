import { useEffect, useState } from 'react'
import type { Desktop } from '../desktop.ts'
import { t } from '../i18n.ts'

const STEPS = [60, 70, 80, 90, 100, 110, 125, 150]

/** How large the desktop app draws everything. The program keeps it itself, so that Ctrl with + or − changes the same value. */
export function Scale({ app }: { app: Desktop }) {
  const [percent, setPercent] = useState(() => Math.round(app.zoom() * 100))
  useEffect(() => {
    const look = () => setPercent(Math.round(app.zoom() * 100))
    window.addEventListener('resize', look)
    return () => window.removeEventListener('resize', look)
  }, [app])
  return (
    <section>
      <h3>{t`Scaling`}</h3>
      <div className="setting select">
        <div>
          <label htmlFor="setting-scale">{t`Scale`}</label>
          <small id="setting-scale-hint">{t`Makes everything larger or smaller. Also with Ctrl or ⌘ and + or −.`} {t`Only on this device.`}</small>
        </div>
        <select id="setting-scale" aria-describedby="setting-scale-hint" value={percent} onChange={e => { app.setZoom(Number(e.target.value) / 100); setPercent(Number(e.target.value)) }}>
          {[...new Set([...STEPS, percent])].sort((a, b) => a - b).map(x => <option key={x} value={x}>{x} %</option>)}
        </select>
      </div>
    </section>
  )
}
