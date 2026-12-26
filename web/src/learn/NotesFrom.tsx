import { useMemo, useState } from 'react'
import { deckTree, questionsOf, type Deck } from '../cards/deck.ts'
import type { CardSettings } from '../cards/settings.ts'
import type { FileTexts } from '../fileTexts.ts'
import { allFolders } from '../files.ts'
import { locale, t } from '../i18n.ts'
import { folderOf, nameOf } from '../links.ts'
import { allTags } from '../meta.ts'
import { settings } from '../settings/store.ts'
import type { Vault } from '../vault.ts'
import { chosenBy, choiceKey, isDocumentText, MOST, sourcesOf, type Choice, type Source } from './summary.ts'

const MANY = new Intl.NumberFormat(locale)
export interface Start { topic: string; choice?: Choice; paths?: string[] }
/** Lets the user choose the notes that the AI may read for an exam: by deck, folder or tag, and single ones. */
export function useNotesFrom(vault: Vault, texts: FileTexts, cards: CardSettings | null, day: string, templates: string, start: Start) {
  const questions = useMemo(() => (cards ? questionsOf(vault, cards) : []), [vault, cards])
  const docs = useMemo(() => texts.docs().filter(isDocumentText), [texts])
  const by = (c: Choice) => chosenBy(c, vault.notes.values(), docs, questions, templates)
  const [choice, setChoice] = useState(start.choice ? choiceKey(start.choice) : '')
  const [list, setList] = useState<string[]>(() => start.paths ?? (start.choice ? by(start.choice) : []))
  const [off, setOff] = useState<ReadonlySet<string>>(new Set())
  const groups = useMemo(() => {
    const decks: string[] = []
    const walk = (d: Deck) => { for (const c of d.children) { decks.push(c.path); walk(c) } }
    walk(deckTree(questions, day))
    return [
      { kind: 'deck' as const, label: t`Flashcards`, names: questions.length ? ['', ...decks] : [] },
      { kind: 'folder' as const, label: t`Folders`, names: allFolders(vault).sort((a, b) => a.localeCompare(b)) },
      { kind: 'tag' as const, label: t`Tags`, names: allTags(vault.notes.values()).sort((a, b) => a.localeCompare(b)) },
    ].filter(g => g.names.length)
  }, [vault, questions, day])
  const used = useMemo(() => list.filter(p => !off.has(p)), [list, off])
  return {
    vault, docs, groups, choice, list, off, used,
    choose: (value: string) => {
      setChoice(value)
      const at = value.indexOf(':')
      if (at > 0) { setList(by({ kind: value.slice(0, at) as Choice['kind'], name: value.slice(at + 1) })); setOff(new Set()) }
    },
    toggle: (p: string) => setOff(o => { const n = new Set(o); if (!n.delete(p)) n.add(p); return n }),
    add: (p: string) => setList(l => (l.includes(p) ? l : [...l, p])),
  }
}
export type NotesFrom = ReturnType<typeof useNotesFrom>
export const sizeOf = (sources: Source[]) => sources.reduce((n, s) => n + s.text.length, 0)
/** The passages, with links that work in a note at `to`. */
export const useSources = (from: NotesFrom, to: string) => useMemo(() => sourcesOf(from.used, from.vault, from.docs, to, settings.get().aiHideSecrets), [from.used, from.vault, from.docs, folderOf(to)])

export function ChooseNotes({ from }: { from: NotesFrom }) {
  return (
    <label>{t`Notes from`}<select value={from.choice} onChange={e => from.choose(e.target.value)}>
      <option value="">{t`Choose…`}</option>
      {from.groups.map(g => <optgroup key={g.kind} label={g.label}>{g.names.map(n => <option key={n} value={choiceKey({ kind: g.kind, name: n })}>{n ? (g.kind === 'tag' ? '#' + n.replace(/^#/, '') : n.replaceAll('/', ' / ')) : t`All flashcards`}</option>)}</optgroup>)}
    </select></label>
  )
}
export type PickNote = (title: string, paths: string[], run: (path: string) => void) => void
export function ChosenNotes({ from, sources, onPick }: { from: NotesFrom; sources: Source[]; onPick: PickNote }) {
  const { vault, docs, list, off, used } = from
  const size = sizeOf(sources)
  const words = sources.reduce((n, s) => n + s.text.split(/\s+/).length, 0)
  return (
    <>
      {list.length > 0 && <ul className="summary-notes">{list.map(p => (
        <li key={p}><label><input type="checkbox" checked={!off.has(p)} onChange={() => from.toggle(p)} />{vault.notes.has(p) ? nameOf(p) : p.split('/').at(-1)} <small className="muted">{folderOf(p)}</small></label></li>
      ))}</ul>}
      <div className="summary-size">
        <button type="button" onClick={() => onPick(t`Add a note or document`, [...vault.notes.keys(), ...docs.map(d => d.path)].filter(p => !list.includes(p)), from.add)}>{t`Add a note or document…`}</button>
        {used.length > 0 && <small className={size > MOST ? 'error' : 'muted'}>{size > MOST ? t`That is too much text at once. Choose fewer notes` : t`${MANY.format(used.length)} chosen, about ${MANY.format(words)} words`}</small>}
      </div>
    </>
  )
}
