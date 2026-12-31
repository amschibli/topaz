import { notesText, t } from '../i18n.ts'
import { X } from 'lucide-react'
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { api, type AiTool, type FullStep, type ToolCall, type Turn } from '../api.ts'
import { toClipboard } from '../clipboard.ts'
import { dollarMath, render } from '../cards/markdown.ts'
import { today } from '../cards/schedule.ts'
import { Html } from '../Html.tsx'
import { nameOf } from '../links.ts'
import type { Vault } from '../vault.ts'
import { settings } from '../settings/store.ts'
import { when } from '../when.ts'
import { allChats, drafts, forgetChat, keepChat, newId, settled, titleOf, type Chat, type Item, type Status } from './chats.ts'
import { diffLines } from './diff.ts'
import { readPaper } from './document.ts'
import { PaperCard } from './PaperCard.tsx'
import { explainMyself, testMe, type Ask } from '../learn/prompts.ts'
import type { FileTexts } from '../fileTexts.ts'
import type { CardConfig } from '../cards/useCardSettings.ts'
import { aboutCards, addCards, cardsTogether, lostCards, newCards, readCards } from './cards.ts'
import { applyEdits, listPlaces, lostSchedules, readNote, readProposal, notesFor, searchNotes, ToolError, type Proposal } from './tools.ts'
import { useProgramAsks } from './programAsks.ts'
import { desktop } from '../desktop.ts'
import type { Meaning } from '../meaning.ts'
import { hostOf, inputText, MCP_CHANGED, reason, toolNamed, toolsFor, type McpServer } from '../own/mcp.ts'
import { AiChoice } from './AiChoice.tsx'
import { forAi } from './hide.ts'
import { ToolUse, type Allowed } from './ToolUse.tsx'
import { aiStyle, useAiReady } from './useAi.ts'
import { problemOf } from '../problem.ts'
import { PanelResizer } from '../PanelResizer.tsx'

interface Props {
  vault: Vault
  /** The search by meaning, if it is on. */
  meaning: Meaning | null
  dbName: string
  /** The key of its tab, and the kept chat it goes on with. */
  tab: string
  chat: string | null
  /** Chats that are open in other tabs. */
  taken: string[]
  /** Leads to the other tabs. */
  tabs: ReactNode
  /** Which kept chat this is now. */
  onChat: (id: string | null) => void
  onState: (state: ChatState, title: string) => void
  texts: FileTexts
  /** How flashcards are written in this vault. */
  cards: CardConfig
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
  /** Closed or behind another tab. The AI may still work. */
  hidden: boolean
  onGoesOn: (on: boolean) => void
  /** Something happened while it was closed. */
  onNews: (text: string, brief: boolean) => void
  onAiSettings: () => void
}
/** "asks" waits for the user. */
export type ChatState = 'asks' | 'works' | 'done'

/** Earlier chats that a new one shows at first. */
const SHOWN = 3
/** So many steps without a new flashcard. A whole folder takes more, but not without end. */
const MAX_STEPS = 30
const MAX_ALL = 400
const errorText = (e: unknown) => problemOf(e)

function CopyAnswer({ text }: { text: string }) {
  const [said, setSaid] = useState('')
  useEffect(() => { const timer = said && setTimeout(() => setSaid(''), 1500); return () => clearTimeout(timer || undefined) }, [said])
  return <button aria-label={said || t`Copy answer`} onClick={() => void toClipboard(text).then(() => setSaid(t`Copied`), () => setSaid(t`Not copied`))}>{said || t`Copy`}</button>
}

