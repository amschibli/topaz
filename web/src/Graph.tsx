import { notesText, t } from './i18n.ts'
import { useEffect, useMemo, useRef, useState } from 'react'
import { COLORINGS, COLORS, groupNotes, type Coloring } from './graphColors.ts'
import { showGraph, nothingKept, type GraphView, type Kept } from './graphView.ts'
import { onColors, settings, useSettings } from './settings/store.ts'
import type { Connections } from './meta.ts'
import { fold } from './search.ts'
import type { Vault } from './vault.ts'

const COLORING_NAMES: Record<Coloring, string> = { folder: t`Folder`, tag: t`Tag`, none: t`One color` }
/** Where the notes were, for the next time the graph is opened. */
const KEPT = new WeakMap<Vault, Kept>()
const keptOf = (vault: Vault) => { let k = KEPT.get(vault); if (!k) KEPT.set(vault, (k = nothingKept())); return k }

/** The whole vault, or the notes up to two links away from `around`. */
export function graphOf(paths: Iterable<string>, c: Connections, around: string | null): { nodes: string[]; edges: [string, string][] } {
  const pairs = new Map<string, [string, string]>()
  for (const [from, targets] of c.out) for (const to of targets) pairs.set(from < to ? `${from}\n${to}` : `${to}\n${from}`, [from, to])
  const edges = [...pairs.values()]
  if (around === null) return { nodes: [...paths, ...c.missing], edges }
  const near = new Set([around])
  for (let step = 0; step < 2; step++) {
    const reached = new Set(near)
    for (const [a, b] of edges) { if (reached.has(a)) near.add(b); if (reached.has(b)) near.add(a) }
  }
  return { nodes: [...near], edges: edges.filter(([a, b]) => near.has(a) && near.has(b)) }
}

interface Props { vault: Vault; around: string | null; onOpen: (path: string) => void }

export function Graph({ vault, around, onOpen }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [filter, setFilter] = useState('')
  const { graphColors: by, graphFloat: floating, reduceMotion, uiSize } = useSettings()
  /** The group that was picked in the legend. */
  const [picked, setPicked] = useState<number | null>(null)
  const [view, setView] = useState<GraphView | null>(null)
  const open = useRef(onOpen)
  open.current = onOpen
  const center = around !== null && vault.notes.has(around) ? around : null
  const graph = useMemo(() => graphOf(vault.notes.keys(), vault.connections, center), [vault, vault.listVersion, center])
  const groups = useMemo(() => groupNotes(vault.notes.values(), by), [vault, vault.listVersion, by])
  const legend = useMemo(() => {
    const counts = new Map<number, number>()
    for (const id of graph.nodes) { const c = vault.notes.has(id) ? groups.of(id) : -2; counts.set(c, (counts.get(c) ?? 0) + 1) }
    const rows = [...groups.names.map((name, i) => ({ color: i, name: by === 'tag' ? '#' + name : name })), { color: -1, name: groups.names.length === COLORS ? t`Others` : by === 'tag' ? t`No tag` : t`No folder` }, { color: -2, name: t`Not written yet` }]
    return by === 'none' ? [] : rows.flatMap(r => { const count = counts.get(r.color); return count ? [{ ...r, count }] : [] })
  }, [graph, groups, by, vault])

  useEffect(() => { setPicked(null) }, [by, center])
  useEffect(() => {
    const calm = reduceMotion || matchMedia('(prefers-reduced-motion: reduce)').matches
    const v = showGraph(canvas.current!, { ...graph, center, calm, floating, kept: keptOf(vault), exists: id => vault.notes.has(id), onOpen: path => open.current(path) })
    setView(v)
    const stopColors = onColors(v.restyle)
    return () => { stopColors(); v.stop() }
  }, [graph, vault, center, floating, reduceMotion])
  // Other colors leave the notes where they are, and the view as it is.
  useEffect(() => { view?.setGroups(groups) }, [view, groups])
  useEffect(() => { view?.setWanted(fold(filter.trim()), picked) }, [view, filter, picked])
  useEffect(() => { view?.restyle() }, [view, uiSize])

  return (
    <div className="graph">
      <div className="graph-bar">
        <input type="search" value={filter} placeholder={t`Highlight notes`} aria-label={t`Highlight notes`} onChange={e => setFilter(e.target.value)} />
        {center && <button onClick={() => { location.hash = '#graph' }}>{t`Show all notes`}</button>}
        <label>{t`Colors`}<select value={by} onChange={e => settings.set('graphColors', e.target.value as Coloring)}>{COLORINGS.map(c => <option key={c} value={c}>{COLORING_NAMES[c]}</option>)}</select></label>
        <span className="muted">{notesText(graph.nodes.length)}, {graph.edges.length === 1 ? t`${graph.edges.length} link` : t`${graph.edges.length} links`}</span>
      </div>
      <canvas ref={canvas} role="img" aria-label={t`Graph of ${graph.nodes.length} notes and ${graph.edges.length} links. The same links are listed in the details of each note.`} />
      {!!legend.length && (
        <div className="graph-legend" role="group" aria-label={t`Colors`}>
          {legend.map(g => (
            <button key={g.color} aria-pressed={picked === g.color} onClick={() => setPicked(picked === g.color ? null : g.color)}>
              <span className={g.color === -2 ? 'dot hollow' : 'dot'} style={g.color >= 0 ? { background: `var(--group-${g.color + 1})` } : undefined} />{g.name}<small>{g.count}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
