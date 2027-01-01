import { phoneApp } from '../desktop.ts'
import { t } from '../i18n.ts'
import { ALL_AREAS, AREAS, isOn, isShown, PACKS, PARTS, type Area, type Part } from './areas.ts'
import { settings, useSettings } from './store.ts'

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every(x => b.includes(x))
/** Ready-made choices. What was chosen by hand before is gone then. */
export function Packs({ onChosen }: { onChosen?: () => void }) {
  const s = useSettings()
  const now = (p: typeof PACKS[number]) => !onChosen && !Object.keys(s.display).length && s.simple === !!p.simple && (s.simple || same(s.areasOff, p.off))
  return <div className="packs">{PACKS.map(p => (
    <button key={p.name} aria-pressed={onChosen ? undefined : now(p)} onClick={() => { settings.set('areasOff', p.off); settings.set('display', {}); settings.set('simple', !!p.simple); onChosen?.() }}><strong>{p.name}</strong>{onChosen && p.recommended && <em>{t`Recommended for studying`}</em>}<small>{p.about}</small></button>
  ))}</div>
}

function Toggle({ id, name, about, on, onChange }: { id: string; name: string; about?: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="setting toggle">
      <div><label htmlFor={id}>{name}</label>{about && <small id={id + '-hint'}>{about}</small>}</div>
      <input id={id} type="checkbox" role="switch" checked={on} onChange={e => onChange(e.target.checked)} aria-describedby={about && id + '-hint'} />
    </div>
  )
}

/** What Topaz shows: whole areas, and single buttons and blocks. */
export function AreasPart() {
  const s = useSettings()
  const set = (id: Area | Part, on: boolean) => settings.set('display', { ...s.display, [id]: on })
  // Whoever wants it simple does not want what was added before. What was hidden stays hidden.
  const simple = (on: boolean) => { if (on) settings.set('display', Object.fromEntries(Object.entries(s.display).filter(([, shown]) => !shown))); settings.set('simple', on) }
  return (
    <section>
      <p className="muted">{t`Choose what is close to what you need, then switch single things on or off. Nothing is deleted: switch it on again, and everything is as before.`}</p>
      <Packs />
      <Toggle id="simple-mode" name={t`Simple mode`} about={t`Short menus, few settings, and large buttons for writing. You can still show more below.`} on={s.simple} onChange={simple} />
      {PARTS.map(g => (
        <section key={g.title}>
          <h3>{g.title}</h3>
          {g.parts.filter(([id]) => !(phoneApp && id === 'ai')).map(([id, name, about]) => <Toggle key={id} id={'part-' + id} name={name} about={about} on={isShown(s, id)} onChange={on => set(id, on)} />)}
        </section>
      ))}
      <section>
        <h3>{t`Areas`}</h3>
        {ALL_AREAS.map(a => <Toggle key={a} id={'area-' + a} name={AREAS[a][0]} about={AREAS[a][1]} on={isOn(s, a)} onChange={on => set(a, on)} />)}
      </section>
    </section>
  )
}
