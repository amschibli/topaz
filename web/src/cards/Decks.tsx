import { cardsText, notesText, t } from '../i18n.ts'
import { ChevronRight, Headphones, Pause, Share2, Sparkles } from 'lucide-react'
import { useRef, useState } from 'react'
import { ContextMenu, menuAt, type MenuAt } from '../ContextMenu.tsx'
import { api } from '../api.ts'
import { alone } from '../desktop.ts'
import { ShareDeck } from '../share/ShareDeck.tsx'
import type { Vault } from '../vault.ts'
import { exportNotes, planImport } from './convert.ts'
import { deckTree, pauseCard, questionsOf, type Deck, type Item } from './deck.ts'
import { cardLine, difficultCards, examOpen, setExam } from './exam.ts'
import { CardList } from './Exam.tsx'
import { ImproveCard } from './ImproveCard.tsx'
import { useReviewCounts } from './log.ts'
import { OutdatedCards } from './OutdatedCards.tsx'
import { useOutdated } from './useOutdated.ts'
import { PausedCards } from './PausedCards.tsx'
import { Statistics } from './Statistics.tsx'
import { ExportTable, ImportTable } from './TableDialogs.tsx'
import { tableNotes, type TableOptions } from './table.ts'
import { UntaggedCards } from './UntaggedCards.tsx'
import { WeakTopics } from './WeakTopics.tsx'
import { canSpeak } from '../voice.ts'
import type { CardConfig } from './useCardSettings.ts'


const IMPORTING = t`Importing…`
const EXPORTING = t`Exporting…`

const OPEN = 'topaz-decks:'
/** Decks whose subdecks this device shows or hides other than at first. */
const readToggled = (dbName: string): Set<string> => {
  try { const list: unknown = JSON.parse(localStorage.getItem(OPEN + dbName) ?? '[]'); return new Set(Array.isArray(list) ? list.filter(x => typeof x === 'string') : []) } catch { return new Set() }
}

