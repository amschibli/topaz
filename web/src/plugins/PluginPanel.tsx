import { X } from 'lucide-react'
import { useRef } from 'react'
import { t } from '../i18n.ts'
import type { Block } from './blocks.ts'
import type { PluginHost } from './host.ts'

/** Draws what a plugin wants to show. Its name is always there, so that nobody takes it for a part of Topaz. */
export function PluginPanel({ host, onOpen }: { host: PluginHost; onOpen: (path: string) => void }) {
  const form = useRef<HTMLFormElement>(null)
  const values = () => Object.fromEntries([...new FormData(form.current!)].map(([k, v]) => [k, String(v)]))
  const blocks = host.panel ?? []
  const main = blocks.find(b => b.kind === 'button' && b.main) ?? blocks.find(b => b.kind === 'button')
  return (
    <section className="scratchpad plugin-panel" role="dialog" aria-label={host.info.name} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); host.closePanel() } }}>
      <header>
        <h2>{host.info.name} <small className="muted">{t`Plugin`}</small></h2>
        <button type="button" className="icon" aria-label={t`Close`} title={t`Close`} onClick={() => host.closePanel()}><X /></button>
      </header>
      <form ref={form} autoComplete="off" onSubmit={e => { e.preventDefault(); if (main?.kind === 'button') host.press(main.run, values()) }}>
        {blocks.map((b, i) => <Part key={`${i} ${b.kind} ${'name' in b ? b.name : ''}`} b={b} onOpen={onOpen} onPress={run => host.press(run, values())} />)}
      </form>
    </section>
  )
}
function Part({ b, onOpen, onPress }: { b: Block; onOpen: (path: string) => void; onPress: (run: number) => void }) {
  // A new value from the plugin replaces what is typed. The same one leaves it alone.
  switch (b.kind) {
    case 'heading': return <h3>{b.text}</h3>
    case 'text': return <p>{b.text}</p>
    case 'list': return <ul>{b.items.map((x, i) => <li key={i}>{x}</li>)}</ul>
    case 'table': return <div className="table"><table>{b.head.length > 0 && <thead><tr>{b.head.map((x, i) => <th key={i}>{x}</th>)}</tr></thead>}<tbody>{b.rows.map((r, i) => <tr key={i}>{r.map((x, n) => <td key={n}>{x}</td>)}</tr>)}</tbody></table></div>
    case 'progress': return <label>{b.label}<progress max={1} value={b.value} /></label>
    case 'note': return <p><button type="button" className="link" onClick={() => onOpen(b.path)}>{b.label}</button></p>
    case 'input': return <label>{b.label}<input key={b.value} name={b.name} defaultValue={b.value} /></label>
    case 'area': return <label>{b.label}<textarea key={b.value} name={b.name} rows={5} defaultValue={b.value} /></label>
    case 'select': return <label>{b.label}<select key={b.value} name={b.name} defaultValue={b.value}>{b.options.map(o => <option key={o}>{o}</option>)}</select></label>
    case 'button': return <button type="button" className={b.main ? 'primary' : ''} onClick={() => onPress(b.run)}>{b.label}</button>
  }
}
