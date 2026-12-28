import { CalendarDays, GalleryVerticalEnd, PenLine, Search, Settings } from 'lucide-react'
import type { RefObject } from 'react'
import { phoneApp } from '../desktop.ts'
import { t } from '../i18n.ts'

const TIPS = [
  { icon: PenLine, name: t`Write`, about: t`“New note” starts a note. While you write, there are buttons for bold text, headings, lists and pictures.` },
  { icon: GalleryVerticalEnd, name: t`Flashcards`, about: t`“Create flashcard” makes a card from a question and an answer. Topaz asks you again at the right time.` },
  { icon: CalendarDays, name: t`Calendar`, about: t`Shows your events. You add your calendar in the settings under “Calendar and tasks”.` },
  { icon: Search, name: t`Find`, about: t`The search above your notes looks through all of them.` },
  { icon: Settings, name: t`More`, about: t`Topaz can do much more. In the settings under “Areas” you switch off the simple mode at any time.` },
]
/** The app has no calendar yet. */
const HERE = TIPS.filter(x => !phoneApp || x.icon !== CalendarDays)
/** How to begin in the simple mode. */
export function SimpleTips({ heading, onBack, onDone }: { heading: RefObject<HTMLHeadingElement | null>; onBack: () => void; onDone: () => void }) {
  return (
    <>
      <h2 id="welcome-title" ref={heading} tabIndex={-1}>{t`This is how you begin`}</h2>
      <ul className="tips">{HERE.map(({ icon: Icon, name, about }) => <li key={name}><Icon /><div><strong>{name}</strong><p>{about}</p></div></li>)}</ul>
      <div className="actions">
        <button onClick={onBack}>{t`Back`}</button>
        <button className="primary" onClick={onDone}>{t`Let’s go`}</button>
      </div>
    </>
  )
}