export function Decks({ vault, dbName, config, day, onOpen, onAiSettings }: { vault: Vault; dbName: string; config: CardConfig; day: string; onAiSettings: () => void; onOpen: (path: string, at: { from: number; to: number }) => void }) {
  const counts = useReviewCounts(dbName)
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null)
  /** The difficult card that the AI is to improve, and what came of the last one. */
  const [improving, setImproving] = useState<Item | null>(null)
  const [improved, setImproved] = useState<{ text: string; undo?: () => void } | null>(null)
  const [busy, setBusy] = useState('')
  const [table, setTable] = useState<'import' | 'export' | null>(null)
  const [menu, setMenu] = useState<MenuAt | null>(null)
  const [sharing, setSharing] = useState<Deck | null>(null)
  const [toggled, setToggled] = useState(() => readToggled(dbName))
  const toggle = (path: string) => {
    const next = new Set(toggled)
    if (!next.delete(path)) next.add(path)
    setToggled(next)
    try { localStorage.setItem(OPEN + dbName, JSON.stringify([...next])) } catch { /* no space; they are closed again next time */ }
  }
  const file = useRef<HTMLInputElement>(null)
  const { settings, problem } = config
  const outdated = useOutdated(vault, problem ? null : settings)
  if (!settings) return <div className="cards"><p className={problem ? 'error' : 'muted'} role="status">{problem ?? t`Loading…`}</p></div>
  const questions = questionsOf(vault, settings)
  const root = deckTree(questions, day)
  const difficult = difficultCards(questions, settings)

  async function run(label: string, fn: () => Promise<string>) {
    setBusy(label)
    setMessage(null)
    try { setMessage({ text: await fn() }) } catch (e) { setMessage({ text: e instanceof Error ? e.message : t`Something went wrong`, error: true }) } finally { setBusy('') }
  }
  const importDeck = (f: File) => run(IMPORTING, async () => {
    const { notes, media, missingMedia } = await api.importDeck(f, (done, total) => setBusy(t`Importing file ${done} of ${total}…`))
    if (Object.keys(media).length) vault.addFiles(Object.values(media))
    const paths = new Set([...vault.notes.keys()].map(p => p.toLowerCase()))
    const plan = planImport(notes, { questions: questionsOf(vault, settings!), textOf: p => vault.notes.get(p)?.text }, p => paths.has(p.toLowerCase()), settings!, media)
    for (const n of plan.changes) vault.update(n.path, () => n.text)
    for (const n of plan.files) {
      vault.create(n.path)
      vault.update(n.path, () => n.text)
    }
    return [
      plan.files.length ? t`Imported ${cardsText(plan.cards)} into ${notesText(plan.files.length)} in the folder Flashcards.` : !plan.updated && t`There was nothing new to import.`,
      plan.updated && t`Changed in Anki and updated here: ${cardsText(plan.updated)}.`,
      plan.both && t`Changed in Anki, but also here or in a way that does not fit, so they stay as they are: ${cardsText(plan.both)}.`,
      plan.known && t`Already there: ${cardsText(plan.known)}.`,
      plan.skipped && t`Left out, because they could not be converted: ${notesText(plan.skipped)}.`,
      missingMedia && t`Images or audio files that could not be stored: ${missingMedia}. Their names are kept in the text.`,
    ].filter(Boolean).join(' ')
  })
  /** Returns what is wrong, or nothing. */
  const importTable = (rows: string[][], o: TableOptions): string | null => {
    const { notes, incomplete } = tableNotes(rows, o)
    const paths = new Set([...vault.notes.keys()].map(p => p.toLowerCase()))
    const plan = planImport(notes, { questions: questionsOf(vault, settings), textOf: p => vault.notes.get(p)?.text }, p => paths.has(p.toLowerCase()), settings)
    if (!plan.files.length && !plan.known) return t`No row has a question and an answer. Check the columns.`
    for (const n of plan.files) vault.create(n.path, n.text)
    setMessage({ text: [
      plan.files.length ? t`Imported ${cardsText(plan.cards)} into ${notesText(plan.files.length)} in the folder Flashcards.` : t`There was nothing new to import.`,
      plan.known && t`Already there: ${cardsText(plan.known)}.`,
      incomplete + plan.skipped > 0 && t`Rows left out, because the question or the answer is missing or cannot be converted: ${incomplete + plan.skipped}.`,
    ].filter(Boolean).join(' ') })
    return null
  }
  const exportDeck = () => run(EXPORTING, async () => {
    const { blob, name } = await api.exportDeck(exportNotes(questions, settings!, (t, source) => vault.findFile(t, source)))
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
    return t`Exported ${cardsText(root.total)}.`
  })
  const imports = [{ name: t`Import Anki deck`, run: () => file.current!.click() }, { name: t`Import a table…`, run: () => setTable('import') }]
  const exports = [{ name: t`Export all to Anki`, run: () => void exportDeck() }, { name: t`Export as a table…`, run: () => setTable('export') }]
  const canReview = !problem && root.due + root.fresh > 0

  return (
    <div className="cards">
      <div className="decks">
        {problem && <p className="error" role="alert">{problem}</p>}
        {root.total ? (
          <>
            <div className="deck-head">
              <p><strong>{root.due}</strong> {t`due,`} <strong>{root.fresh}</strong> {t`new`}</p>
              <button className="primary" disabled={!canReview} onClick={() => { location.hash = '#review/' }}>{t`Review all`}</button>
              <button disabled={!!problem} onClick={() => { location.hash = '#exam' }}>{examOpen(dbName) ? t`Continue exam` : t`Exam`}</button>
              {canSpeak() && <button className="with-icon" aria-label={t`Listen`} onClick={() => { location.hash = '#listen' }}><Headphones /><span className="desktop-only">{t`Listen`}</span></button>}
            </div>
            <table>
              <thead><tr><th>{t`Deck`}</th><th>{t`Due`}</th><th>{t`New`}</th><th>{t`Total`}</th></tr></thead>
              <tbody>{root.children.map(d => <Row key={d.path} deck={d} depth={0} locked={!!problem} toggled={toggled} onToggle={toggle} onShare={setSharing} />)}</tbody>
            </table>
            {sharing && <ShareDeck vault={vault} questions={questions} settings={settings} deck={sharing.path} name={sharing.name} onClose={() => setSharing(null)} />}
          </>
        ) : (
          <div>
            <p>{t`No flashcards yet. Tag a note with`} <code>{settings.flashcardTags[0]}</code> {t`and write cards like this:`}</p>
            <pre>{t`Question`}{settings.singleLineCardSeparator}{t`Answer`}{'\n\n'}{t`Word`}{settings.singleLineReversedCardSeparator}{t`Translation, asked both ways`}</pre>
          </div>
        )}
        {message && <p role="status" className={message.error ? 'error' : 'import-result'}>{message.text}</p>}
        <div className="deck-actions">
          <input ref={file} type="file" accept=".apkg" hidden aria-label={t`Anki deck`}
            onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importDeck(f) }} />
          {/* Someone without cards most likely wants to bring some. */}
          {busy || root.total ? <button disabled={!!busy} aria-haspopup="menu" onClick={e => setMenu(menuAt(e, t`Import and export`, [...(problem ? [] : imports), ...exports]))}>{busy || t`Import and export…`}</button>
            : imports.map(i => <button key={i.name} disabled={!!problem} onClick={i.run}>{i.name}</button>)}
        </div>
        {menu && <ContextMenu menu={menu} onClose={() => setMenu(null)} />}
        {table === 'import' && <ImportTable onImport={importTable} onClose={() => setTable(null)} />}
        {table === 'export' && <ExportTable root={root} questions={questions} onDone={(n, skipped) => setMessage({ text: [t`Exported ${cardsText(n)}.`, skipped > 0 && t`Left out, because a side has only a picture: ${cardsText(skipped)}.`].filter(Boolean).join(' ') })} onClose={() => setTable(null)} />}
        {!problem && <UntaggedCards vault={vault} settings={settings} dbName={dbName} onOpen={onOpen} />}
        {!problem && <OutdatedCards list={outdated} onOpen={onOpen} />}
        {!problem && <WeakTopics questions={questions} settings={settings} dbName={dbName} />}
        {(difficult.length > 0 || improved) && !problem && (
          <section className="difficult" aria-label={t`Difficult cards`}>
            <h2>{t`Difficult cards`} <span className="muted">{difficult.length}</span></h2>
            <p className="muted">{t`You often answered these with Again or Hard. Simpler wording, or two cards instead of one, usually helps.`}</p>
            {improved && <p className="improved" role="status">{improved.text} {improved.undo && <button onClick={improved.undo}>{t`Undo`}</button>}</p>}
            <CardList items={difficult.slice(0, 8)} onOpen={onOpen} extra={i => <>
              <button className="icon" aria-label={t`Improve with AI: ${cardLine(i.q.cards[i.index]!)}`} title={t`Improve with AI`} onClick={() => setImproving(i)}><Sparkles /></button>
              <button className="icon" aria-label={t`Pause: ${cardLine(i.q.cards[i.index]!)}`} title={t`Pause this card`} onClick={() => pauseCard(vault, i, true, settings)}><Pause /></button>
            </>} />
            {difficult.length > 0 && <div className="deck-actions"><button onClick={() => { setExam(dbName, { items: difficult.slice(0, 50), at: 0, wrong: [] }); location.hash = '#exam' }}>{difficult.length > 50 ? t`Practice the hardest 50` : t`Practice them`}</button></div>}
          </section>
        )}
        {!problem && <PausedCards vault={vault} questions={questions} settings={settings} onOpen={onOpen} />}
        {improving && <ImproveCard vault={vault} item={improving} settings={settings} onClose={() => setImproving(null)} onAiSettings={onAiSettings} onDone={(n, before, after) => {
          const { path } = improving.q
          setImproved({
            text: n === 1 ? t`The card was replaced by a clearer one.` : t`The card was replaced by ${n} new ones.`,
            undo: () => { const same = vault.notes.get(path)?.text === after; if (same) vault.update(path, () => before); setImproved({ text: same ? t`The old card is back.` : t`The note was changed since then, so this cannot be undone here.` }) },
          })
        }} />}
        {root.total > 0 && !problem && <Statistics questions={questions} counts={counts} today={day} />}
      </div>
    </div>
  )
}

