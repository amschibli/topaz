import { t } from './i18n.ts'
import { Scissors, Waypoints, X } from 'lucide-react'
import { useEffect, useMemo, useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import { appendText } from './capture.ts'
import { folderOf, nameOf } from './links.ts'
import type { Meaning, Near } from './meaning.ts'
import { useMeaningState } from './useMeaning.ts'
import { mentionsOf, type Mention } from './mentions.ts'
import { aliasesOf, type Backlink } from './meta.ts'
import { outlineOf } from './outline.ts'
import { readProperties, setProperty, type Property, type Value } from './properties.ts'
import type { Vault } from './vault.ts'

interface Props {
  vault: Vault
  /** Null if the search by meaning is not set up. */
  meaning: Meaning | null
  path: string
  templates?: string
  /** Changes the open note, so that it can be undone in the editor. */
  onEdit: (change: (text: string) => string) => void
  onOpen: (path: string, at?: { from: number; to: number }) => void
  onGraph: () => void
  /** Turns the mention into a link to this note. */
  onLink: (m: Mention) => void
  /** Goes to the heading with this number. */
  onHeading: (index: number, at: number) => void
  /** Asks which part becomes a note of its own. Null for boards. */
  onSplit: (() => void) | null
}

/** The value once it has been the same for a moment, or at once if the key changes. */
function useSettled<T>(value: T, key: string): T {
  const [settled, setSettled] = useState({ value, key })
  useEffect(() => {
    const timer = setTimeout(() => setSettled({ value, key }), 400)
    return () => clearTimeout(timer)
  }, [value, key])
  if (settled.key === key) return settled.value
  setSettled({ value, key })
  return value
}

/** Properties of a note, and the notes that link to it. */
export function Details({ meaning, vault, path, templates, onEdit, onOpen, onGraph, onLink, onHeading, onSplit }: Props) {
  const version = useSyncExternalStore(vault.subscribe, () => `${vault.textVersion} ${vault.listVersion}`)
  // Finding the links goes through all notes, which is too slow for each letter typed.
  const settled = useSettled(version, path)
  const { links, outgoing, mentions } = useMemo(() => {
    const { back, out } = vault.connections
    const note = vault.notes.get(path)
    return {
      links: back.get(path) ?? [],
      outgoing: [...out.get(path) ?? []].sort((a, b) => nameOf(a).localeCompare(nameOf(b))),
      mentions: note ? mentionsOf(path, aliasesOf(note), vault.notes.values()) : [],
    }
  }, [vault, path, settled])
  const done = useMeaningState(meaning)?.done
  const [similar, setSimilar] = useState<{ path: string; list: Near[] }>({ path, list: [] })
  useEffect(() => {
    const note = vault.notes.get(path)
    // Linked ones are in the lists above anyway. While the text changes, the old list stays.
    const near = note && meaning?.like(note, [...vault.notes.values()].filter(n => !templates || !n.path.toLowerCase().startsWith(templates.toLowerCase() + '/')))
    if (near) { const known = new Set([...links.map(l => l.path), ...outgoing]); setSimilar({ path, list: near.filter(n => !known.has(n.path)) }) }
  }, [meaning, done, vault, path, links, outgoing, templates])
  const alike = meaning && similar.path === path ? similar.list : []
  const note = vault.notes.get(path)
  if (!note) return null
  const properties = readProperties(note.text)
  const outline = outlineOf(note.text)
  const top = Math.min(...outline.map(h => h.level))
  const bySource = new Map<string, Backlink[]>()
  for (const l of links) bySource.set(l.path, [...bySource.get(l.path) ?? [], l])
  return (
    <section className="details" aria-label={t`Details`}>
      <h2>{t`Properties`}</h2>
      {properties === null
        ? <p className="muted">{t`The properties at the top of this note are not simple YAML. Edit them in the text.`}</p>
        : <Properties key={path} list={properties} onSet={(key, value, newKey) => onEdit(t => setProperty(t, key, value, newKey))} />}
      {outline.length > 0 && (
        <>
          <h2>{t`Outline`}</h2>
          <ul className="outline">{outline.map((h, i) => <li key={i}><button style={{ paddingLeft: 8 + (h.level - top) * 14 }} onClick={() => onHeading(i, h.at)}>{h.title}</button></li>)}</ul>
          {onSplit && <button className="reshape-button" onClick={onSplit}><Scissors />{t`Make a part a note of its own…`}</button>}
        </>
      )}
      <h2>{t`Linked from`} <span className="muted">{bySource.size}</span></h2>
      {links.length ? (
        <ul className="backlinks">
          {[...bySource].map(([from, list]) => (
            <li key={from}>
              <button className="source" onClick={() => onOpen(from)}>{nameOf(from)} <small>{folderOf(from)}</small></button>
              {list.map(l => <button key={l.from} className="context" onClick={() => onOpen(from, { from: l.from, to: l.to })}>{l.line}</button>)}
            </li>
          ))}
        </ul>
      ) : <p className="muted">{t`No other note links here yet.`}</p>}
      {mentions.length > 0 && (
        <>
          <h2>{t`Mentioned without a link`} <span className="muted">{mentions.length}</span></h2>
          <ul className="backlinks mentions">
            {mentions.slice(0, 50).map(m => (
              <li key={`${m.path} ${m.from}`}>
                <button className="source" onClick={() => onOpen(m.path, { from: m.from, to: m.to })}>{nameOf(m.path)}<span className="context">{m.line}</span></button>
                <button className="link" aria-label={t`Link in ${nameOf(m.path)}`} onClick={() => onLink(m)}>{t`Link`}</button>
              </li>
            ))}
          </ul>
        </>
      )}
      <h2>{t`Links to`} <span className="muted">{outgoing.length}</span></h2>
      {outgoing.length ? (
        <ul className="backlinks">
          {outgoing.map(to => (
            <li key={to}>{vault.notes.has(to)
              ? <button className="source" onClick={() => onOpen(to)}>{nameOf(to)} <small>{folderOf(to)}</small></button>
              : <span className="gone">{to} <small>{t`does not exist yet`}</small></span>}</li>
          ))}
        </ul>
      ) : <p className="muted">{t`This note links to no other note.`}</p>}
      {alike.length > 0 && (
        <>
          <h2>{t`Similar notes`} <span className="muted">{alike.length}</span></h2>
          <ul className="backlinks mentions">
            {alike.map(n => (
              <li key={n.path}>
                <button className="source" onClick={() => onOpen(n.path, { from: n.from, to: n.from })}>{nameOf(n.path)}<span className="context">{n.text}</span></button>
                <button className="link" aria-label={t`Add a link to ${nameOf(n.path)}`} title={t`Adds a link at the end of this note`} onClick={() => onEdit(text => appendText(text, `[[${vault.links.linkText(n.path, path)}]]`))}>{t`Link`}</button>
              </li>
            ))}
          </ul>
        </>
      )}
      <button className="show-graph" onClick={onGraph}><Waypoints />{t`Show in graph`}</button>
    </section>
  )
}

const EMPTY: Record<string, Value> = { Text: null, List: [], Number: 0, Checkbox: false, Date: '' }
const TYPES: Record<string, string> = { Text: t`Text`, List: t`List`, Number: t`Number`, Checkbox: t`Checkbox`, Date: t`Date` }
const LISTS = ['tags', 'aliases', 'cssclasses']
const localDay = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

function Properties({ list, onSet }: { list: Property[]; onSet: (key: string, value: Value | undefined, newKey?: string) => void }) {
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [type, setType] = useState('Text')
  const [error, setError] = useState('')
  function add() {
    const key = name.trim()
    if (!key) return setAdding(false)
    if (list.some(p => p.key.toLowerCase() === key.toLowerCase())) return setError(t`This property exists already`)
    onSet(key, LISTS.includes(key.toLowerCase()) ? [] : type === 'Date' ? localDay() : EMPTY[type]!)
    setAdding(false)
    setName('')
    setError('')
  }
  return (
    <div className="properties">
      {list.map(p => (
        <div key={p.key} className="property">
          <span className="key" title={p.key}>{p.key}</span>
          <Field p={p} onSet={v => onSet(p.key, v)} />
          <button className="icon" aria-label={t`Remove ${p.key}`} title={t`Remove`} onClick={() => onSet(p.key, undefined)}><X /></button>
        </div>
      ))}
      {adding ? (
        <form className="add-property" onSubmit={e => { e.preventDefault(); add() }} onKeyDown={e => { if (e.key === 'Escape') setAdding(false) }}>
          <input autoFocus aria-label={t`Property name`} placeholder={t`Name`} value={name} autoCapitalize="none" onChange={e => setName(e.target.value)} />
          <select aria-label={t`Property type`} value={type} onChange={e => setType(e.target.value)}>{Object.keys(EMPTY).map(k => <option key={k} value={k}>{TYPES[k]}</option>)}</select>
          <button className="primary">{t`Add`}</button>
          {error && <p className="error" role="alert">{error}</p>}
        </form>
      ) : <button className="add" onClick={() => setAdding(true)}>{t`Add property`}</button>}
    </div>
  )
}

function Field({ p, onSet }: { p: Property; onSet: (v: Value) => void }) {
  if (p.kind === 'complex') return <span className="muted">{t`Edit in the text`}</span>
  if (p.kind === 'checkbox') return <input type="checkbox" aria-label={p.key} checked={p.value === true} onChange={e => onSet(e.target.checked)} />
  if (p.kind === 'list') return <ListField name={p.key} items={p.value as (string | number | boolean | null)[]} onSet={onSet} />
  const value = p.value === null ? '' : String(p.value)
  const save = (text: string) => {
    if (text === value) return
    if (p.kind === 'number') { if (text !== '' && Number.isFinite(Number(text))) onSet(Number(text)) } else onSet(text === '' ? null : text)
  }
  if (p.kind === 'text' && value.includes('\n')) return <textarea key={value} aria-label={p.key} defaultValue={value} onBlur={e => save(e.target.value)} />
  return (
    <input key={value} aria-label={p.key} type={p.kind === 'text' ? 'text' : p.kind} step="any" defaultValue={value}
      onBlur={e => save(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />
  )
}

function ListField({ name, items, onSet }: { name: string; items: (string | number | boolean | null)[]; onSet: (v: Value) => void }) {
  const [draft, setDraft] = useState('')
  const add = () => {
    let text = draft.trim().replace(/,$/, '')
    if (name.toLowerCase() === 'tags') text = text.replace(/^#/, '').replace(/\s+/g, '-')
    setDraft('')
    if (text && !items.some(i => String(i) === text)) onSet([...items, text])
  }
  const onKey = (e: KeyboardEvent) => {
    if ((e.key === 'Enter' || e.key === ',') && draft.trim()) { e.preventDefault(); add() }
    else if (e.key === 'Backspace' && !draft && items.length) onSet(items.slice(0, -1))
  }
  return (
    <span className="chips">
      {items.map((item, i) => (
        <span key={i} className="chip">{String(item ?? '')}
          <button aria-label={t`Remove ${String(item)}`} onClick={() => onSet(items.filter((_, n) => n !== i))}><X /></button>
        </span>
      ))}
      <input value={draft} aria-label={t`Add to ${name}`} placeholder={t`Add…`} autoCapitalize="none" onChange={e => setDraft(e.target.value)} onKeyDown={onKey} onBlur={add} />
    </span>
  )
}
