import { t } from './i18n.ts'
import { FileText, Zap } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { folderOf, nameOf } from './links.ts'
import { byName, type Found, type Mark } from './fuzzy.ts'
import { Marked } from './Marked.tsx'
import { keyOf, type Command } from './settings/keys.ts'
import { useSettings } from './settings/store.ts'
import { howOf, type How } from './screen.ts'

type Entry = { command: Command; name: string } | { path: string; name: string }
type Row = Entry & { marks: Mark[] }
const MOST = 20
/**
 * Notes and then commands that have what was typed in their name. Below them those that only have some of the letters, or
 * other ones by mistake, so that they never take the first place from an exact one.
 */
export function paletteHits(notes: { path: string; name: string }[], commands: Command[], query: string): Row[] {
  const one = new Set<string>()
  // A note is there once, whether by its name or by an alias.
  const found = byName(notes, query, n => n.name).filter(f => !one.has(f.item.path) && one.add(f.item.path))
  const known = byName(commands.map(command => ({ command, name: command.name })), query, c => c.name)
  const row = (f: Found<Entry>): Row => ({ ...f.item, marks: f.marks })
  const like = [...found, ...known].filter(f => !f.exact).sort((a, b) => b.score - a.score).slice(0, MOST)
  return [...found.filter(f => f.exact).slice(0, MOST), ...known.filter(f => f.exact), ...like].map(row)
}

export function Palette({ how, commands, paths, aliases, recent, onOpen, onClose }: { how: How; commands: Command[]; paths: string[]; aliases: [alias: string, path: string][]; recent: string[]; onOpen: (path: string, how: How) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const { keys } = useSettings()
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  useEffect(() => { ref.current?.showModal() }, [])
  const notes = useMemo(() => [...paths.map(path => ({ path, name: nameOf(path) })), ...aliases.map(([name, path]) => ({ path, name }))], [paths, aliases])
  // To open a note beside another one, only notes make sense.
  const usable = how === 'here' ? commands.filter(c => c.when !== false) : []
  const hits: Row[] = query.trim() ? paletteHits(notes, usable, query) : [
    ...recent.slice(0, how === 'here' ? 4 : 20).map(path => ({ path, name: nameOf(path), marks: [] })),
    ...usable.map(command => ({ command, name: command.name, marks: [] })),
  ]
  const run = (h: typeof hits[number] | undefined, where: How = how) => {
    if (!h) return
    onClose()
    if ('path' in h) onOpen(h.path, where === 'here' ? how : where)
    else h.command.run()
  }
  const title = how === 'beside' ? t`Open a note beside this one` : how === 'tab' ? t`Open a note in a new tab` : t`Find a command or note`
  return (
    <dialog ref={ref} className="palette" aria-label={t`Commands and notes`} onClose={onClose} onClick={e => { if (e.target === ref.current) onClose() }}>
      <form onSubmit={e => { e.preventDefault(); run(hits[selected]) }}>
        <input type="search" value={query} aria-label={title} placeholder={title} autoComplete="off"
          onChange={e => { setQuery(e.target.value); setSelected(0) }}
          onKeyDown={e => {
            if (e.key === 'Enter' && howOf(e) !== 'here') { e.preventDefault(); return run(hits[selected], howOf(e)) }
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
            e.preventDefault()
            setSelected(i => (i + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % Math.max(1, hits.length))
          }} />
        <ul>
          {hits.map((h, i) => (
            <li key={'path' in h ? '/' + h.path : h.command.id}>
              <button type="button" className={i === selected ? 'selected' : ''} ref={el => { if (i === selected) el?.scrollIntoView({ block: 'nearest' }) }} onClick={e => run(h, howOf(e))}>
                {'path' in h ? <><FileText /> <span>{h.name === nameOf(h.path) ? <Marked text={h.name} marks={h.marks} /> : <>{nameOf(h.path)} <small>(<Marked text={h.name} marks={h.marks} />)</small></>}</span> <small>{folderOf(h.path)}</small></>
                  : <><Zap /> <span><Marked text={h.name} marks={h.marks} /></span> {keyOf(h.command, keys) && <kbd>{keyOf(h.command, keys)}</kbd>}</>}
              </button>
            </li>
          ))}
        </ul>
        {how === 'here' && <p className="muted desktop-only palette-hint">{t`Ctrl+Enter opens a note in a new tab, Alt+Enter beside the open one.`}</p>}
        {!hits.length && <p className="muted">{t`Nothing found.`}</p>}
      </form>
    </dialog>
  )
}
