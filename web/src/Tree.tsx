import { BookText, ChevronRight, FileText, Presentation, Shapes, Square, SquareCheck, SquareMinus, Table2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent } from 'react'
import { ContextMenu, menuAt, type MenuAt, type MenuItem } from './ContextMenu.tsx'
import { isInside, type FileActions } from './files.ts'
import { t } from './i18n.ts'
import { desktop } from './desktop.ts'
import { folderOf, isBase, isCanvas, isEditable, isPage, isPdf, isSlides, nameOf } from './links.ts'
import { howOf, isPhone, type How } from './screen.ts'
import { settings, useSettings } from './settings/store.ts'
import { canPickFolders, dropped } from './upload.ts'
import type { Vault } from './vault.ts'

const order = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
/** The folders that are open. All are closed when the app starts; searching or changing the page keeps them. */
const opened = new WeakMap<Vault, Set<string>>()
/** What is being dragged. The browser only tells about it at the end. */
let dragged: { paths: string[] } | { folder: string } | null = null

export interface Marks {
  /** The chosen files, or null if nothing is being chosen. */
  marked: ReadonlySet<string> | null
  /** `rows` is what is shown, for choosing everything in between. */
  onMark: (paths: string[], on: boolean) => void
  /** Chooses one, or with `range` all from the last one to this one. */
  onToggle: (path: string, range: boolean, rows: string[]) => void
  onStart: (path?: string) => void
}
interface Props extends Marks {
  vault: Vault
  openPath: string | null
  /** A folder that was just made. */
  reveal: string | null
  files: FileActions
  onOpen: (path: string, t?: object, how?: How) => void
}

export function MarkBox({ state }: { state: boolean | 'some' }) {
  return state === 'some' ? <SquareMinus /> : state ? <SquareCheck /> : <Square />
}

/** What can be done with a note or file, for the menu of the right mouse button or a long press. */
/** To bring files from this device into a folder. */
export const uploadMenu = (files: FileActions, folder: string): MenuItem[] => [
  { name: t`Upload files…`, run: () => files.upload('files', folder) },
  ...(canPickFolders() ? [{ name: t`Upload a folder…`, run: () => files.upload('folder', folder) }] : []),
]

/** The simple mode has short menus. */
const shorter = (menu: MenuItem[]): MenuItem[] => (settings.get().simple ? menu.filter(i => FEW.has(i.name)) : menu)
const FEW = new Set([t`Open in Nextcloud`, t`Edit in Nextcloud`, t`New note here`, t`New folder here`, t`Upload files…`, t`Export as one document…`, t`Rename`, t`Move to folder…`, t`Pin`, t`Unpin`, t`Share by link`, t`Delete`])

export function fileMenu(path: string, files: FileActions, onOpen: Props['onOpen'], onStart: Marks['onStart']): MenuItem[] {
  const note = !isPage(path)
  return shorter([
    ...(isPhone() ? [] : [{ name: t`Open in a new tab`, run: () => onOpen(path, {}, 'tab') }, { name: t`Open beside`, run: () => onOpen(path, {}, 'beside') }]),
    ...(files.inNextcloud && !/\.md$/i.test(path) ? [{ name: isEditable(path) ? t`Edit in Nextcloud` : t`Open in Nextcloud`, run: () => files.inNextcloud!(path) }] : []),
    { name: t`Rename`, run: () => files.askRename(path) },
    { name: t`Move to folder…`, run: () => files.askMove([path]) },
    ...(/\.md$/i.test(path) ? [{ name: t`Duplicate`, run: () => files.duplicate(path) }, { name: t`Merge with…`, run: () => files.askMerge([path]) }] : []),
    ...(note ? [{ name: files.isPinned(path) ? t`Unpin` : t`Pin`, run: () => files.togglePin(path) }] : []),
    { name: t`Select several`, run: () => onStart(path) },
    { name: t`Delete`, run: () => files.remove([path]), danger: true },
  ])
}

