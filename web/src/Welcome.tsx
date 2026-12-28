import { CalendarDays, GalleryVerticalEnd, GraduationCap, ListChecks, PenLine, Search, Settings, TerminalSquare } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { phoneApp } from './desktop.ts'
import { t } from './i18n.ts'
import { isPhone } from './screen.ts'
import { isOn, type Area } from './settings/areas.ts'
import { Packs } from './settings/AreasPart.tsx'
import { useSettings } from './settings/store.ts'
import { SimpleTips } from './simple/SimpleTips.tsx'

const TIPS: { icon: typeof Search; name: string; about: () => string; area?: Area }[] = [
  { icon: PenLine, name: t`Write`, about: () => t`“New note” starts a note. Type [[ in it to link to another one, and / to insert a table, a picture or something else.` },
  { icon: GalleryVerticalEnd, name: t`Flashcards`, about: () => t`Give a note the tag #flashcards and write “Question::Answer” on a line. Topaz then asks you again at the right time.`, area: 'cards' },
  { icon: GraduationCap, name: t`Learn`, about: () => t`Enter an exam, and Topaz tells you how much to study each day.`, area: 'learn' },
  { icon: ListChecks, name: t`Tasks`, about: () => t`A line that begins with “- [ ]” is a task. You find those of all notes together under “Tasks”.` },
  { icon: TerminalSquare, name: t`Runbooks`, about: () => t`Give a note the tag #runbook, and you can tick off its steps each time you need them.`, area: 'runbooks' },
  { icon: CalendarDays, name: t`Calendar`, about: () => t`Your events and tasks in one place. You add a calendar in the settings under “Connections”.` },
  { icon: Search, name: t`Find`, about: () => (isPhone() ? t`The search above your notes looks through all of them, also through PDF files.` : t`Ctrl+K searches all notes. Ctrl+P finds every function of Topaz by its name.`) },
  { icon: Settings, name: t`Adjust`, about: () => t`In the settings under “What you see” you switch parts of Topaz on or off at any time.` },
]

/** The app has no calendar yet. */
const HERE = TIPS.filter(x => !phoneApp || x.icon !== CalendarDays)

/** Greets someone with a new account: first asks what they need, then says how to begin. */
export function Welcome({ onClose, onRestore }: { onClose: () => void; /** For the app on a phone, whose notes are gone if it was deleted. */ onRestore: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const s = useSettings()
  const [chosen, setChosen] = useState(false)
  useEffect(() => { ref.current!.showModal() }, [])
  // The button that was pressed is gone, and a screen reader should say what is there now.
  useEffect(() => { heading.current!.focus(); ref.current!.scrollTop = 0 }, [chosen])
  return (
    <dialog ref={ref} className="wide welcome" aria-labelledby="welcome-title" onClose={onClose}>
      {!chosen ? (
        <>
          <h2 id="welcome-title" ref={heading} tabIndex={-1}><img src="/logo.svg" alt="" />{t`Welcome to Topaz`}</h2>
          <p>{t`Topaz is for your notes, flashcards, tasks and events. Your notes are ordinary text files (Markdown). They belong to you, and you can also open them with other programs.`}</p>
          <h3>{t`What do you use Topaz for?`}</h3>
          <p className="muted">{t`Topaz then shows only what you need. You can change that at any time.`}</p>
          <Packs onChosen={() => setChosen(true)} />
          <div className="actions">{phoneApp && <button onClick={() => { onRestore(); ref.current!.close() }}>{t`Bring back from ZIP…`}</button>}<button onClick={() => ref.current!.close()}>{t`Skip`}</button></div>
        </>
      ) : s.simple ? <SimpleTips heading={heading} onBack={() => setChosen(false)} onDone={() => ref.current!.close()} /> : (
        <>
          <h2 id="welcome-title" ref={heading} tabIndex={-1}>{t`This is how you begin`}</h2>
          <ul className="tips">
            {HERE.filter(x => !x.area || isOn(s, x.area)).map(({ icon: Icon, name, about }) => <li key={name}><Icon /><div><strong>{name}</strong><p>{about()}</p></div></li>)}
          </ul>
          <div className="actions">
            <button onClick={() => setChosen(false)}>{t`Back`}</button>
            <button className="primary" onClick={() => ref.current!.close()}>{t`Let’s go`}</button>
          </div>
        </>
      )}
    </dialog>
  )
}
