import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { parseNote } from './cards/parse.ts'
import type { CardSettings } from './cards/settings.ts'
import { t } from './i18n.ts'
import { folderOf, nameOf } from './links.ts'
import { countWords, outlineOf } from './outline.ts'
import { Pick } from './Pick.tsx'
import { mergeNotes, nameFrom, sectionPart, type Part } from './reshape.ts'
import { isBoard } from './tasks/board.ts'
import type { Vault } from './vault.ts'

const freeName = (vault: Vault, folder: string, name: string) => {
  const taken = new Set([...vault.notes.keys()].map(p => p.toLowerCase()))
  const at = (n: number) => [folder, name + (n > 1 ? ` ${n}` : '')].filter(Boolean).join('/')
  for (let n = 1; ; n++) if (!taken.has(at(n).toLowerCase() + '.md')) return at(n)
}

/** Which part becomes a note, and how it is called. */
export function SplitDialog({ vault, path, selected, settings, onSplit, onClose }: { vault: Vault; path: string; selected: Part | null; settings: CardSettings | null; onSplit: (text: string, part: Part, to: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [text] = useState(() => vault.notes.get(path)!.text)
  const headings = useMemo(() => outlineOf(text), [text])
  const [which, setWhich] = useState(selected ? -1 : Math.max(0, headings.findIndex(h => h.at > 0 && h.level > 1)))
  const [typed, setTyped] = useState<string | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { ref.current!.showModal() }, [])
  const part = which < 0 ? selected! : sectionPart(text, which)
  const taken = text.slice(part.from, part.to)
  const suggested = useMemo(() => freeName(vault, folderOf(path), nameFrom(taken) || t`New note`), [vault, path, taken])
  const [words, cards] = useMemo(() => [countWords(taken), settings ? parseNote(path, text, settings).filter(q => q.from >= part.from && q.from < part.to).length : 0], [taken])
  const top = Math.min(...headings.map(h => h.level))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const name = (typed ?? suggested).trim().replace(/^\/+|\/+$/g, '').replace(/\.md$/i, '')
    try { onSplit(text, part, name + '.md'); ref.current!.close() } catch (x) { setError(x instanceof Error ? x.message : t`Something went wrong`) }
  }
  return (
    <dialog ref={ref} className="reshape" aria-label={t`Make a part a note of its own`} onClose={onClose}>
      <form onSubmit={submit}>
        <h2>{t`Make a part a note of its own`}</h2>
        <label>{t`Part`}
          <select value={which} onChange={e => setWhich(Number(e.target.value))}>
            {selected && <option value={-1}>{t`The selected text`}</option>}
            {headings.map((h, i) => <option key={i} value={i}>{'\u2003'.repeat(h.level - top) + h.title}</option>)}
          </select>
        </label>
        <blockquote>{taken.length > 300 ? taken.slice(0, 300) + '…' : taken}</blockquote>
        <p className="muted">{[words === 1 ? t`1 word` : t`${words} words`, cards === 1 ? t`1 flashcard` : cards > 1 && t`${cards} flashcards`].filter(Boolean).join(' · ')}</p>
        <label>{t`Name, with folder`}<input value={typed ?? suggested} onChange={e => setTyped(e.target.value)} onFocus={e => e.target.setSelectionRange(folderOf(e.target.value).length && folderOf(e.target.value).length + 1, e.target.value.length)} autoFocus required spellCheck={false} /></label>
        <p className="muted">{t`A link stays where the part was. Links to its headings lead to the new note.`}</p>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" onClick={() => ref.current!.close()}>{t`Cancel`}</button>
          <button className="primary">{t`Create`}</button>
        </div>
      </form>
    </dialog>
  )
}

/** Which notes go into one, and in what order. */
export function MergeDialog({ vault, start, settings, onMerge, onClose }: { vault: Vault; start: string[]; settings: CardSettings | null; onMerge: (paths: string[]) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [paths, setPaths] = useState(start)
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { ref.current!.showModal() }, [])
  const swap = (a: number, b: number) => setPaths(p => { const next = [...p]; [next[a], next[b]] = [next[b]!, next[a]!]; return next })
  const [before, after] = useMemo(() => (paths.length > 1 && paths.every(p => vault.notes.has(p)) ? mergeNotes(vault.notes, vault.files.keys(), paths, settings).cards : [0, 0]), [vault, paths, settings])
  const submit = (e: FormEvent) => {
    e.preventDefault()
    try { onMerge(paths); ref.current!.close() } catch (x) { setError(x instanceof Error ? x.message : t`Something went wrong`) }
  }
  return (
    <dialog ref={ref} className="reshape" aria-label={t`Merge notes`} onClose={e => { if (e.target === ref.current) onClose() }}>
      <form onSubmit={submit}>
        <h2>{t`Merge notes`}</h2>
        <p className="muted">{t`All go into the first note, below each other. It keeps its name and its properties. Links to the others lead to their part in it.`}</p>
        <ol>
          {paths.map((p, i) => (
            <li key={p}>
              <span><strong>{nameOf(p)}</strong> <small>{folderOf(p)}</small></span>
              <button type="button" className="icon" disabled={i === 0} aria-label={t`Move “${nameOf(p)}” up`} title={t`Up`} onClick={() => swap(i, i - 1)}><ArrowUp /></button>
              <button type="button" className="icon" disabled={i === paths.length - 1} aria-label={t`Move “${nameOf(p)}” down`} title={t`Down`} onClick={() => swap(i, i + 1)}><ArrowDown /></button>
              <button type="button" className="icon" aria-label={t`Leave out “${nameOf(p)}”`} title={t`Leave out`} onClick={() => setPaths(paths.filter(x => x !== p))}><X /></button>
            </li>
          ))}
        </ol>
        <button type="button" className="reshape-button" onClick={() => setAdding(true)}><Plus />{t`Add a note…`}</button>
        {before !== after && <p role="status">{t`Flashcards: ${before} now, ${after} afterwards. The tags of the notes decide what is a flashcard.`}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" onClick={() => ref.current!.close()}>{t`Cancel`}</button>
          <button className="primary" disabled={paths.length < 2}>{paths.length < 2 ? t`Merge` : t`Merge ${paths.length} notes`}</button>
        </div>
      </form>
      {adding && <Pick title={t`Add a note…`} paths={[...vault.notes.values()].filter(n => !paths.includes(n.path) && !isBoard(n.text)).map(n => n.path)} onPick={p => setPaths([...paths, p])} onClose={() => setAdding(false)} />}
    </dialog>
  )
}