/** Chat with an AI that can search and read the notes, and propose changes to them. */
export function Assistant({ vault, meaning, texts, cards, dbName, tab, chat, taken, tabs, onChat, onState, context, openName, openPath, start, onStarted, onChange, onOpen, onSave, onClose, hidden, onGoesOn, onNews, onAiSettings }: Props) {
  const { ready, problem, status, use } = useAiReady()
  const [items, showItems] = useState<Item[]>([])
  // Also here, because an answer still arrives after this was drawn.
  const all = useRef<Item[]>([])
  const setItems = (change: (list: Item[]) => Item[]) => { all.current = change(all.current); showItems(all.current) }
  const [kept, setEarlier] = useState<Chat[]>([])
  const earlier = kept.filter(c => !taken.includes(c.id))
  const [allEarlier, setAllEarlier] = useState(false)
  const id = useRef(newId())
  const [partial, setPartial] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [draft, showDraft] = useState(() => drafts.get(tab) ?? '')
  const setDraft = (text: string) => { drafts.set(tab, text); showDraft(text) }
  const [error, setError] = useState('')
  // What the AI service gets. It only ever grows, because earlier answers must be sent back unchanged.
  const turns = useRef<Turn[]>([])
  const style = useRef(aiStyle())
  const running = useRef<AbortController | null>(null)
  /** Notes for which the AI was told that cards would not show up. The second time it means it so. */
  const warned = useRef(new Set<string>())
  const decide = useRef<((approved: boolean | 'all') => void) | null>(null)
  /** The user approved the flashcards for all notes of this question. */
  const allCards = useRef(false)
  // ---- Tools of the user's servers ----
  const allow = useRef<((a: Allowed) => void) | null>(null)
  const [servers, setServers] = useState<McpServer[]>([])
  const known = useRef<McpServer[]>([])
  /** Those that the next new chat goes without. */
  const [without, setWithout] = useState<ReadonlySet<number>>(new Set())
  /** What this chat began with. It stays so, because Claude ties its thoughts to the exact list. */
  const own = useRef<AiTool[]>([])
  /** The full mode of Claude Code: chosen for the next new chat, and whether this one has it. */
  const [wantsFull, setWantsFull] = useState<'' | 'ask' | 'auto'>('')
  const full = useRef<'' | 'ask' | 'auto'>('')
  const looked = useRef<Promise<void> | null>(null)
  const lookAtTools = () => (looked.current = api.mcpServers().then(list => { known.current = list; setServers(list) }, () => { /* offline: there is no AI either */ }))
  useEffect(() => {
    void lookAtTools()
    const again = () => void lookAtTools()
    window.addEventListener(MCP_CHANGED, again)
    return () => window.removeEventListener(MCP_CHANGED, again)
  }, [])
  const input = useRef<HTMLTextAreaElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const show = (item: Item) => setItems(list => [...list, item])

  useEffect(() => {
    return () => running.current?.abort()
  }, [])
  // ---- Earlier chats ----
  const look = async () => { const list = await allChats(dbName).catch(() => []); setEarlier(list); return list }
  const resume = (c: Chat) => {
    const { id: which, turns: said, style: how, items: seen, own: tools, full: whole, auto } = settled(c)
    full.current = whole ? auto ? 'auto' : 'ask' : ''
    own.current = tools ?? []
    id.current = which
    turns.current = said
    style.current = how
    allCards.current = false
    setItems(() => seen)
    onChat(which)
    setError('')
  }
  const keep = () => {
    if (!settings.get().aiKeepChats || !turns.current.length) return
    onChat(id.current)
    // Without space on the device, the chat still goes on.
    keepChat(dbName, settled({ id: id.current, at: Date.now(), items: all.current, turns: turns.current, style: style.current, own: own.current, ...(full.current && { full: true, auto: full.current === 'auto' }) })).catch(() => {})
  }
  const chosen = useRef(start)
  useEffect(() => {
    void look().then(list => {
      const last = list.find(c => c.id === chat)
      // A question from elsewhere has nothing to do with it.
      if (last && !chosen.current && !turns.current.length) resume(last)
    })
  }, [dbName])
  useEffect(() => {
    const el = log.current
    if (el) el.scrollTop = el.scrollHeight
  }, [items.length, busy, hidden])
  useEffect(() => { if (busy) onGoesOn(true); else if (!hidden) onGoesOn(false) }, [busy, hidden])
  useEffect(() => { if (!hidden && matchMedia('(pointer: fine)').matches) input.current?.focus() }, [hidden])
  // Other tabs may have added some.
  useEffect(() => { if (!hidden && !items.length) void look() }, [hidden])

  async function useOwn(call: ToolCall, signal: AbortSignal): Promise<string> {
    const found = own.current.some(x => x.name === call.name) ? toolNamed(known.current, call.name) : null
    if (!found) throw new ToolError('There is no such tool.')
    const { server, tool } = found
    if (tool.mode === 'off') throw new ToolError('The user has turned this tool off.')
    type Use = Extract<Item, { kind: 'tool' }>
    const set = (change: Partial<Use>) => setItems(list => list.map(i => (i.kind === 'tool' && i.id === call.id ? { ...i, ...change } : i)))
    show({ kind: 'tool', id: call.id, title: tool.title, server: server.name, host: hostOf(server.url), input: inputText(call.input), status: tool.mode === 'always' ? 'running' : 'open' })
    if (tool.mode !== 'always') {
      const answer = await new Promise<Allowed>(resolve => {
        allow.current = resolve
        signal.addEventListener('abort', () => resolve('no'), { once: true })
      })
      allow.current = null
      if (answer === 'no') {
        set({ status: 'rejected' })
        return signal.aborted ? 'The user stopped before deciding. The tool was not used.' : 'The user did not allow this. The tool was not used.'
      }
      set({ status: 'running' })
      if (answer === 'always') await api.setMcpMode(server.id, tool.name, 'always').then(lookAtTools).catch(() => { /* then it asks again the next time */ })
    }
    try {
      const { text, failed } = await api.callMcpTool(call.name, call.input, signal)
      const seen = forAi(text)
      set({ status: failed ? 'failed' : 'done', result: seen })
      if (failed) throw new ToolError(seen || 'The tool said that it did not work.')
      return seen
    } catch (e) {
      if (e instanceof ToolError) throw e
      set({ status: 'failed', result: signal.aborted ? t`Stopped. The tool may have done something already.` : reason(e) })
      throw new ToolError(signal.aborted ? 'The user stopped while the tool was running. It may have done something already.' : errorText(e))
    }
  }
  async function useTool(call: ToolCall, signal: AbortSignal): Promise<string> {
    if (call.name.includes('__')) return useOwn(call, signal)
    if (call.name === 'search_notes') {
      // Only a help: without it, the words are still searched for.
      const near = await meaning?.near(String(call.input.query ?? ''), notesFor(vault, call.input), 5, signal).catch(() => [])
      const { text, found } = searchNotes(vault, call.input, near, texts.docs())
      const what = [call.input.query && `“${call.input.query}”`, call.input.tag && `#${String(call.input.tag).replace(/^#/, '')}`, call.input.folder && t`in ${String(call.input.folder)}`].filter(Boolean).join(' ')
      if (running.current?.signal === signal) show({ kind: 'step', text: t`Searched ${what}: ${notesText(found)}` })
      return text
    }
    if (call.name === 'read_note') {
      const { path, text } = readNote(vault, call.input, texts.docs())
      show({ kind: 'step', text: t`Read`, path })
      return text
    }
    if (call.name === 'list_places') {
      show({ kind: 'step', text: t`Looked at your folders and tags` })
      return listPlaces(vault, call.input)
    }
    if (call.name === 'make_document') {
      show({ kind: 'paper', paper: readPaper(vault, call.input) })
      return 'The user now sees the document in the chat, with buttons to save it as a Word file or a PDF. No file is there until they choose one.'
    }
    const s = cards.settings
    let proposal: Proposal
    let skipped = 0
    if (call.name === 'propose_cards') {
      if (!s || cards.problem) throw new ToolError(cards.problem ?? 'The settings for flashcards are not loaded yet. Tell the user to try again in a moment.')
      ;({ proposal, skipped } = readCards(vault, call.input, s))
    } else if (call.name === 'propose_edit' || call.name === 'propose_note') proposal = readProposal(vault, call.name, call.input)
    else throw new ToolError('There is no such tool.')
    const { path } = proposal
    const create = proposal.kind === 'create' || (proposal.kind === 'cards' && proposal.create)
    const changed = (text: string) => (proposal.kind === 'create' ? proposal.content : proposal.kind === 'cards' ? addCards(proposal, text, s!) : applyEdits(text, proposal.edits))
    const before = vault.notes.get(path)?.text ?? ''
    const after = changed(before)
    const lost = s && !warned.current.has(path) ? lostCards(path, before, after, s) : 0
    if (lost) {
      warned.current.add(path)
      throw new ToolError(`This was not shown to the user yet. It holds text in the form of flashcards (${lost}), but the note has no tag for them, so they would not show up on the page “Flashcards”. For flashcards use propose_cards, which writes them correctly. If this is not meant as flashcards, send the same change again.`)
    }
    const id = call.id
    const set = (change: { status: Status; before?: string; after?: string; cards?: number; deck?: string }) =>
      setItems(list => list.map(i => (i.kind === 'proposal' && i.id === id ? { ...i, ...change } : i)))
    const together = allCards.current && proposal.kind === 'cards'
    show({ kind: 'proposal', id, proposal, before, after, status: 'open', ...newCards(path, before, after, s), ...(together && { together }) })
    const approved = together || await new Promise<boolean | 'all'>(resolve => {
      decide.current = resolve
      signal.addEventListener('abort', () => resolve(false), { once: true })
    })
    decide.current = null
    if (!approved) {
      set({ status: 'rejected' })
      return signal.aborted ? 'The user stopped before deciding. Nothing was changed.' : 'The user rejected this change. Nothing was changed.'
    }
    if (approved === 'all') allCards.current = true
    let said = ''
    try {
      if (create) {
        vault.create(path, after)
        said = aboutCards(newCards(path, '', after, s))
      } else {
        // The note may have changed while the user was thinking, so the edits are applied to what is there now.
        const now = vault.notes.get(path)?.text
        if (now === undefined) throw new ToolError('This note no longer exists.')
        const next = changed(now)
        onChange(path, () => next)
        const added = newCards(path, now, next, s)
        set({ status: 'applied', before: now, after: next, ...added })
        said = aboutCards(added)
      }
    } catch (e) {
      set({ status: 'rejected' })
      setError(t`The change was not made: ${errorText(e)}`)
      throw new ToolError(`The user approved, but the change could not be made: ${errorText(e)}`)
    }
    if (create) set({ status: 'applied' })
    return `The user approved this change, and it was made.${said}${skipped ? ` ${skipped} of the cards were left out, because the note asks them already.` : ''}${proposal.kind === 'cards' ? ' If the user wants cards for more notes, go on with those right away, without asking.' : ''}`
  }

  /** What Claude Code did itself, in words. */
  function showStep({ tool, detail, path, ok }: FullStep) {
    const command = tool === 'Bash'
    const text = !ok ? command ? t`Did not work or was not allowed:` : t`Did not work or was not allowed: ${detail || tool}`
      : tool === 'Read' ? (path ? t`Read` : t`Read ${detail}`) : tool === 'Glob' || tool === 'Grep' ? t`Looked for ${detail}`
      : command ? t`Ran:` : path ? t`Wrote` : t`Wrote ${detail}`
    show({ kind: 'step', text, ...(command ? { code: detail } : ok && path && { path }) })
  }
  async function run(first = false) {
    const stop = new AbortController()
    running.current = stop
    /** Not after a new chat has begun. What still arrives then belongs to nobody. */
    const current = () => running.current === stop
    setBusy(true)
    setError('')
    try {
      if (first) {
        // It may be asked before the list of tools is there.
        await looked.current
        if (current()) own.current = toolsFor(known.current, without)
        stop.signal.throwIfAborted()
      }
      for (let step = 0, all = 0; ; step++, all++) {
        if (step === MAX_STEPS || all === MAX_ALL) throw new Error(t`The AI took too many steps without finishing. Ask again, or be more specific`)
        let got = ''
        const said = () => { if (got.trim() && current()) show({ kind: 'answer', text: got }) }
        setPartial('')
        // It works with the files themselves, so they have to be up to date, and what it changed has to come back.
        if (full.current) await vault.sync().catch(() => {})
        const { answer, calls } = await api.assistant(turns.current, style.current, own.current, t => { got += t; if (current()) setPartial(got) }, stop.signal,
          full.current ? s => { said(); got = ''; if (current()) { setPartial(''); showStep(s) } } : undefined, full.current === 'auto').finally(() => {
          if (current()) setPartial(null)
          said()
          if (full.current) void vault.sync(true, true).catch(() => {})
        })
        if (!current()) return
        turns.current = [...turns.current, answer]
        if (!calls.length) {
          if (!got.trim()) throw new Error(t`The AI gave no answer. Try again`)
          break
        }
        const results = []
        for (const [i, call] of calls.entries()) {
          if (i >= 25) { results.push({ id: call.id, text: 'Too many tool calls at once.', failed: true }); continue }
          try {
            results.push({ id: call.id, text: stop.signal.aborted ? 'The user stopped before this ran.' : await useTool(call, stop.signal) })
            if (call.name === 'propose_cards') step = 0
          } catch (e) { results.push({ id: call.id, text: errorText(e), failed: true }) }
        }
        if (!current()) return
        // Every tool call needs its result, or the conversation could not go on after "Stop".
        turns.current = [...turns.current, { role: 'tools', results }]
        keep()
        if (stop.signal.aborted) break
      }
    } catch (e) { if (!stop.signal.aborted) setError(errorText(e)) }
    // Another chat may have started in the meantime.
    if (current()) { running.current = null; setBusy(false); keep() }
  }
  const canFull = !!status?.full && status.ai?.provider === 'claude-code'
  function send(text: string, label?: string) {
    text = text.trim()
    if (!text || running.current) return
    const first = !turns.current.length
    if (first) { style.current = aiStyle(); full.current = canFull ? wantsFull : '' }
    allCards.current = false
    turns.current = [...turns.current, { role: 'user', text, day: today(), ...context() }]
    show({ kind: 'mine', text: label ?? text })
    setDraft('')
    keep()
    void run(first)
  }
  function restart() {
    running.current?.abort()
    running.current = null
    turns.current = []
    own.current = []
    full.current = ''
    setWantsFull('')
    warned.current.clear()
    allCards.current = false
    id.current = newId()
    onChat(null)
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
  /** Below the last answer to a question that gave several notes flashcards. */
  const together = (i: number) => cardsTogether(items.slice(items.slice(0, i).findLastIndex(x => x.kind === 'mine') + 1, i))
  const learn = (deck: string) => { if (matchMedia('(max-width: 720px)').matches) onClose(); location.hash = '#review/' + encodeURIComponent(deck) }
  const save = (item: Extract<Item, { kind: 'answer' | 'paper' }>, i: number) => {
    const question = item.kind === 'paper' ? item.paper.title : items.slice(0, i).findLast(x => x.kind === 'mine')?.text ?? ''
    onSave(question, dollarMath(item.kind === 'paper' ? item.paper.content! : item.text), path => { setItems(list => list.map(x => (x === item ? { ...x, saved: path } : x))); keep() })
  }

  const waiting = items.some(i => (i.kind === 'proposal' && i.status === 'open') || (i.kind === 'tool' && (i.status === 'open' || i.status === 'running')))
  /** Claude Code asks in the full mode. */
  const program = useProgramAsks(busy && !!full.current)
  const state = program.asks || items.some(i => (i.kind === 'proposal' || i.kind === 'tool') && i.status === 'open') ? 'asks' : busy ? 'works' : 'done'
  const title = titleOf({ items })
  useEffect(() => onState(state, title), [state, title])
  const last = useRef({ hidden, state })
  useEffect(() => {
    if (hidden && last.current.hidden && state !== last.current.state && state !== 'works') onNews(state === 'asks' ? t`The AI waits for your decision.` : error ? t`The AI could not answer.` : t`The AI has answered.`, state === 'done' && !error)
    last.current = { hidden, state }
  }, [hidden, state])
  const usable = servers.filter(s => s.tools.some(x => x.mode !== 'off'))
  /** Whose tools this chat has. */
  const using = usable.filter(s => (items.length ? s.tools.some(x => own.current.some(o => o.name === x.ai)) : !without.has(s.id)))
  const retry = !busy && items.length > 0 && turns.current.length > 0 && turns.current.at(-1)!.role !== 'assistant'
  const links = {
    note: (t: string) => { const path = vault.links.resolve(t, ''); return path && '#/' + path.split('/').map(encodeURIComponent).join('/') },
  }
  const ideas: (string | Ask)[] = openPath
    ? [testMe(openPath), explainMyself(openPath), t`Summarize this note`, t`What do my other notes say about this?`, t`Improve the structure of this note`]
    : [t`What have I written about lately?`, t`Which notes belong together but are not linked?`]
  return (
    <section className="ask-ai assistant" hidden={hidden} aria-label={t`AI chat`}>
      <PanelResizer />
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
        {ready && !items.length && usable.length > 0 && (
          <fieldset className="chat-tools"><legend>{t`Tools for this chat`}</legend>
            {usable.map(s => <label key={s.id} className="check"><input type="checkbox" checked={!without.has(s.id)} onChange={() => setWithout(w => { const next = new Set(w); if (!next.delete(s.id)) next.add(s.id); return next })} />{s.name}</label>)}
          </fieldset>
        )}
        {ready !== null && !items.length && earlier.length > 0 && (
          <section className="earlier" aria-label={t`Earlier chats`}>
            <h3>{t`Earlier chats`}</h3>
            <ul>{earlier.slice(0, allEarlier ? undefined : SHOWN).map(c => (
              <li key={c.id}>
                <button title={titleOf(c)} onClick={() => resume(c)}><span>{titleOf(c)}</span><small className="muted">{when(c.at)}</small></button>
                <button className="icon" aria-label={t`Delete the chat “${titleOf(c)}”`} title={t`Delete`} onClick={() => void forgetChat(dbName, c.id).then(look)}><X /></button>
              </li>
            ))}</ul>
            <div className="earlier-actions">
              {earlier.length > SHOWN && !allEarlier && <button onClick={() => setAllEarlier(true)}>{t`Show all ${earlier.length}`}</button>}
              {earlier.length > 1 && (allEarlier || earlier.length <= SHOWN) && <button onClick={() => { if (confirm(t`Delete all ${earlier.length} chats on this device?`)) void Promise.all(earlier.map(c => forgetChat(dbName, c.id))).then(look) }}>{t`Delete all`}</button>}
            </div>
          </section>
        )}
        {items.map((item, i) => {
          if (item.kind === 'mine') return <p key={i} className="mine">{item.text}</p>
          if (item.kind === 'answer') {
            const made = isLast(i) ? together(i) : null
            return (
              <Fragment key={i}>
                <Html className="md" html={render(dollarMath(item.text), links)} />
                {item.saved ? <p className="step">{t`Saved in`} <button onClick={() => onOpen(item.saved!)}>{nameOf(item.saved)}</button></p>
                  : isLast(i) && <p className="step"><button onClick={() => save(item, i)}>{t`Save in a note`}</button> <CopyAnswer text={item.text} /></p>}
                {made && <p><button className="primary" title={made.deck.replaceAll('/', ' / ')} onClick={() => learn(made.deck)}>{t`Learn all ${made.cards} new flashcards`}</button></p>}
              </Fragment>
            )
          }
          if (item.kind === 'step') {
            return <p key={i} className="step">{item.text}{item.code && <code title={item.code}>{item.code}</code>}{item.path && <> <button onClick={() => onOpen(item.path!)}>{nameOf(item.path)}</button></>}</p>
          }
          if (item.kind === 'paper') return <PaperCard key={i} paper={item.paper} vault={vault} tags={cards.settings?.flashcardTags ?? []} links={links} saved={item.saved} onSave={() => save(item, i)} onOpen={onOpen} />
          if (item.kind === 'tool') return <ToolUse key={i} item={item} onDecide={a => allow.current?.(a)} />
          return <Change key={i} item={item} onDecide={ok => decide.current?.(ok)} onUndo={() => undo(item)} onOpen={onOpen} onDeck={learn} />
        })}
        {partial && <Html className="md" html={render(dollarMath(partial), links)} growing />}
        {busy && !partial && !waiting && !program.asks && <p className="muted" role="status">{t`Thinking…`}</p>}
        {(error || problem) && <p className="error" role="alert">{error || problem}</p>}
        {retry && <button onClick={() => void run()}>{t`Try again`}</button>}
      </div>
      {program.asks && <div ref={program.place} className="program-asks" style={{ height: program.height! }} tabIndex={0} role="group" aria-label={t`Claude Code asks you something`} onFocus={() => void desktop!.focusQuestion()} />}
      {!hidden && (
        <div className="chat-bar">
          {tabs}
          {items.length ? full.current && <small className="muted">{full.current === 'auto' ? t`Folder: auto mode` : t`Folder: ask me`}</small> : canFull && (
            <select aria-label={t`What Claude Code may do`} value={wantsFull} onChange={e => setWantsFull(e.target.value as typeof wantsFull)}>
              <option value="">{t`Only answer`}</option>
              <option value="ask">{t`Folder: ask me`}</option>
              <option value="auto">{t`Folder: auto mode`}</option>
            </select>
          )}
        </div>
      )}
      <form onSubmit={e => { e.preventDefault(); send(draft) }}>
        <textarea ref={input} value={draft} rows={2} aria-label={t`Message to the AI`} placeholder={openName ? t`Ask about “${openName}” or all notes` : t`Ask about your notes`}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); send(draft) }
          }} />
        {busy ? <button type="button" onClick={() => running.current?.abort()}>{t`Stop`}</button>
          : <button className="primary" disabled={!draft.trim() || !ready}>{t`Ask`}</button>}
      </form>
      {!items.length && (
        <small className="muted">{!wantsFull ? t`The AI sees your question, selected text and notes that match. It can be wrong.`
          : t`Claude Code can read everything in the folder with your notes, also passwords.` + ' ' + (wantsFull === 'ask' ? t`You see each change and each command first.`
            : t`It changes files and runs commands without asking you. A mistake can also reach other files on your computer.`)}
          {using.length > 0 && ' ' + t`It can use: ${using.map(s => s.name).join(', ')}.`}</small>
      )}
    </section>
  )
}

