import { t } from './i18n.ts'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { folderOf, nameOf } from './links.ts'
import { byName, fold } from './fuzzy.ts'

/** Those that contain the text in their usual order, and those that are like it. */
function filtered(list: string[], typed: string, nameOf: (x: string) => string, whole = nameOf): { hits: string[]; like: string[] } {
  if (!typed) return { hits: list, like: [] }
  const hits = list.filter(x => fold(whole(x)).includes(fold(typed)))
  const there = new Set(hits)
  return { hits, like: byName(list.filter(x => !there.has(x)), typed, nameOf).map(f => f.item).slice(0, 20) }
}

/** Lets the user choose a folder. "" is the top of the vault. A name that does not exist makes a new one. */
export function PickFolder({ title, folders, onPick, onClose }: { title: string; folders: string[]; onPick: (folder: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const typed = query.trim().replace(/^\/+|\/+$/g, '')
  const { hits, like } = filtered(['', ...folders], typed, f => f || t`Top of the vault`)
  const isNew = typed !== '' && !folders.some(f => f.toLowerCase() === typed.toLowerCase())
  const name = (folder: string) => ({ folder, label: folder ? folder.replaceAll('/', ' / ') : <em>{t`Top of the vault`}</em> })
  const list: { folder: string; label: ReactNode }[] = [
    ...hits.map(name),
    ...(isNew ? [{ folder: typed, label: t`New folder “${typed}”` }] : []),
    // Below, so that Enter still makes a new one.
    ...like.map(name),
  ]
  useEffect(() => { ref.current?.showModal() }, [])
  const pick = (x: { folder: string } | undefined) => { if (x) { onClose(); onPick(x.folder) } }
  return (
    <dialog ref={ref} onClose={onClose}>
      <form className="pick" onSubmit={e => { e.preventDefault(); pick(list[selected]) }}>
        <h2>{title}</h2>
        <input type="search" value={query} aria-label={t`Find or create a folder`} placeholder={t`Find or create a folder`} onChange={e => { setQuery(e.target.value); setSelected(0) }}
          onKeyDown={e => {
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
            e.preventDefault()
            setSelected(i => Math.max(0, Math.min(list.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))))
          }} />
        <ul>{list.map((x, i) => <li key={x.folder + i}><button type="button" className={i === selected ? 'selected' : ''} ref={el => { if (i === selected) el?.scrollIntoView({ block: 'nearest' }) }} onClick={() => pick(x)}>{x.label}</button></li>)}</ul>
      </form>
    </dialog>
  )
}

/** Lets the user choose one note from a list. With `onCreate`, a name that does not exist makes a new one. */
export function Pick({ title, paths, onPick, onCreate, onClose }: { title: string; paths: string[]; onPick: (path: string) => void; onCreate?: (name: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const typed = query.trim().replace(/^\/+|\/+$/g, '')
  const { hits, like } = filtered(paths, query.trim(), nameOf, p => p)
  const isNew = !!onCreate && typed !== '' && !paths.some(p => p.replace(/\.md$/i, '').toLowerCase() === typed.toLowerCase())
  // Those that are only similar come below, so that Enter still makes a new one.
  const list = [...hits, ...(isNew ? [null] : []), ...like]
  useEffect(() => { ref.current?.showModal() }, [])
  /** Null is a new one. */
  const pick = (p: string | null | undefined) => { if (p !== undefined) { onClose(); if (p === null) onCreate!(typed); else onPick(p) } }
  return (
    <dialog ref={ref} onClose={onClose}>
      <form className="pick" onSubmit={e => { e.preventDefault(); pick(list[selected]) }}>
        <h2>{title}</h2>
        <input type="search" value={query} aria-label={t`Filter`} placeholder={t`Filter`} onChange={e => { setQuery(e.target.value); setSelected(0) }}
          onKeyDown={e => {
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
            e.preventDefault()
            setSelected(i => Math.max(0, Math.min(list.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))))
          }} />
        <ul>
          {list.map((p, i) => <li key={p ?? ''}><button type="button" className={i === selected ? 'selected' : ''} onClick={() => pick(p)}>{p === null ? t`New note “${typed}”` : <>{nameOf(p)} <small className="muted">{folderOf(p)}</small></>}</button></li>)}
        </ul>
        {!list.length && <p className="muted">{t`Nothing found.`}</p>}
      </form>
    </dialog>
  )
}
