import { Bold, GalleryVerticalEnd, Heading, ImagePlus, List, Undo2 } from 'lucide-react'
import { t } from '../i18n.ts'

type What = 'bold' | 'heading' | 'list' | 'picture' | 'card' | 'undo'
const BUTTONS = [['bold', t`Bold`, Bold], ['heading', t`Heading`, Heading], ['list', t`List`, List], ['picture', t`Picture`, ImagePlus], ['undo', t`Undo`, Undo2]] as const
/** The buttons of the simple mode, so that nobody has to know the signs of Markdown. On a phone they are above the keyboard. */
export function SimpleBar({ phone = false, cards, run }: { phone?: boolean; cards: boolean; run: (what: What) => void }) {
  return (
    <div className={`simple-bar ${phone ? 'on-phone' : ''}`} role="toolbar" aria-label={t`Formatting`} onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()}>
      {BUTTONS.map(([what, name, Icon]) => <button type="button" key={what} aria-label={name} title={name} onClick={() => run(what)}><Icon />{!phone && <span>{name}</span>}</button>)}
      {cards && <button type="button" className="make-card" aria-label={t`Create flashcard`} onClick={() => run('card')}><GalleryVerticalEnd /><span>{phone ? t`Card` : t`Create flashcard`}</span></button>}
    </div>
  )
}
