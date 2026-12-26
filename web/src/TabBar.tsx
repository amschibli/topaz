import { FileText, Plus, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { t } from './i18n.ts'
import { folderOf, nameOf } from './links.ts'
import type { Tabs } from './tabs.ts'

/** The open notes at the top of the window on a PC. */
export function TabBar({ open, shown, onOpen, onClose, onMove, onNew }: { open: Tabs; shown: string | null; onOpen: (path: string) => void; onClose: (path: string) => void; onMove: (path: string, to: string) => void; onNew: () => void }) {
  const [dragged, setDragged] = useState<string | null>(null)
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => { list.current?.querySelector('[aria-current=page]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [shown, open.tabs.length])
  const names = open.tabs.map(nameOf)
  return (
    <nav className="open-notes desktop-only" aria-label={t`Open notes`}>
      <ul ref={list}>
        {open.tabs.map((path, i) => {
          const name = names[i]!
          // Two notes with the same name need their folder to tell them apart.
          const folder = names.indexOf(name) !== names.lastIndexOf(name) ? folderOf(path) : ''
          return (
            <li key={path} className={`${path === shown ? 'shown' : ''} ${shown && path === open.other ? 'beside' : ''}`} draggable
              onDragStart={e => { setDragged(path); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', name) }} onDragEnd={() => setDragged(null)}
              onDragOver={e => { if (dragged) e.preventDefault() }} onDrop={e => { if (dragged) { e.preventDefault(); onMove(dragged, path) } }}
              onMouseDown={e => { if (e.button === 1) e.preventDefault() }} onAuxClick={e => { if (e.button === 1) onClose(path) }}>
              <button aria-current={path === shown ? 'page' : undefined} title={path.replace(/\.md$/i, '')} onClick={() => onOpen(path)}>
                {/\.pdf$/i.test(path) && <FileText />}{name}{folder && <small> {folder}</small>}
              </button>
              <button className="close-tab" aria-label={t`Close ${name}`} title={t`Close`} onClick={() => onClose(path)}><X /></button>
            </li>
          )
        })}
      </ul>
      <button className="icon" aria-label={t`Open a note in a new tab`} title={t`Open a note in a new tab`} onClick={onNew}><Plus /></button>
    </nav>
  )
}
