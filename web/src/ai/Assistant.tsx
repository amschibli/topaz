import { notesText, t } from '../i18n.ts'
import { X } from 'lucide-react'
import { Fragment, useEffect, useRef, useState } from 'react'
import { api, type ToolCall, type Turn } from '../api.ts'
import { dollarMath, render } from '../cards/markdown.ts'
import { today } from '../cards/schedule.ts'
import { Html } from '../Html.tsx'
import { nameOf } from '../links.ts'
import type { Vault } from '../vault.ts'
import { settings } from '../settings/store.ts'
import { when } from '../when.ts'
import { allChats, forgetChat, forgetChats, keepChat, openChat, setOpenChat, settled, titleOf, type Chat, type Item, type Status } from './chats.ts'
import { diffLines } from './diff.ts'
import { explainMyself, testMe, type Ask } from '../learn/prompts.ts'
import type { FileTexts } from '../fileTexts.ts'
import { applyEdits, lostSchedules, readNote, readProposal, notesFor, searchNotes, ToolError } from './tools.ts'
import type { Meaning } from '../meaning.ts'
import { AiChoice } from './AiChoice.tsx'
import { aiStyle, useAiReady } from './useAi.ts'

interface Props {
  vault: Vault
  /** The search by meaning, if it is on. */
  meaning: Meaning | null
  dbName: string
  texts: FileTexts
  /** The open note and the text selected in it. */
  context: () => { open?: string; selection?: string }
  openName: string | null
  openPath: string | null
  /** Sent at once, when the user chose it elsewhere. */
  start: Ask | null
  onStarted: () => void
  /** Changes a note. If it is open, that goes through the editor. */
  onChange: (path: string, change: (text: string) => string) => void
  onOpen: (path: string) => void
  /** Lets the user choose a note for an answer, and tells which one it was. */
  onSave: (question: string, answer: string, saved: (path: string) => void) => void
  onClose: () => void
  onAiSettings: () => void
}
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8)

const MAX_STEPS = 30
const errorText = (e: unknown) => (e instanceof Error ? e.message : t`Something went wrong`)

