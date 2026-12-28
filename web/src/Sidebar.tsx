import { t } from './i18n.ts'
import { Image, Bookmark, BookmarkX, CalendarPlus, Combine, CopyCheck, Ellipsis, FilePlus2, FolderInput, FolderPlus, Pin, RefreshCw, Search, Settings, SlidersHorizontal, Tag, Trash2, Upload } from 'lucide-react'
import { useDeferredValue, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react'
import { ContextMenu, menuAt, type MenuAt } from './ContextMenu.tsx'
import { allFolders, type FileActions } from './files.ts'
import { folderOf, isDocument, isPage, nameOf } from './links.ts'
import { tagTree, type TagNode } from './meta.ts'
import { filterOf, find, fold, readQuery, withFilter, type FilterKey, type Hit } from './search.ts'
import { DocumentIcon, fileMenu, MarkBox, Tree, uploadMenu, type Marks } from './Tree.tsx'
import { canPickFolders, dropped } from './upload.ts'
import type { Vault } from './vault.ts'
import type { Meaning } from './meaning.ts'
import { useNear } from './useMeaning.ts'
import { pageOf, type FileDoc, type FileTexts } from './fileTexts.ts'
import { useTextsVersion } from './useFileTexts.ts'
import { pageName, type Place } from './pdf/place.ts'
import type { SavedSearch } from './queries.ts'
import { isShown } from './settings/areas.ts'
import { settings, useSettings } from './settings/store.ts'
import { Marked } from './Marked.tsx'
import { howOf, isPhone, type How } from './screen.ts'

const order = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const WIDTH = 'topaz-sidebar-width'

interface Props {
  vault: Vault
  meaning: Meaning | null
  texts: FileTexts
  openPath: string | null
  /** A folder that was just made. */
  reveal: string | null
  searchBox: RefObject<HTMLInputElement | null>
  status: string
  failed: boolean
  onOpen: (path: string, t?: { at?: { from: number; to: number }; place?: Place }, how?: How) => void
  /** Shows a picture and the text that is in it. */
  onPicture: (path: string) => void
  onCreate: (name: string) => void
  onNewNote: () => void
  onNewFolder: () => void
  /** Find and replace in all notes. */
  onReplace: (find: string) => void
  onToday: () => void
  /** Null if the user has switched it off. */
  onGraph: (() => void) | null
  onScratch: () => void
  onSettings: () => void
  onSync: () => void
  /** Shows what was deleted, to bring it back. */
  onDeleted: () => void
  pins: string[]
  searches: SavedSearch[]
  onSaveSearch: (query: string) => void
  onForgetSearch: (query: string) => void
  query: string
  onQuery: (q: string) => void
  onRenameTag: (tag: string) => void
  files: FileActions
}

export function Sidebar(p: Props) {
  const { query, onQuery: setQuery } = p
  const { simple } = useSettings()
  const [byTags, setTags] = useState(false)
  const tags = byTags && !simple
  const [selected, setSelected] = useState(0)
  const [width, setWidth] = useState(() => Number(localStorage.getItem(WIDTH)) || 280)
  const deferred = useDeferredValue(query)
  const version = p.vault.listVersion
  const [filters, setFilters] = useState(false)
  const [menu, setMenu] = useState<MenuAt | null>(null)
  // ---- Choosing several notes ----
  const [chosen, setChosen] = useState<ReadonlySet<string> | null>(null)
  const last = useRef<string | null>(null)
  const marked = useMemo(() => chosen && new Set([...chosen].filter(path => p.vault.notes.has(path) || p.vault.files.has(path))), [p.vault, chosen, version])
  const marks: Marks = {
    marked,
    onStart: path => { last.current = path ?? null; setChosen(new Set(path ? [path] : [])) },
    onMark: (paths, on) => setChosen(s => { const n = new Set(s); for (const path of paths) if (on) n.add(path); else n.delete(path); return n }),
    onToggle: (path, range, rows) => {
      const [a, b] = [rows.indexOf(last.current ?? ''), rows.indexOf(path)]
      const on = !marked!.has(path)
      last.current = path
      marks.onMark(range && a >= 0 ? rows.slice(Math.min(a, b), Math.max(a, b) + 1) : [path], range || on)
    },
  }
  const withMarked = (run: (paths: string[], done: () => void) => void) => () => run([...marked!], () => setChosen(null))
  const searchFor = (q: string) => find(p.vault.notes.values(), q, { times: p.vault.times, version: `${version} ${p.vault.textVersion}`, fuzzy: true })
  const { hits, total, instead, loose, similar: alike = [] } = useMemo(() => searchFor(deferred), [p.vault, deferred, version, p.vault.textVersion])
  const plain = readQuery(query).plain
  const similar = useNear(p.meaning, p.vault, query)
  const near = similar.near.filter(n => p.vault.notes.has(n.path) && ![...hits, ...alike].some(h => h.path === n.path))
  /** Without a hit, the first place is for making a note with this name. So Enter does the same, whether something similar was found by then or not. */
  const nearFrom = hits.length + alike.length || 1
  const textsVersion = useTextsVersion(p.texts)
  const files = useMemo(() => {
    if (!readQuery(deferred).terms.length) return []
    const docs = new Map(p.texts.docs().map((d): [string, FileDoc] => [d.path, d]))
    // Of the other PDF files only the names are known.
    for (const path of [...p.vault.files.keys()].sort(order.compare)) if (isPage(path) && !docs.has(path)) docs.set(path, { path, text: '', starts: [0] })
    const r = find(docs.values(), deferred, { limit: 20, times: p.vault.times, version: `${version} ${textsVersion}`, kind: 'files', fuzzy: true })
    // What is only similar does not stand beside notes that fit exactly.
    return r.loose && total && !loose ? [] : r.hits.map(h => ({ ...h, page: h.at && isDocument(h.path) ? pageOf(docs.get(h.path)!, h.at.from) : 0 }))
  }, [p.vault, p.texts, deferred, version, textsVersion, total, loose])
  const openFile = (f: typeof files[number], how?: How) => (isPage(f.path) ? p.onOpen(f.path, f.page ? { place: { page: f.page, selection: null } } : {}, how) : p.onPicture(f.path))
  /** A new note with the words of the search, in the folder it was narrowed down to. */
  const wanted = [filterOf(query, 'folder').replace(/^\/+|\/+$/g, ''), plain].filter(Boolean).join('/')
  const searching = query.trim() !== ''
  const tag = /^tag:#?(\S+)$/i.exec(query.trim())?.[1]

  const choose = (h: Hit, how: How = 'here') => p.onOpen(h.path, { at: h.at }, how)
  const row = (h: Hit, i: number) => (
    <li key={h.path}>
      <button className={i === selected ? 'selected' : ''} {...(marked && { role: 'checkbox', 'aria-checked': marked.has(h.path) })}
        onContextMenu={e => setMenu(menuAt(e, nameOf(h.path), fileMenu(h.path, p.files, p.onOpen, marks.onStart)))}
        onClick={e => (marked ? marks.onToggle(h.path, e.shiftKey, [...hits, ...alike].map(x => x.path)) : choose(h, howOf(e)))} onAuxClick={e => { if (e.button === 1) choose(h, 'tab') }}
        ref={el => { if (i === selected) el?.scrollIntoView({ block: 'nearest' }) }}>
        {marked && <MarkBox state={marked.has(h.path)} />}<strong><Name hit={h} /></strong> <small>{folderOf(h.path)}</small>
        {h.snippet && <Snippet {...h.snippet} />}
      </button>
    </li>
  )
  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setSelected(i => Math.max(0, Math.min(nearFrom + near.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))))
    } else if (e.key === 'Enter' && searching) {
      e.preventDefault()
      const now = searchFor(query)
      const h = [...now.hits, ...now.similar ?? []][selected]
      const n = near[selected - nearFrom]
      if (h) choose(h, howOf(e))
      else if (n) p.onOpen(n.path, { at: { from: n.from, to: n.from } }, howOf(e))
      else if (plain) p.onCreate(wanted)
    } else if (e.key === 'Escape') setQuery('')
  }
  function resize(e: PointerEvent<HTMLDivElement>) {
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    let w = width
    const left = el.parentElement!.getBoundingClientRect().left
    const move = (m: globalThis.PointerEvent) => { w = Math.max(200, Math.min(innerWidth / 2, m.clientX - left)); setWidth(w) }
    el.addEventListener('pointermove', move)
    el.addEventListener('lostpointercapture', () => {
      el.removeEventListener('pointermove', move)
      localStorage.setItem(WIDTH, String(Math.round(w)))
    }, { once: true })
  }

  return (
    <aside style={{ '--sidebar': `${width}px` } as React.CSSProperties}>
      <header>
        <div className="search">
          <Search />
          <input ref={p.searchBox} type="search" value={query} placeholder={t`Search notes`} aria-label={t`Search notes`}
            enterKeyHint="search" onChange={e => { setQuery(e.target.value); setSelected(0) }} onKeyDown={onKey} />
          {!simple && <button className="icon" aria-label={t`Filter the search`} title={t`Filter the search`} aria-expanded={filters} onClick={() => setFilters(!filters)}><SlidersHorizontal /></button>}
        </div>
        {filters && !simple && <Filters vault={p.vault} query={query} onQuery={q => { setQuery(q); setSelected(0) }} />}
        <div className={`new ${searching && !marked ? 'desktop-only' : ''}`}>
          <button className="icon" onClick={p.onNewNote} aria-label={t`New note`} title={t`New note`}><FilePlus2 /><span>{t`New note`}</span></button>
          <button className="icon" onClick={p.onToday} aria-label={t`Today's note`} title={t`Today's note`}><CalendarPlus /><span>{t`Today's note`}</span></button>
          {/* A row of pictures says little, so the rest is here with words. */}
          <button className="icon" aria-label={t`More`} title={t`More`} onClick={e => setMenu(menuAt(e, t`More`, simple ? [
            { name: t`New folder`, run: p.onNewFolder }, ...uploadMenu(p.files, ''), { name: t`Deleted notes`, run: p.onDeleted },
          ] : [
            { name: t`New folder`, run: p.onNewFolder }, ...uploadMenu(p.files, ''), { name: t`Select several`, run: () => marks.onStart() },
            { name: t`Find and replace…`, run: () => p.onReplace(plain) },
            // On a PC these are at the left.
            ...(isPhone() ? [...(isShown(settings.get(), 'scratch') ? [{ name: t`Scratchpad`, run: p.onScratch }] : []), ...(p.onGraph ? [{ name: t`Graph`, run: p.onGraph }] : [])] : []),
          ]))}><Ellipsis /></button>
          <button className="icon phone-only" onClick={p.onSettings} aria-label={t`Settings`}><Settings /></button>
        </div>
        {!searching && !simple && (
          <div className="tabs" role="group" aria-label={t`Browse by`}>
            <button aria-pressed={!tags} onClick={() => setTags(false)}>{t`Folders`}</button>
            <button aria-pressed={tags} onClick={() => setTags(true)}>{t`Tags`}</button>
          </div>
        )}
      </header>
      <nav aria-label={t`Notes`}>
        {!searching && !tags && p.pins.length > 0 && (
          <ul className="pins" aria-label={t`Pinned`}>
            {p.pins.map(path => <li key={path}><button className="file" aria-current={path === p.openPath ? 'page' : undefined} onClick={e => p.onOpen(path, {}, howOf(e))} onAuxClick={e => { if (e.button === 1) p.onOpen(path, {}, 'tab') }}><Pin />{nameOf(path)}</button></li>)}
          </ul>
        )}
        {!searching && !tags && p.searches.length > 0 && (
          <ul className="pins" aria-label={t`Saved searches`}>
            {p.searches.map(s => <li key={s.query}><button className="file" title={s.query} onClick={() => { setQuery(s.query); setSelected(0) }}><Search />{s.name}</button></li>)}
          </ul>
        )}
        {searching ? (
          <>
            {p.searches.some(s => s.query === query.trim()) ? <button className="keep-search" onClick={() => p.onForgetSearch(query.trim())}><BookmarkX />{t`Remove from the saved searches`}</button>
              : total > 0 && (!loose || instead.length > 0) && <button className="keep-search" onClick={() => p.onSaveSearch(query.trim())}><Bookmark />{t`Save this search`}</button>}
            {tag && hits.length > 0 && <button onClick={() => p.onRenameTag(tag)}>{t`Rename tag #${tag}`}</button>}
            {instead.length > 0 && deferred === query && <p className="muted" role="status">{t`No note contains ${instead.map(i => t`“${i[0]}”`).join(', ')}. Shown are notes with ${instead.flatMap(i => i[1]).map(w => t`“${w}”`).join(', ')}.`}</p>}
            {loose && !instead.length && deferred === query && <p className="muted" role="status">{t`Nothing fits exactly. This is similar:`}</p>}
            <ul className="hits">{hits.map(row)}</ul>
            {total > hits.length && <p className="muted">{t`These are the first ${hits.length} of ${total}.`}</p>}
            {files.length > 0 && (
              <ul className="hits" aria-label={t`Pictures and documents`}>{files.map(f => (
                <li key={f.path}><button onClick={e => openFile(f, howOf(e))} onAuxClick={e => { if (e.button === 1) openFile(f, 'tab') }}>
                  {isPage(f.path) ? <DocumentIcon path={f.path} /> : <Image />} <strong><Name hit={f} /></strong> <small>{[f.page > 0 && pageName(f.path, f.page), folderOf(f.path)].filter(Boolean).join(' · ')}</small>
                  {f.snippet && <Snippet {...f.snippet} />}
                </button></li>
              ))}</ul>
            )}
            {alike.length > 0 && (
              <>
                <h2 className="near">{t`Similar`}</h2>
                <ul className="hits" aria-label={t`Similar`}>{alike.map((h, i) => row(h, hits.length + i))}</ul>
              </>
            )}
            {near.length > 0 && (
              <>
                <h2 className="near">{t`Similar in meaning`}</h2>
                <ul className="hits" aria-label={t`Similar in meaning`}>
                  {near.map((n, i) => (
                    <li key={n.path}>
                      <button className={i + nearFrom === selected ? 'selected' : ''} onClick={e => p.onOpen(n.path, { at: { from: n.from, to: n.from } }, howOf(e))} onAuxClick={e => { if (e.button === 1) p.onOpen(n.path, { at: { from: n.from, to: n.from } }, 'tab') }}
                        onContextMenu={e => setMenu(menuAt(e, nameOf(n.path), fileMenu(n.path, p.files, p.onOpen, marks.onStart)))}
                        ref={el => { if (i + nearFrom === selected) el?.scrollIntoView({ block: 'nearest' }) }}>
                        <strong>{nameOf(n.path)}</strong> <small>{folderOf(n.path)}</small>
                        {n.text && <span className="snippet">{n.text}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {similar.problem && <p className="muted">{t`The search by meaning does not work at the moment: ${similar.problem}`}</p>}
            {!hits.length && !files.length && !near.length && deferred === query && <p className="muted">{t`Nothing found.`}</p>}
            {plain && <button onClick={() => p.onCreate(wanted)}>{t`Create note “${wanted}”`}</button>}
          </>
        ) : tags ? <Tags vault={p.vault} onPick={t => setQuery('tag:' + t)} />
          : p.vault.notes.size || p.vault.folders.length ? <Tree {...p} {...marks} />
          : p.status === t`Synced` ? (
            <div className="empty-vault" onDragOver={e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() }} onDrop={e => { e.preventDefault(); void dropped(e.dataTransfer).then(u => p.files.add(u, ''), () => {}) }}>
              <p className="muted">{t`This vault is empty. Create the first note, or bring your notes with you.`}</p>
              <button className="primary" onClick={p.onNewNote}>{t`New note`}</button>
              {canPickFolders() && <button onClick={() => p.files.upload('folder', '')}>{t`Upload a folder…`}</button>}
              <button onClick={() => p.files.upload('files', '')}>{t`Upload files…`}</button>
              <p className="muted desktop-only">{t`You can also drag files and folders here.`}</p>
            </div>
          ) : null}
      </nav>
      {marked && (
        <div className="marked" role="group" aria-label={t`What to do with the selected ones`}>
          <span role="status">{marked.size ? t`${marked.size} selected` : t`Tap what you want to select.`}</span>
          {searching && hits.length > 0 && marked.size < hits.length && <button onClick={() => marks.onMark(hits.map(h => h.path), true)}>{t`All`}</button>}
          <button className="icon" disabled={!marked.size} aria-label={t`Move to folder…`} title={t`Move to folder…`} onClick={withMarked(p.files.askMove)}><FolderInput /></button>
          <button className="icon" disabled={![...marked].some(path => p.vault.notes.has(path))} aria-label={t`Add a tag…`} title={t`Add a tag…`} onClick={withMarked(p.files.askTag)}><Tag /></button>
          <button className="icon" disabled={[...marked].filter(path => p.vault.notes.has(path)).length < 2} aria-label={t`Merge notes`} title={t`Merge notes`} onClick={withMarked(p.files.askMerge)}><Combine /></button>
          <button className="icon" disabled={!marked.size} aria-label={t`Delete`} title={t`Delete`} onClick={withMarked(p.files.remove)}><Trash2 /></button>
          <button onClick={() => setChosen(null)}>{t`Done`}</button>
        </div>
      )}
      {menu && <ContextMenu menu={menu} onClose={() => setMenu(null)} />}
      <footer>
        <span className={p.failed ? 'error' : 'muted'} role="status">{p.status}</span>
        <button className="icon" aria-label={t`Sync now`} title={t`Sync now`} onClick={p.onSync}><RefreshCw /></button>
      </footer>
      <div className="resizer desktop-only" onPointerDown={resize} />
    </aside>
  )
}

function Tags({ vault, onPick }: { vault: Vault; onPick: (tag: string) => void }) {
  const tree = useMemo(() => tagTree(vault.notes.values()), [vault, vault.textVersion, vault.listVersion])
  const render = (list: TagNode[]) => (
    <ul>
      {list.map(t => (
        <li key={t.path}>
          <button className="tag" onClick={() => onPick(t.path)}>#{t.name}<span className="muted">{t.count}</span></button>
          {t.children.length > 0 && render(t.children)}
        </li>
      ))}
    </ul>
  )
  return tree.length ? render(tree) : <p className="muted">{t`No tags yet. Write #something in a note.`}</p>
}

const Snippet = (s: NonNullable<Hit['snippet']>) => <span className="snippet"><Marked {...s} /></span>
/** The name of the note, with the letters that were found in it. If it was found by an alias, that is there too. */
function Name({ hit: { path, name } }: { hit: Hit }) {
  if (!name) return nameOf(path)
  return name.text === nameOf(path) ? <Marked {...name} /> : <>{nameOf(path)} (<Marked {...name} />)</>
}

const TIMES = [['', t`Any time`], ['today', t`Today`], ['7d', t`In the last 7 days`], ['30d', t`In the last 30 days`], ['1y', t`In the last year`]]
/** Fills in the filters of the search. They are part of its text, so they can be typed as well. */
function Filters({ vault, query, onQuery }: { vault: Vault; query: string; onQuery: (q: string) => void }) {
  const folders = useMemo(() => {
    return allFolders(vault).sort(order.compare)
  }, [vault, vault.listVersion])
  const tags = useMemo(() => {
    const list = (nodes: TagNode[]): string[] => nodes.flatMap(n => [n.path, ...list(n.children)])
    return list(tagTree(vault.notes.values()))
  }, [vault, vault.textVersion, vault.listVersion])
  const select = (key: FilterKey, label: string, options: string[][]) => {
    const value = filterOf(query, key)
    // Something else may have been typed.
    const own = options.find(([v]) => v!.toLowerCase() === value.toLowerCase())
    return (
      <label>{label}
        <select value={own ? own[0] : value} onChange={e => onQuery(withFilter(query, key, e.target.value))}>
          {!own && <option value={value}>{value}</option>}
          {options.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
        </select>
      </label>
    )
  }
  return (
    <div className="search-filters" role="group" aria-label={t`Filter the search`}>
      {select('folder', t`Folder`, [['', t`All folders`], ...folders.map(f => [f, f.replaceAll('/', ' / ')])])}
      {select('changed', t`Changed`, TIMES)}
      {select('tag', t`Tag`, [['', t`All tags`], ...tags.map(g => [g, '#' + g])])}
      <p className="muted">{t`Also possible: “exact words”, -“not these”, after:2026-09, before:2026-12-24`}</p>
    </div>
  )
}
