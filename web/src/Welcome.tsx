import { GalleryVerticalEnd, PenLine, Search, Settings } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { phoneApp } from './desktop.ts'
import { t } from './i18n.ts'
import { isPhone } from './screen.ts'
import { Packs } from './settings/AreasPart.tsx'
import { useSettings } from './settings/store.ts'

/** Only what everybody needs at once. Flashcards, tasks and the other parts say how they work on their own page, as long as that is empty. */
const TIPS: { icon: typeof Search; name: string; about: () => string; simple?: boolean }[] = [
  { icon: PenLine, name: t`Write`, about: () => t`“New note” starts a note. Type [[ in it to link to another one, and / to insert a table, a picture or something else.`, simple: false },
  { icon: PenLine, name: t`Write`, about: () => t`“New note” starts a note. While you write, there are buttons for bold text, headings, lists and pictures.`, simple: true },
  { icon: GalleryVerticalEnd, name: t`Flashcards`, about: () => t`“Create flashcard” makes a card from a question and an answer. Topaz asks you again at the right time.`, simple: true },
  { icon: Search, name: t`Find`, about: () => (isPhone() ? t`The search above your notes looks through all of them, also through PDF files.` : t`Ctrl+K searches all notes. Ctrl+P finds every function of Topaz by its name.`), simple: false },
  { icon: Settings, name: t`Adjust`, about: () => t`In the settings under “What you see” you switch parts of Topaz on or off at any time.` },
]

/** Greets someone with a new account: first asks what they need, then says how to begin. */
export function Welcome({ onClose, onRestore, onExample, empty }: { onClose: () => void; /** Adds a note to try out. Null without flashcards. */ onExample: (() => void) | null; /** Certainly has no notes yet: before the first sync, nobody knows. */ empty: boolean; /** For the app on a phone, whose notes are gone if it was deleted. */ onRestore: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const { simple } = useSettings()
  const [chosen, setChosen] = useState(false)
  // Whoever brings notes along may not want another one among them.
  const [wanted, setWanted] = useState<boolean | null>(null)
  const example = wanted ?? empty
  useEffect(() => { ref.current!.showModal() }, [])
  // The button that was pressed is gone, and a screen reader should say what is there now.
  useEffect(() => { heading.current!.focus(); ref.current!.scrollTop = 0 }, [chosen])
  return (
    <dialog ref={ref} className="wide welcome" aria-labelledby="welcome-title" onClose={onClose}>
      {!chosen ? (
        <>
          <h2 id="welcome-title" ref={heading} tabIndex={-1}><img src="/logo.svg" alt="" />{t`Welcome to Topaz`}</h2>
          <p>{t`Your notes are ordinary text files. They belong to you, and other programs can open them, too.`}</p>
          <h3>{t`What do you use Topaz for?`}</h3>
          <p className="muted">{t`Topaz then shows only what you need. You can change that at any time.`}</p>
          <Packs onChosen={() => setChosen(true)} />
          <div className="actions">{phoneApp && <button onClick={() => { onRestore(); ref.current!.close() }}>{t`Bring back from ZIP…`}</button>}<button onClick={() => ref.current!.close()}>{t`Skip`}</button></div>
        </>
      ) : (
        <>
          <h2 id="welcome-title" ref={heading} tabIndex={-1}>{t`This is how you begin`}</h2>
          <ul className="tips">
            {TIPS.filter(x => (x.simple ?? simple) === simple).map(({ icon: Icon, name, about }) => <li key={name}><Icon /><div><strong>{name}</strong><p>{about()}</p></div></li>)}
          </ul>
          {onExample && <label className="check"><input type="checkbox" checked={example} onChange={e => setWanted(e.target.checked)} />{t`Add an example: a picture with hidden labels as flashcards`}</label>}
          <div className="actions">
            <button onClick={() => setChosen(false)}>{t`Back`}</button>
            <button className="primary" onClick={() => { if (example) onExample?.(); ref.current!.close() }}>{t`Let’s go`}</button>
          </div>
        </>
      )}
    </dialog>
  )
}