/** Chat with an AI that can search and read the notes, and propose changes to them. */
export function Assistant({ vault, meaning, texts, dbName, context, openName, openPath, start, onStarted, onChange, onOpen, onSave, onClose, onAiSettings }: Props) {
  const { ready, problem, status, use } = useAiReady()
  const [items, showItems] = useState<Item[]>([])
  // Also here, because an answer still arrives after this was drawn.
  const all = useRef<Item[]>([])
  const setItems = (change: (list: Item[]) => Item[]) => { all.current = change(all.current); showItems(all.current) }
  const [earlier, setEarlier] = useState<Chat[]>([])
  const [allEarlier, setAllEarlier] = useState(false)
  const id = useRef(newId())
  const [partial, setPartial] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  // What the AI service gets. It only ever grows, because earlier answers must be sent back unchanged.
  const turns = useRef<Turn[]>([])
  const style = useRef(aiStyle())
  const running = useRef<AbortController | null>(null)
  const decide = useRef<((approved: boolean) => void) | null>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const show = (item: Item) => setItems(list => [...list, item])

  useEffect(() => {
    if (matchMedia('(pointer: fine)').matches) input.current?.focus()
    return () => running.current?.abort()
  }, [])
  // ---- Earlier chats ----
  const look = async () => { const list = await allChats(dbName).catch(() => []); setEarlier(list); return list }
  const resume = (c: Chat) => {
    const { id: which, turns: said, style: how, items: seen } = settled(c)
    id.current = which
    turns.current = said
    style.current = how
    setItems(() => seen)
    setOpenChat(dbName, which)
    setError('')
  }
  const keep = () => {
    if (!settings.get().aiKeepChats || !turns.current.length) return
    setOpenChat(dbName, id.current)
    // Without space on the device, the chat still goes on.
    keepChat(dbName, settled({ id: id.current, at: Date.now(), items: all.current, turns: turns.current, style: style.current })).catch(() => {})
  }
  const chosen = useRef(start)
  useEffect(() => {
    void look().then(list => {
      const last = list.find(c => c.id === openChat(dbName))
      // A question from elsewhere has nothing to do with it.
      if (last && !chosen.current && !turns.current.length) resume(last)
    })
  }, [dbName])
  useEffect(() => {
    const el = log.current
    if (el) el.scrollTop = el.scrollHeight
  }, [items.length, busy])

  async function useTool(call: ToolCall, signal: AbortSignal): Promise<string> {
    if (call.name === 'search_notes') {
      // Only a help: without it, the words are still searched for.
      const near = await meaning?.near(String(call.input.query ?? ''), notesFor(vault, call.input), 5, signal).catch(() => [])
      const { text, found } = searchNotes(vault, call.input, near, texts.docs())
      const what = [call.input.query && `“${call.input.query}”`, call.input.tag && `#${String(call.input.tag).replace(/^#/, '')}`, call.input.folder && t`in ${String(call.input.folder)}`].filter(Boolean).join(' ')
      show({ kind: 'step', text: t`Searched ${what}: ${notesText(found)}` })
      return text
    }
    if (call.name === 'read_note') {
      const { path, text } = readNote(vault, call.input, texts.docs())
      show({ kind: 'step', text: t`Read`, path })
      return text
    }
    if (call.name !== 'propose_edit' && call.name !== 'propose_note') throw new ToolError('There is no such tool.')
    const proposal = readProposal(vault, call.name, call.input)
    const before = vault.notes.get(proposal.path)?.text ?? ''
    const after = proposal.kind === 'create' ? proposal.content : applyEdits(before, proposal.edits)
    const id = call.id
    const set = (change: { status: Status; before?: string; after?: string }) =>
      setItems(list => list.map(i => (i.kind === 'proposal' && i.id === id ? { ...i, ...change } : i)))
    show({ kind: 'proposal', id, proposal, before, after, status: 'open' })
    const approved = await new Promise<boolean>(resolve => {
      decide.current = resolve
      signal.addEventListener('abort', () => resolve(false), { once: true })
    })
    decide.current = null
    if (!approved) {
      set({ status: 'rejected' })
      return signal.aborted ? 'The user stopped before deciding. Nothing was changed.' : 'The user rejected this change. Nothing was changed.'
    }
    try {
      if (proposal.kind === 'create') vault.create(proposal.path, proposal.content)
      else {
        // The note may have changed while the user was thinking, so the edits are applied to what is there now.
        const now = vault.notes.get(proposal.path)?.text
        if (now === undefined) throw new ToolError('This note no longer exists.')
        const next = applyEdits(now, proposal.edits)
        onChange(proposal.path, () => next)
        set({ status: 'applied', before: now, after: next })
      }
    } catch (e) {
      set({ status: 'rejected' })
      setError(t`The change was not made: ${errorText(e)}`)
      throw new ToolError(`The user approved, but the change could not be made: ${errorText(e)}`)
    }
    if (proposal.kind === 'create') set({ status: 'applied' })
    return 'The user approved this change, and it was made.'
  }

  async function run() {
    const stop = new AbortController()
    running.current = stop
    setBusy(true)
    setError('')
    try {
      for (let step = 0; ; step++) {
        if (step === MAX_STEPS) throw new Error(t`The AI took too many steps without finishing. Ask again, or be more specific`)
        let got = ''
        setPartial('')
        const { answer, calls } = await api.assistant(turns.current, style.current, t => { got += t; setPartial(got) }, stop.signal).finally(() => {
          setPartial(null)
          if (got.trim()) show({ kind: 'answer', text: got })
        })
        turns.current = [...turns.current, answer]
        if (!calls.length) {
          if (!got.trim()) throw new Error(t`The AI gave no answer. Try again`)
          break
        }
        const results = []
        for (const call of calls) {
          try {
            results.push({ id: call.id, text: stop.signal.aborted ? 'The user stopped before this ran.' : await useTool(call, stop.signal) })
          } catch (e) { results.push({ id: call.id, text: errorText(e), failed: true }) }
        }
        // Every tool call needs its result, or the conversation could not go on after "Stop".
        turns.current = [...turns.current, { role: 'tools', results }]
        if (running.current === stop) keep()
        if (stop.signal.aborted) break
      }
    } catch (e) { if (!stop.signal.aborted) setError(errorText(e)) }
    // Another chat may have started in the meantime.
    if (running.current === stop) { running.current = null; setBusy(false); keep() }
  }
  function send(text: string, label?: string) {
    text = text.trim()
    if (!text || running.current) return
    if (!turns.current.length) style.current = aiStyle()
    turns.current = [...turns.current, { role: 'user', text, day: today(), ...context() }]
    show({ kind: 'mine', text: label ?? text })
    keep()
    setDraft('')
    void run()
  }
  function restart() {
    running.current?.abort()
    running.current = null
    turns.current = []
    id.current = newId()
    setOpenChat(dbName, null)
    setItems(() => [])
    void look()
    setPartial(null)
    setBusy(false)
    setError('')
    input.current?.focus()
  }
  useEffect(() => {
    if (!start || !ready) return
    // Another answer that is still coming would get mixed up with it.
    if (running.current) restart()
    send(start.text, start.label)
    onStarted()
  }, [start, ready])
  const undo = (item: Extract<Item, { kind: 'proposal' }>) => {
    const { path } = item.proposal
    if (vault.notes.get(path)?.text !== item.after) return setError(t`“${nameOf(path)}” was changed since then, so this cannot be undone here.`)
    onChange(path, () => item.before)
    setItems(list => list.map(i => (i === item ? { ...i, status: 'undone' } : i)))
    keep()
  }
  /** Only the last answer to a question is worth keeping. Those before it say what the AI looks for. */
  const isLast = (i: number) => { const next = items.slice(i + 1).find(x => x.kind === 'answer' || x.kind === 'mine'); return next ? next.kind === 'mine' : !busy }
  const save = (item: Extract<Item, { kind: 'answer' }>, i: number) => {
    const question = items.slice(0, i).findLast(x => x.kind === 'mine')?.text ?? ''
    onSave(question, dollarMath(item.text), path => { setItems(list => list.map(x => (x === item ? { ...x, saved: path } : x))); keep() })
  }

  const waiting = items.some(i => i.kind === 'proposal' && i.status === 'open')
  const retry = !busy && items.length > 0 && turns.current.at(-1)!.role !== 'assistant'
  const links = {
    note: (t: string) => { const path = vault.links.resolve(t, ''); return path && '#/' + path.split('/').map(encodeURIComponent).join('/') },
  }
  const ideas: (string | Ask)[] = openPath
    ? [testMe(openPath), explainMyself(openPath), t`Summarize this note`, t`What do my other notes say about this?`, t`Improve the structure of this note`]
    : [t`What have I written about lately?`, t`Which notes belong together but are not linked?`]
  return (
    <section className="ask-ai assistant" aria-label={t`AI chat`}>
      <header>
        <h2>{t`Ask your notes`}</h2>
        {/* A chat stays with the AI it began with. */}
        {!items.length && <AiChoice status={status} use={use} disabled={false} />}
        {items.length > 0 && <button onClick={restart}>{t`New chat`}</button>}
        <button className="icon" aria-label={t`Close chat`} onClick={onClose}><X /></button>
      </header>
      <div className="chat" ref={log} onClick={e => { if ((e.target as HTMLElement).closest('a[href^="#/"]') && matchMedia('(max-width: 720px)').matches) onClose() }}>
        {ready === false && <div className="ideas"><p>{t`No AI is set up yet.`}</p><button className="primary" onClick={onAiSettings}>{t`Set up AI`}</button></div>}
        {ready && !items.length && <div className="ideas">{ideas.map(i => (typeof i === 'string' ? { label: i, text: i } : i)).map(i => <button key={i.label} onClick={() => send(i.text, i.label)}>{i.label}</button>)}</div>}
        {ready !== null && !items.length && earlier.length > 0 && (
          <section className="earlier" aria-label={t`Earlier chats`}>
            <h3>{t`Earlier chats`}</h3>
            <ul>{earlier.slice(0, allEarlier ? undefined : 5).map(c => (
              <li key={c.id}>
                <button onClick={() => resume(c)}><span>{titleOf(c)}</span><small className="muted">{when(c.at)}</small></button>
                <button className="icon" aria-label={t`Delete the chat “${titleOf(c)}”`} title={t`Delete`} onClick={() => void forgetChat(dbName, c.id).then(look)}><X /></button>
              </li>
            ))}</ul>
            <div className="earlier-actions">
              {earlier.length > 5 && !allEarlier && <button onClick={() => setAllEarlier(true)}>{t`Show all ${earlier.length}`}</button>}
              {earlier.length > 1 && <button onClick={() => { if (confirm(t`Delete all ${earlier.length} chats on this device?`)) void forgetChats(dbName).then(look) }}>{t`Delete all`}</button>}
            </div>
          </section>
        )}
        {items.map((item, i) => {
          if (item.kind === 'mine') return <p key={i} className="mine">{item.text}</p>
          if (item.kind === 'answer') {
            return (
              <Fragment key={i}>
                <Html className="md" html={render(dollarMath(item.text), links)} />
                {item.saved ? <p className="step">{t`Saved in`} <button onClick={() => onOpen(item.saved!)}>{nameOf(item.saved)}</button></p>
                  : isLast(i) && <p className="step"><button onClick={() => save(item, i)}>{t`Save in a note`}</button></p>}
              </Fragment>
            )
          }
          if (item.kind === 'step') {
            return <p key={i} className="step">{item.text}{item.path && <> <button onClick={() => onOpen(item.path!)}>{nameOf(item.path)}</button></>}</p>
          }
          return <Change key={i} item={item} onDecide={ok => decide.current?.(ok)} onUndo={() => undo(item)} onOpen={onOpen} />
        })}
        {partial && <Html className="md" html={render(dollarMath(partial), links)} growing />}
        {busy && !partial && !waiting && <p className="muted" role="status">{t`Thinking…`}</p>}
        {(error || problem) && <p className="error" role="alert">{error || problem}</p>}
        {retry && <button onClick={() => void run()}>{t`Try again`}</button>}
      </div>
      <form onSubmit={e => { e.preventDefault(); send(draft) }}>
        <textarea ref={input} value={draft} rows={2} aria-label={t`Message to the AI`} placeholder={openName ? t`Ask about “${openName}” or all notes` : t`Ask about your notes`}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); send(draft) }
          }} />
        {busy ? <button type="button" onClick={() => running.current?.abort()}>{t`Stop`}</button>
          : <button className="primary" disabled={!draft.trim() || !ready}>{t`Ask`}</button>}
      </form>
      <small className="muted">{t`Sends your message, selected text, and what the AI looks up in your notes. AI can be wrong.`}</small>
    </section>
  )
}

