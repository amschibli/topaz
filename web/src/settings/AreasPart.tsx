import { t } from '../i18n.ts'
import { ALL_AREAS, AREAS, isOn, PACKS, type Area } from './areas.ts'
import { settings, useSettings } from './store.ts'

function choose(off: Area[]) {
  settings.set('areasOff', off)
}
export const Packs = ({ onChosen }: { onChosen?: () => void }) => (
  <div className="packs">{PACKS.map(p => <button key={p.name} onClick={() => { choose(p.off); settings.set('simple', !!p.simple); onChosen?.() }}><strong>{p.name}</strong><small>{p.about}</small></button>)}</div>
)

/** The settings of the areas. */
export function AreasPart() {
  const s = useSettings()
  const set = (area: Area, on: boolean) => choose(ALL_AREAS.filter(a => (a === area ? !on : !isOn(s, a))))
  return (
    <section>
      <div className="setting toggle">
        <div><label htmlFor="simple-mode">{t`Simple mode`}</label><small id="simple-mode-hint">{t`Shows only notes, flashcards and your calendar, with few buttons and settings. Nothing is deleted, and you can switch it off at any time.`}</small></div>
        <input id="simple-mode" type="checkbox" role="switch" checked={s.simple} onChange={e => settings.set('simple', e.target.checked)} aria-describedby="simple-mode-hint" />
      </div>
      {!s.simple && <>
      <p className="muted">{t`Switch off what you do not need, and Topaz shows less. Nothing is deleted: switch it on again, and everything is as before.`}</p>
      <Packs />
      {ALL_AREAS.map(a => (
        <div key={a} className="setting toggle">
          <div><label htmlFor={`area-${a}`}>{AREAS[a][0]}</label><small id={`area-${a}-hint`}>{AREAS[a][1]}</small></div>
          <input id={`area-${a}`} type="checkbox" role="switch" checked={isOn(s, a)} onChange={e => set(a, e.target.checked)} aria-describedby={`area-${a}-hint`} />
        </div>
      ))}
      </>}
    </section>
  )
}
