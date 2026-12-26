import { GalleryVerticalEnd, GraduationCap, Sparkles } from 'lucide-react'
import type { EventNote } from '../calendar/lessons.ts'
import { t } from '../i18n.ts'

interface Props { notes: EventNote[]; onAsk: (paths: string[]) => void; onCards: (path: string) => void; onOpen: (path: string) => void }
/** A short repetition on the same day, when it helps most. Only for lessons with something in their notes. */
export function LessonsToday({ notes, onAsk, onCards, onOpen }: Props) {
  if (!notes.length) return null
  return (
    <section className="lessons-today">
      <h2><GraduationCap />{t`Today’s lessons`}</h2>
      <ul className="note-links">{notes.map(n => (
        <li key={n.path}><button onClick={() => onOpen(n.path)}><span>{n.subject}</span></button>
          <button className="icon" aria-label={t`Flashcards from ${n.subject}`} title={t`Flashcards from ${n.subject}`} onClick={() => onCards(n.path)}><GalleryVerticalEnd /></button></li>
      ))}</ul>
      <button className="with-icon" onClick={() => onAsk(notes.map(n => n.path))}><Sparkles />{t`Ask me a few questions`}</button>
    </section>
  )
}
/** Lessons that are over, and have notes to ask about. `time` is "18:30". */
export const toRepeat = (notes: EventNote[], time: string) => (notes.some(n => n.kind === 'lesson' && n.until > time) ? [] : notes.filter(n => n.kind === 'lesson' && n.written))
