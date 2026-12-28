import { phoneApp } from './desktop.ts'
import { t } from './i18n.ts'
import { Calendar, FileText, GalleryVerticalEnd, GraduationCap, House, ListTodo, Settings, Sparkles, StickyNote, Waypoints, type LucideIcon } from 'lucide-react'

export type View = 'home' | 'notes' | 'calendar' | 'tasks' | 'cards' | 'learn' | 'graph'
interface Props { /** What the user has switched off. */ off: readonly string[]; view: View | null; assistant: boolean; tasks: number; cards: number; onView: (v: View) => void; onAssistant: () => void; scratch: boolean; onScratch: () => void; onSettings: () => void }

/** The main navigation: at the left on a PC, at the bottom on a phone. */
export function Rail(p: Props) {
  const item = (view: View, name: string, Icon: LucideIcon, only = '', count = 0) => !p.off.includes(view) && (
    <button className={only} aria-label={count ? t`${name}, ${count} due` : undefined} aria-current={p.view === view ? 'page' : undefined} onClick={() => p.onView(view)}>
      <span className="glyph"><Icon />{count > 0 && <span className="badge">{count > 99 ? '99+' : count}</span>}</span>
      <span>{name}</span>
    </button>
  )
  return (
    <nav className="rail" aria-label={t`Main`}>
      {item('home', t`Home`, House)}
      {item('notes', t`Notes`, FileText, 'phone-only')}
      {item('calendar', t`Calendar`, Calendar)}
      {item('tasks', t`Tasks`, ListTodo, '', p.tasks)}
      {item('cards', t`Flashcards`, GalleryVerticalEnd, '', p.cards)}
      {item('learn', t`Learn`, GraduationCap, 'desktop-only')}
      {item('graph', t`Graph`, Waypoints, 'desktop-only')}
      {!phoneApp && !p.off.includes('ai') && <button aria-expanded={p.assistant} onClick={p.onAssistant}><span className="glyph"><Sparkles /></span><span>{t`Ask AI`}</span></button>}
      {!p.off.includes('scratch') && <button className="desktop-only" aria-expanded={p.scratch} onClick={p.onScratch}><span className="glyph"><StickyNote /></span><span>{t`Scratchpad`}</span></button>}
      <button className="desktop-only last" onClick={p.onSettings}><span className="glyph"><Settings /></span><span>{t`Settings`}</span></button>
    </nav>
  )
}