function Change({ item, onDecide, onUndo, onOpen }: {
  item: Extract<Item, { kind: 'proposal' }>; onDecide: (approved: boolean) => void; onUndo: () => void; onOpen: (path: string) => void
}) {
  const { proposal, before, after, status } = item
  const create = proposal.kind === 'create'
  const lost = lostSchedules(before, after)
  const plain = (s: string) => s.replaceAll('\r\n', '\n')
  return (
    <section className={`change ${status}`} aria-label={t`Change to ${proposal.path}`}>
      <p>
        <strong>{create ? t`New note` : t`Change`}: </strong>
        {create && status !== 'applied' ? proposal.path : <button onClick={() => onOpen(proposal.path)}>{nameOf(proposal.path)}</button>}
        {!create && proposal.summary && <span className="muted"> {proposal.summary}</span>}
      </p>
      <pre tabIndex={0} aria-label={t`What changes`}>
        {(create ? plain(after).split('\n').map(text => ({ kind: 'new' as const, text })) : diffLines(plain(before), plain(after))).map((l, i) => (
          <span key={i} className={l.kind}>{l.kind === 'gap' ? '⋯' : `${l.kind === 'old' ? '−' : l.kind === 'new' ? '+' : ' '} ${l.text}`}{'\n'}</span>
        ))}
      </pre>
      {lost > 0 && <p className="error">{lost === 1 ? t`This removes or changes the review schedule of 1 flashcard.` : t`This removes or changes the review schedule of ${lost} flashcards.`}</p>}
      <div className="actions">
        {status === 'open' ? (
          <>
            <button onClick={() => onDecide(false)}>{t`Reject`}</button>
            <button className="primary" onClick={() => onDecide(true)}>{create ? t`Create note` : t`Apply change`}</button>
          </>
        ) : (
          <>
            <span className="muted">{{ applied: create ? t`Created` : t`Applied`, rejected: t`Not applied`, undone: t`Undone` }[status]}</span>
            {status === 'applied' && !create && <button onClick={onUndo}>{t`Undo`}</button>}
          </>
        )}
      </div>
    </section>
  )
}
