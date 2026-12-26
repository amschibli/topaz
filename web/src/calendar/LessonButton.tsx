import { NotebookPen, NotebookText } from 'lucide-react'
import { t } from '../i18n.ts'
import type { Vault } from '../vault.ts'
import type { Occurrence } from './events.ts'
import { findLesson } from './lessons.ts'

/** Leads to the note for this event, or makes one. */
export function LessonButton({ vault, event, onOpen }: { vault: Vault; event: Occurrence; onOpen: (o: Occurrence) => void }) {
  const there = findLesson(vault, event) !== null
  const title = event.title || t`Untitled`
  const label = there ? t`Open the note for “${title}”` : t`Create a note for “${title}”`
  return <button className={`lesson ${there ? 'there' : ''}`} aria-label={label} title={label} onClick={() => onOpen(event)}>{there ? <NotebookText /> : <NotebookPen />}</button>
}