function Change({ item, onDecide, onUndo, onOpen, onDeck }: {
  item: Extract<Item, { kind: 'proposal' }>; onDecide: (approved: boolean | 'all') => void; onUndo: () => void; onOpen: (path: string) => void; onDeck: (deck: string) => void
}) {
  const { proposal, before, after, status } = item
  const create = proposal.kind === 'create' || (proposal.kind === 'cards' && proposal.create)
  const lost = lostSchedules(before, after)
  const plain = (s: string) => s.replaceAll('\r\n', '\n')
  const lines = (
    <pre tabIndex={0} aria-label={t`What changes`}>
      {(create ? plain(after).split('\n').map(text => ({ kind: 'new' as const, text })) : diffLines(plain(before), plain(after))).map((l, i) => (
        <span key={i} className={l.kind}>{l.kind === 'gap' ? '⋯' : `${l.kind === 'old' ? '−' : l.kind === 'new' ? '+' : ' '} ${l.text}`}{'\n'}</span>
      ))}
    </pre>
  )
  return (
    <section className={`change ${status}`} aria-label={t`Change to ${proposal.path}`}>
      <p>
        <strong>{create ? t`New note` : t`Change`}: </strong>
        {create && status !== 'applied' ? proposal.path : <button onClick={() => onOpen(proposal.path)}>{nameOf(proposal.path)}</button>}
        {proposal.kind === 'edit' && proposal.summary && <span className="muted"> {proposal.summary}</span>}
      </p>
      {!!item.cards && <p className="muted">{item.cards === 1 ? t`1 new flashcard` : t`${item.cards} new flashcards`}</p>}
      {/* With a whole folder there are many, and nobody has to decide about them any more. */}
      {item.together ? <details><summary>{t`What changes`}</summary>{lines}</details> : lines}
      {lost > 0 && <p className="error">{lost === 1 ? t`This removes or changes the review schedule of 1 flashcard.` : t`This removes or changes the review schedule of ${lost} flashcards.`}</p>}
      <div className="actions">
        {status === 'open' ? (
          <>
            <button onClick={() => onDecide(false)}>{t`Reject`}</button>
            {proposal.kind === 'cards' && <button title={t`Also adds the flashcards for all other notes that the AI makes for this question`} onClick={() => onDecide('all')}>{t`Apply for all notes`}</button>}
            <button className="primary" onClick={() => onDecide(true)}>{create ? t`Create note` : t`Apply change`}</button>
          </>
        ) : (
          <>
            <span className="muted">{{ applied: create ? t`Created` : t`Applied`, rejected: t`Not applied`, undone: t`Undone` }[status]}</span>
            {status === 'applied' && !create && <button onClick={onUndo}>{t`Undo`}</button>}
            {status === 'applied' && !!item.cards && item.deck && <button className="primary" title={item.deck.replaceAll('/', ' / ')} onClick={() => onDeck(item.deck!)}>{t`Learn these flashcards`}</button>}
          </>
        )}
      </div>
    </section>
  )
}
