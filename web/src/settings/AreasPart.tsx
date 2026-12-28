import { t } from '../i18n.ts'
import { ALL_AREAS, AREAS, isOn, PACKS, type Area } from './areas.ts'
import { settings, useSettings } from './store.ts'

function choose(off: Area[]) {
  settings.set('areasOff', off)
  settings.set('areasChosen', true)
}
const Packs = () => (
  <div className="packs">{PACKS.map(p => <button key={p.name} onClick={() => choose(p.off)}><strong>{p.name}</strong><small>{p.about}</small></button>)}</div>
)

/** The settings of the areas. */
export function AreasPart() {
  const s = useSettings()
  const set = (area: Area, on: boolean) => choose(ALL_AREAS.filter(a => (a === area ? !on : !isOn(s, a))))
  return (
    <section>
      <p className="muted">{t`Switch off what you do not need, and Topaz shows less. Nothing is deleted: switch it on again, and everything is as before.`}</p>
      <Packs />
      {ALL_AREAS.map(a => (
        <div key={a} className="setting toggle">
          <div><label htmlFor={`area-${a}`}>{AREAS[a][0]}</label><small id={`area-${a}-hint`}>{AREAS[a][1]}</small></div>
          <input id={`area-${a}`} type="checkbox" role="switch" checked={isOn(s, a)} onChange={e => set(a, e.target.checked)} aria-describedby={`area-${a}-hint`} />
        </div>
      ))}
    </section>
  )
}

/** Asks someone who has just started what they need. */
export const AreaChoice = () => (
  <section className="area-choice" aria-label={t`What do you use Topaz for?`}>
    <h2>{t`What do you use Topaz for?`}</h2>
    <p className="muted">{t`Topaz then shows only what you need. You can change that at any time in the settings under “Areas”.`}</p>
    <Packs />
  </section>
)