function Row({ deck, depth, locked, toggled, onToggle, onShare }: { onShare: (deck: Deck) => void; deck: Deck; depth: number; locked: boolean; toggled: Set<string>; onToggle: (path: string) => void }) {
  const ready = !locked && deck.due + deck.fresh > 0
  // At first only the top level is open. It is often just the tag, with all decks below it.
  const open = (depth === 0) !== toggled.has(deck.path)
  return (
    <>
      <tr>
        <td style={{ paddingLeft: depth * 18 }}>
          <div className="deck-name">
            {deck.children.length > 0
              ? <button className="icon" aria-label={t`Subdecks of “${deck.name}”`} aria-expanded={open} onClick={() => onToggle(deck.path)}><ChevronRight /></button>
              : <span className="no-subdecks" />}
            <button disabled={!ready} onClick={() => { location.hash = '#review/' + encodeURIComponent(deck.path) }}>{deck.name}</button>
            {!alone && <button className="icon share" aria-label={t`Share the deck “${deck.name}”`} title={t`Share by link`} onClick={() => onShare(deck)}><Share2 /></button>}
          </div>
        </td>
        <td className={deck.due ? 'due' : 'muted'}>{deck.due}</td>
        <td className={deck.fresh ? '' : 'muted'}>{deck.fresh}</td>
        <td className="muted">{deck.total}</td>
      </tr>
      {open && deck.children.map(d => <Row key={d.path} deck={d} depth={depth + 1} locked={locked} toggled={toggled} onToggle={onToggle} onShare={onShare} />)}
    </>
  )
}
