/** What is shared of a deck: a copy of its cards as they are now, without dates, notes and names of notes. */
import { withoutComments } from '../../../shared/comments.ts'
import { redact } from '../../../shared/secrets.ts'
import { exportNotes, type AnkiExport } from '../cards/convert.ts'
import { inDeck } from '../cards/deck.ts'
import { render } from '../cards/markdown.ts'
import type { Question } from '../cards/parse.ts'
import type { CardSettings } from '../cards/settings.ts'

/** Must match server/src/store.ts. `files` says which file stands behind a name in the text. */
export interface SharedCard { front: string; back: string; cloze: boolean; files: Record<string, string> }
export interface DeckCopy { cards: SharedCard[]; anki: AnkiExport['notes']; media: AnkiExport['media'] }

const hide = (text: string) => redact(withoutComments(text))
/** "school/bio/cells" in the deck "school/bio" is "bio/cells". The decks above say more than the visitor needs to know. */
const within = (deck: string, top: string) => deck.slice(top.split('/').slice(0, -1).join('/').length).replace(/^\//, '')

export function copyDeck(questions: Question[], deck: string, s: CardSettings, findFile: (target: string, source: string) => string | null): DeckCopy {
  const list = questions.filter(q => inDeck(q, deck) && q.cards.length).map(q => ({
    ...q, key: hide(q.key), decks: [within(q.decks.find(d => d === deck || d.startsWith(deck + '/'))!, deck)],
    cards: q.cards.map(c => ({ ...c, schedule: null, front: hide(c.front), back: hide(c.back) })),
  }))
  const { notes, media } = exportNotes(list, s, findFile)
  const names = new Map(media.map(m => [m.path, m.name]))
  const cards = list.flatMap(q => q.cards.map(({ front, back }): SharedCard => {
    const files: Record<string, string> = {}
    // Showing the card tells which files it needs.
    const file = (target: string) => {
      const name = names.get(findFile(target, q.path) ?? '')
      if (name) files[target] = name
      return null
    }
    render(front, { file })
    render(back, { file })
    return { front, back, cloze: q.type === 'cloze', files }
  }))
  return { cards, anki: notes, media }
}
