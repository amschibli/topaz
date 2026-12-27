import { useEffect, useMemo, useRef, useState } from 'react'
import { cardsText, t } from '../i18n.ts'
import type { Deck } from './deck.ts'
import { inDeck } from './deck.ts'
import type { Question } from './parse.ts'
import { findColumns, findSeparator, looksLikeHtml, MAX_TABLE, readTable, separatorName, SEPARATORS, tableText, writeTable, type Columns, type Separator, type TableOptions } from './table.ts'

const SHOWN = 5

/** Cards from card2brain, Quizlet, Excel and others: a file, or text that was copied there. */
export function ImportTable({ onImport, onClose }: { onImport: (rows: string[][], o: TableOptions) => string | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const [deck, setDeck] = useState('')
  const [error, setError] = useState('')
  // What was found in the text counts until the user chooses something else.
  const [separator, setSeparator] = useState<Separator | null>(null)
  const [columns, setColumns] = useState<Partial<Columns>>({})
  const [html, setHtml] = useState<boolean | null>(null)
  const [both, setBoth] = useState(false)
  useEffect(() => { ref.current!.showModal() }, [])

  const used = useMemo(() => separator ?? findSeparator(text), [separator, text])
  const rows = useMemo(() => readTable(text, used), [text, used])
  const c = { ...findColumns(rows), ...columns }
  const width = Math.max(2, ...rows.slice(0, 1000).map(r => r.length))
  const formatted = useMemo(() => looksLikeHtml(rows), [rows])
  const body = c.titles ? rows.slice(1) : rows
  const take = (s: string) => { setText(s); setSeparator(null); setColumns({}); setHtml(null); setError('') }
  const change = (o: Partial<Columns>) => { setColumns({ ...columns, ...o }); setError('') }

  async function open(f: File) {
    if (f.size > MAX_TABLE) return setError(t`This file is too large for a table with flashcards.`)
    const data = new Uint8Array(await f.arrayBuffer())
    // Excel's own files and Anki's are ZIP files.
    if (data[0] === 0x50 && data[1] === 0x4b) return setError(t`This is not a text table. In Excel, choose “Save as” and the format “CSV UTF-8”.`)
    take(tableText(data))
    setDeck(d => d || f.name.replace(/\.[^.]*$/, '').replace(/[_:]+/g, ' ').trim())
  }
  const column = (key: 'question' | 'answer', label: string) => (
    <label>{label}
      <select value={c[key]} onChange={e => change({ [key]: Number(e.target.value) })}>
        {Array.from({ length: width }, (_, i) => <option key={i} value={i}>{(c.titles && rows[0]?.[i]) || t`Column ${i + 1}`}</option>)}
      </select>
    </label>
  )
  return (
    <dialog ref={ref} className="wide table-import" onClose={onClose}>
      <form onSubmit={e => {
        e.preventDefault()
        const wrong = c.question === c.answer ? t`Question and answer need different columns.` : onImport(rows, { ...c, deck: deck.trim() || t`Imported cards`, both, html: html ?? formatted })
        if (wrong) setError(wrong); else onClose()
      }}>
        <h2>{t`Import a table`}</h2>
        <p className="muted">{t`For cards from card2brain, Quizlet, Excel and others. Choose a CSV file that you exported there, or paste the cards: one per line, with question and answer.`}</p>
        <div className="setting-actions">
          <input ref={file} type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" hidden aria-label={t`Table with flashcards`}
            onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void open(f).catch(() => setError(t`This file cannot be read.`)) }} />
          <button type="button" onClick={() => file.current!.click()}>{t`Choose a file…`}</button>
        </div>
        <textarea rows={5} value={text.length > 100_000 ? text.slice(0, 100_000) : text} readOnly={text.length > 100_000} spellCheck={false} aria-label={t`Cards as text`} placeholder={`${t`Question`};${t`Answer`}`} onChange={e => take(e.target.value)} />
        {rows.length > 0 && (
          <>
            <div className="table-options">
              <label>{t`Name of the deck`}<input value={deck} maxLength={120} placeholder={t`Imported cards`} onChange={e => setDeck(e.target.value)} /></label>
              <label>{t`Separated by`}
                <select value={used} onChange={e => { setSeparator(e.target.value as Separator); setColumns({}); setError('') }}>{SEPARATORS.map(s => <option key={s} value={s}>{separatorName(s)}</option>)}</select>
              </label>
              {column('question', t`Question`)}
              {column('answer', t`Answer`)}
            </div>
            <label className="check"><input type="checkbox" checked={c.titles} onChange={e => change({ question: c.question, answer: c.answer, titles: e.target.checked })} />{t`The first row only names the columns`}</label>
            <label className="check"><input type="checkbox" checked={both} onChange={e => setBoth(e.target.checked)} />{t`Ask in both directions, as for vocabulary`}</label>
            {formatted && <label className="check"><input type="checkbox" checked={html ?? true} onChange={e => setHtml(e.target.checked)} />{t`Take over the formatting instead of showing it as code`}</label>}
            <div className="table-preview">
              <table>
                <thead><tr><th>{t`Question`}</th><th>{t`Answer`}</th></tr></thead>
                <tbody>{body.slice(0, SHOWN).map((r, i) => <tr key={i}><td>{r[c.question]}</td><td>{r[c.answer]}</td></tr>)}</tbody>
              </table>
            </div>
            {body.length > SHOWN && <p className="muted">{t`The first ${SHOWN} of ${body.length} rows`}</p>}
          </>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" onClick={onClose}>{t`Cancel`}</button>
          <button className="primary" disabled={!body.length}>{t`Import`}</button>
        </div>
      </form>
    </dialog>
  )
}

const flat = (d: Deck, depth = 0): { deck: Deck; depth: number }[] => d.children.flatMap(x => [{ deck: x, depth }, ...flat(x, depth + 1)])

export function ExportTable({ root, questions, onDone, onClose }: { root: Deck; questions: Question[]; onDone: (cards: number, skipped: number) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [deck, setDeck] = useState('')
  const [separator, setSeparator] = useState<',' | ';' | '\t'>(',')
  useEffect(() => { ref.current!.showModal() }, [])
  const table = useMemo(() => writeTable(questions.filter(q => inDeck(q, deck)), separator), [questions, deck, separator])
  function save() {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([table.text], { type: 'text/csv;charset=utf-8' }))
    a.download = `${(deck.split('/').at(-1) || t`Flashcards`).replace(/[\\/:*?"<>|]+/g, '-')}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
    onDone(table.cards, table.skipped)
    onClose()
  }
  return (
    <dialog ref={ref} className="table-import" onClose={onClose}>
      <form onSubmit={e => { e.preventDefault(); save() }}>
        <h2>{t`Export as a table`}</h2>
        <p className="muted">{t`A CSV file with question and answer, for card2brain, Quizlet, Excel and others. Due dates and pictures do not go along.`}</p>
        <div className="table-options">
          <label>{t`Deck`}
            <select value={deck} onChange={e => setDeck(e.target.value)}>
              <option value="">{t`All decks`}</option>
              {flat(root).map(({ deck: d, depth }) => <option key={d.path} value={d.path}>{'\u00A0\u00A0'.repeat(depth) + d.name}</option>)}
            </select>
          </label>
          <label>{t`Separated by`}
            <select value={separator} onChange={e => setSeparator(e.target.value as ',' | ';' | '\t')}>{([',', ';', '\t'] as const).map(s => <option key={s} value={s}>{separatorName(s)}</option>)}</select>
          </label>
        </div>
        <p className="muted">{t`If Excel shows everything in one column, choose the semicolon.`}</p>
        <div className="actions">
          <button type="button" onClick={onClose}>{t`Cancel`}</button>
          <button className="primary" disabled={!table.cards}>{t`Export ${cardsText(table.cards)}`}</button>
        </div>
      </form>
    </dialog>
  )
}