export function Tree({ vault, openPath, reveal, files, onOpen, marked, onMark, onToggle, onStart }: Props) {
  const [shown, setShown] = useState<Set<string>>(() => opened.get(vault) ?? new Set())
  useEffect(() => { opened.set(vault, shown) }, [vault, shown])
  const [menu, setMenu] = useState<MenuAt | null>(null)
  /** The folder under what is being dragged. "" is the top. */
  const [over, setOver] = useState<string | null>(null)
  const opening = useRef<ReturnType<typeof setTimeout>>(undefined)
  const version = vault.listVersion
  const { sortOrder } = useSettings()
  const children = useMemo(() => {
    const map = new Map<string, { folders: Set<string>; files: string[] }>()
    const at = (folder: string) => {
      let e = map.get(folder)
      if (!e) {
        map.set(folder, (e = { folders: new Set(), files: [] }))
        // A note created offline may be in a folder the server does not have yet.
        if (folder) at(folderOf(folder)).folders.add(folder)
      }
      return e
    }
    at('')
    for (const f of vault.folders) at(f)
    for (const path of vault.notes.keys()) at(folderOf(path)).files.push(path)
    for (const path of vault.files.keys()) if (isPage(path)) at(folderOf(path)).files.push(path)
    return map
  }, [vault, version])
  const within = (folder: string): string[] => { const e = children.get(folder)!; return [...e.files, ...[...e.folders].flatMap(within)] }
  // Following a link into a closed folder should show where you are.
  const show = (path: string | null) => {
    if (path) setShown(s => {
      const next = new Set(s)
      for (let f = folderOf(path); f; f = folderOf(f)) next.add(f)
      return next.size === s.size ? s : next
    })
  }
  useEffect(() => show(openPath), [openPath])
  useEffect(() => show(reveal), [reveal])

  // ---- Dragging ----
  const drag = (what: NonNullable<typeof dragged>, text: string) => (e: DragEvent) => {
    dragged = what
    e.dataTransfer.effectAllowed = 'copyMove'
    // In the text of a note it becomes a link.
    if (text) e.dataTransfer.setData('text/plain', text)
  }
  const accepts = (folder: string, e: DragEvent) => {
    if (!dragged) return e.dataTransfer.types.includes('Files')
    if ('folder' in dragged) return folderOf(dragged.folder) !== folder && dragged.folder !== folder && !isInside(folder, dragged.folder)
    return dragged.paths.some(p => folderOf(p) !== folder)
  }
  const leave = () => { clearTimeout(opening.current); setOver(null) }
  const target = (folder: string) => ({
    onDragOver: (e: DragEvent) => {
      e.stopPropagation()
      if (!accepts(folder, e)) return leave()
      e.preventDefault()
      e.dataTransfer.dropEffect = dragged ? 'move' : 'copy'
      if (over === folder) return
      setOver(folder)
      clearTimeout(opening.current)
      // A closed folder opens if one waits over it.
      if (folder) opening.current = setTimeout(() => setShown(s => new Set(s).add(folder)), 700)
    },
    onDrop: (e: DragEvent) => {
      e.stopPropagation()
      if (!accepts(folder, e)) return
      e.preventDefault()
      leave()
      const what = dragged
      dragged = null
      if (!what) void dropped(e.dataTransfer).then(u => files.add(u, folder), () => {})
      else if ('folder' in what) files.moveFolder(what.folder, folder)
      else files.move(what.paths, folder)
      if (folder) setShown(s => new Set(s).add(folder))
    },
  })

  const folderMenu = (folder: string): MenuItem[] => {
    const offline = files.isOffline(folder)
    return [
      { name: t`New note here`, run: () => files.newNote(folder) },
      { name: t`New folder here`, run: () => files.newFolder(folder) },
      ...uploadMenu(files, folder),
      ...(within(folder).some(p => vault.notes.has(p)) ? [{ name: t`Export as one document…`, run: () => files.askBook(folder) }] : []),
      { name: t`Rename`, run: () => files.askRenameFolder(folder) },
      { name: t`Move to folder…`, run: () => files.askMoveFolder(folder) },
      ...(within(folder).length ? [{ name: t`Select everything in it`, run: () => { onStart(); onMark(within(folder), true); setShown(s => new Set(s).add(folder)) } }] : []),
      ...(!desktop && within(folder).some(p => vault.notes.has(p)) ? [{ name: t`Share by link`, run: () => files.shareFolder(folder) }] : []),
      ...(offline === null ? [] : [{ name: t`Images and files also offline`, checked: offline, run: () => files.toggleOffline(folder) }]),
      { name: t`Delete`, run: () => files.removeFolder(folder), danger: true },
    ]
  }

  const movable = !isPhone()
  const byName = (a: string, b: string) => order.compare(nameOf(a), nameOf(b)) * (sortOrder === 'za' ? -1 : 1)
  /** The files as they are shown, from top to bottom. */
  const rows: string[] = []
  const render = (folder: string) => {
    const e = children.get(folder)!
    return (
      <ul>
        {[...e.folders].sort(byName).map(f => {
          const inside = marked && within(f)
          const count = inside ? inside.filter(p => marked!.has(p)).length : 0
          return (
            <li key={f} className={over === f ? 'over' : ''} {...target(f)}>
              <div className="row">
                <button className="folder" aria-expanded={shown.has(f)} draggable={movable} onDragStart={drag({ folder: f }, '')} onDragEnd={leave}
                  onContextMenu={e => setMenu(menuAt(e, f.split('/').at(-1)!, shorter(folderMenu(f))))}
                  onClick={() => setShown(s => { const n = new Set(s); if (!n.delete(f)) n.add(f); return n })}><ChevronRight />{f.split('/').at(-1)}</button>
                {inside && inside.length > 0 && <button className="mark" role="checkbox" aria-checked={count === inside.length ? true : count ? 'mixed' : false} aria-label={t`Everything in ${f.split('/').at(-1)}`}
                  onClick={() => onMark(inside, count < inside.length)}><MarkBox state={count === inside.length ? true : count ? 'some' : false} /></button>}
              </div>
              {shown.has(f) && render(f)}
            </li>
          )
        })}
        {[...e.files].sort(byName).map(path => {
          rows.push(path)
          const on = marked?.has(path) ?? false
          const click = (e: MouseEvent) => (marked ? onToggle(path, e.shiftKey, rows) : onOpen(path, {}, howOf(e)))
          return (
            <li key={path}>
              <button className="file" {...(marked ? { role: 'checkbox', 'aria-checked': on } : { 'aria-current': path === openPath ? 'page' as const : undefined })}
                draggable={movable} onDragStart={drag({ paths: on ? [...marked!] : [path] }, `[[${vault.links.linkText(path, '')}]]`)} onDragEnd={leave}
                onClick={click} onAuxClick={e => { if (e.button === 1) onOpen(path, {}, 'tab') }}
                onContextMenu={e => setMenu(menuAt(e, nameOf(path), fileMenu(path, files, onOpen, onStart)))}>{marked && <MarkBox state={on} />}{isPage(path) && <DocumentIcon path={path} />}{nameOf(path)}</button>
            </li>
          )
        })}
      </ul>
    )
  }
  return (
    <div className={`tree ${over === '' ? 'over' : ''}`} {...target('')} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) leave() }}>
      {render('')}
      {menu && <ContextMenu menu={menu} onClose={() => setMenu(null)} />}
    </div>
  )
}

export const DocumentIcon = ({ path }: { path: string }) => (isPdf(path) ? <BookText /> : isSlides(path) ? <Presentation /> : isBase(path) ? <Table2 /> : isCanvas(path) ? <Shapes /> : <FileText />)
