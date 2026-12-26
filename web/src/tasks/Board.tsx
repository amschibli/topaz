import { t } from '../i18n.ts'
import { Ellipsis } from 'lucide-react'
import { useMemo, useState, type DragEvent } from 'react'
import { render } from '../cards/markdown.ts'
import { Html } from '../Html.tsx'
import type { Vault } from '../vault.ts'
import { addCard, changeCard, moveCard, readBoard, removeCard, type Card, type CardRef } from './board.ts'

export function Board({ vault, path, onEdit }: { vault: Vault; path: string; onEdit: (change: (text: string) => string) => void }) {
  const text = vault.notes.get(path)?.text ?? ''
  const lanes = useMemo(() => readBoard(text), [text])
  const [error, setError] = useState('')
  const [dragged, setDragged] = useState<CardRef | null>(null)
  const [over, setOver] = useState<{ lane: number; index: number } | null>(null)
  const [adding, setAdding] = useState<number | null>(null)
  const [editing, setEditing] = useState('')

  const run = (change: (text: string) => string) => {
    setError('')
    try { const next = change(vault.notes.get(path)!.text); onEdit(() => next) } catch (e) { setError(e instanceof Error ? e.message : t`Something went wrong`) }
  }
  const links = {
    note: (t: string) => { const p = vault.links.resolve(t, path); return p && '#/' + p.split('/').map(encodeURIComponent).join('/') },
    file: (t: string) => { const p = vault.findFile(t, path); return p && vault.fileUrl(p) },
  }
  const place = (e: DragEvent, lane: number, index: number) => {
    if (!dragged) return
    e.preventDefault()
    e.stopPropagation()
    const box = e.currentTarget.getBoundingClientRect()
    setOver({ lane, index: e.currentTarget.classList.contains('board-card') && e.clientY > box.top + box.height / 2 ? index + 1 : index })
  }
  const drop = (e: DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (dragged && over) run(t => moveCard(t, dragged, over.lane, over.index))
    setDragged(null)
    setOver(null)
  }

  if (!lanes.length) return <div className="board"><p className="muted">{t`This board has no lists yet. Switch to the text and add one with “## Name”.`}</p></div>
  return (
    <div className="board" onDragEnd={() => { setDragged(null); setOver(null) }}>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="lanes">
        {lanes.map((lane, l) => (
          <section key={l} aria-label={lane.title} onDragOver={e => place(e, l, lane.cards.length)} onDrop={drop}>
            <h2>{lane.title} <span className="muted">{lane.cards.length}</span></h2>
            <ul>
              {lane.cards.map((card, i) => {
                const ref = { lane: l, index: i, text: card.text }
                const key = `${l}/${i}/${card.text}`
                const here = over?.lane === l && over.index
                return (
                  <li key={key} className={`board-card ${here === i ? 'before' : ''} ${here === i + 1 && i === lane.cards.length - 1 ? 'after' : ''} ${card.done ? 'done' : ''}`}
                    draggable={editing !== key} onDragOver={e => place(e, l, i)} onDrop={drop}
                    onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', card.text); setDragged(ref) }}>
                    {editing === key
                      ? <CardForm label={t`Text of the card`} value={card.text} submit={t`Save`} onCancel={() => setEditing('')} onSave={v => { setEditing(''); run(t => changeCard(t, ref, v)) }} />
                      : <CardView card={card} html={render(card.text, links)} lanes={lanes.map(x => x.title)} lane={l} index={i} last={i === lane.cards.length - 1}
                          onEdit={() => setEditing(key)} onMove={(to, index) => run(t => moveCard(t, ref, to, index))} onRemove={() => run(t => removeCard(t, ref))} />}
                  </li>
                )
              })}
            </ul>
            {adding === l
              ? <CardForm label={t`New card in ${lane.title}`} value="" submit={t`Add`} onCancel={() => setAdding(null)} onSave={v => { setAdding(null); run(t => addCard(t, l, v)) }} />
              : <button className="add" onClick={() => setAdding(l)}>{t`Add card`}</button>}
          </section>
        ))}
      </div>
    </div>
  )
}

function CardView(p: {
  card: Card; html: string; lanes: string[]; lane: number; index: number; last: boolean
  onEdit: () => void; onMove: (lane: number, index: number) => void; onRemove: () => void
}) {
  return (
    <>
      <Html className="md" html={p.html} />
      <details className="menu" onClick={e => { if ((e.target as HTMLElement).closest('.menu-items')) e.currentTarget.open = false }}
        onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false }}>
        <summary aria-label={t`Card menu`}><Ellipsis /></summary>
        <div className="menu-items">
          <button onClick={p.onEdit}>{t`Edit`}</button>
          {p.lanes.map((name, i) => i !== p.lane && <button key={i} onClick={() => p.onMove(i, Infinity)}>{t`Move to ${name}`}</button>)}
          {p.index > 0 && <button onClick={() => p.onMove(p.lane, p.index - 1)}>{t`Move up`}</button>}
          {!p.last && <button onClick={() => p.onMove(p.lane, p.index + 2)}>{t`Move down`}</button>}
          <button onClick={() => { if (confirm(t`Delete this card?`)) p.onRemove() }}>{t`Delete`}</button>
        </div>
      </details>
    </>
  )
}

function CardForm({ label, value, submit, onSave, onCancel }: { label: string; value: string; submit: string; onSave: (v: string) => void; onCancel: () => void }) {
  const [text, setText] = useState(value)
  return (
    <form className="card-form" onSubmit={e => { e.preventDefault(); if (text.trim()) onSave(text) }}>
      <textarea autoFocus rows={3} value={text} aria-label={label} onChange={e => setText(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Escape') onCancel()
          else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); if (text.trim()) onSave(text) }
        }} />
      <div className="actions"><button type="button" onClick={onCancel}>{t`Cancel`}</button><button className="primary" disabled={!text.trim()}>{submit}</button></div>
    </form>
  )
}
