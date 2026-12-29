import { t } from '../i18n.ts'
import { Mic, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { aiStyle, useAiReady } from '../ai/useAi.ts'
import { AiChoice } from '../ai/AiChoice.tsx'
import { api, type ChatMessage } from '../api.ts'
import { Html } from '../Html.tsx'
import { nameOf } from '../links.ts'
import { forAi } from '../ai/hide.ts'
import { isPhone } from '../screen.ts'
import { settings } from '../settings/store.ts'
import { allowSpeaking, canListen, listen, Speaker, voiceLanguage } from '../voice.ts'
import { BESIDE, CLOSE } from './beside.ts'
import { PanelResizer } from '../PanelResizer.tsx'
import { dollarMath, render } from './markdown.ts'
import { CLOZE, type Card, type Question } from './parse.ts'
import { problemOf } from '../problem.ts'

const IDEAS = [t`Explain this simply`, t`Why is this so?`, t`Give me an example`, t`Help me remember this`]
const LIMIT = 30_000

const plain = (s: string) => s.replace(new RegExp(`[${Object.values(CLOZE).join('')}]`, 'g'), '')
export const withoutSchedules = (s: string) => s.replace(/\n?<!--SR:.*?-->/g, '')

/** The note, or the part around the card if it is very long. */
export function noteFor(text: string, from: number): { note: string; excerpt: boolean } {
  if (text.length <= LIMIT) return { note: withoutSchedules(forAi(text)), excerpt: false }
  const start = Math.max(0, Math.min(from - LIMIT / 2, text.length - LIMIT))
  const a = start ? text.indexOf('\n', start) + 1 : 0
  const b = start + LIMIT >= text.length ? text.length : text.lastIndexOf('\n', start + LIMIT)
  // One huge line has no good place to cut.
  return { note: withoutSchedules(b > a && b - a <= LIMIT ? forAi(text, a, b) : forAi(text, start, start + LIMIT)), excerpt: true }
}

interface Props {
  q: Question; card: Card; text: string
  /** Sent at once, e.g. the user's own answer to the card. */
  first?: string
  /** Begins a spoken conversation at once. */
  talkNow?: boolean
  onClose: () => void; onAiSettings: () => void
  onShown: (on: boolean) => void
}
type Voice = 'listening' | 'thinking' | 'speaking'

export function AskAi({ q, card, text, first, talkNow, onClose, onAiSettings, onShown }: Props) {
  // On a phone the card stays visible above it. It does not move later, because that would end the conversation.
  const [beside] = useState(() => (isPhone() ? null : document.getElementById(BESIDE)))
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const end = () => close.current()
    window.addEventListener(CLOSE, end)
    onShown(true)
    return () => { window.removeEventListener(CLOSE, end); onShown(false) }
  }, [])
  const { ready, problem, status, use } = useAiReady()
  const [messages, setMessages] = useState<ChatMessage[]>([])
  // A spoken conversation runs on while this component renders again, so it reads from here.
  const now = useRef<ChatMessage[]>([])
  const [partial, setPartial] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const [voice, setVoice] = useState<Voice | null>(null)
  const [heard, setHeard] = useState('')
  const running = useRef<AbortController | null>(null)
  const talk = useRef<{ over: boolean; interrupt: () => void } | null>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const context = noteFor(text, q.from)

  const keep = (list: ChatMessage[]) => { now.current = list; setMessages(list) }
  function endTalk() {
    const t = talk.current
    talk.current = null
    setVoice(null)
    setHeard('')
    if (t) { t.over = true; t.interrupt() }
  }

  useEffect(() => {
    if (matchMedia('(pointer: fine)').matches && !talkNow) input.current?.focus()
    return () => { running.current?.abort(); if (talk.current) { talk.current.over = true; talk.current.interrupt() } }
  }, [talkNow])
  useEffect(() => {
    const el = log.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages.length, voice])
  const begun = useRef(false)
  useEffect(() => {
    if (!ready || begun.current) return
    begun.current = true
    if (first) void send(first)
    else if (talkNow) void startTalk()
  })

  async function send(question: string, onText?: (text: string) => void): Promise<boolean> {
    question = question.trim()
    if (!question || running.current) return false
    const before = now.current
    const history: ChatMessage[] = [...before, { role: 'user', content: question }]
    const stop = new AbortController()
    running.current = stop
    let got = ''
    keep(history)
    if (!onText) setDraft('')
    setError('')
    setPartial('')
    try {
      await api.chat({ front: forAi(plain(card.front)), back: forAi(plain(card.back)), title: nameOf(q.path), ...context }, history, aiStyle(!!onText),
        t => { got += t; setPartial(got); onText?.(got) }, stop.signal)
    } catch (e) {
      if (!stop.signal.aborted) setError(problemOf(e))
    }
    running.current = null
    setPartial(null)
    if (got) keep([...history, { role: 'assistant', content: got }])
    else { keep(before); setDraft(question) }
    return !!got
  }

  /** Listen, answer, speak, and listen again, until nobody says anything. */
  async function startTalk() {
    if (!canListen()) { setError(t`This browser cannot listen. Chrome, Edge and Safari can.`); return }
    if (talk.current || running.current) return
    const { voiceLang, voiceAnswers } = settings.get()
    const lang = voiceLanguage(voiceLang)
    const me = { over: false, interrupt: () => {} }
    talk.current = me
    setError('')
    if (voiceAnswers) allowSpeaking()
    try {
      for (let silent = 0; !me.over && silent < 2;) {
        setVoice('listening')
        setHeard('')
        const ear = listen(lang, setHeard)
        me.interrupt = ear.stop
        const said = await ear.text
        if (me.over) break
        if (!said) { silent++; continue }
        silent = 0
        setVoice('thinking')
        const mouth = voiceAnswers ? new Speaker(lang, () => { if (!me.over) setVoice('speaking') }) : null
        me.interrupt = () => { mouth?.cancel(); running.current?.abort() }
        const ok = await send(said, t => mouth?.update(t))
        if (!ok) { mouth?.cancel(); break }
        await mouth?.end()
      }
    } catch (e) { if (!me.over) setError(problemOf(e)) }
    if (talk.current === me) endTalk()
  }

  const panel = (
    <section className="ask-ai" aria-label={t`Ask AI`}>
      {beside && <PanelResizer />}
      <header>
        <h2>{t`Ask AI`}</h2>
        <AiChoice status={status} use={use} disabled={partial !== null} />
        <button className="icon" aria-label={t`Close`} onClick={onClose}><X /></button>
      </header>
      <div className="chat" ref={log}>
        {ready === false ? (
          <div className="ideas"><p>{t`No AI is set up yet.`}</p><button className="primary" onClick={onAiSettings}>{t`Set up AI`}</button></div>
        ) : !messages.length && ready && !voice && (
          <div className="ideas">{IDEAS.map(i => <button key={i} onClick={() => void send(i)}>{i}</button>)}</div>
        )}
        {messages.map((m, i) => m.role === 'user'
          ? <p key={i} className="mine">{m.content}</p>
          : <Html key={i} className="md" html={render(dollarMath(m.content))} />)}
        {partial !== null && (partial
          ? <Html className="md" html={render(dollarMath(partial))} growing />
          : <p className="muted" role="status">{t`Thinking…`}</p>)}
        {(error || problem) && <p className="error" role="alert">{error || problem}</p>}
      </div>
      {voice ? (
        <div className={`talk ${voice}`}>
          <p role="status"><Mic />{voice === 'listening' ? heard || t`Listening…` : voice === 'thinking' ? t`Thinking…` : t`Speaking…`}</p>
          {voice === 'speaking' && <button onClick={() => talk.current?.interrupt()}>{t`Interrupt`}</button>}
          <button className="primary" onClick={endTalk}>{t`End`}</button>
        </div>
      ) : (
        <form onSubmit={e => { e.preventDefault(); void send(draft) }}>
          <textarea ref={input} value={draft} rows={2} aria-label={t`Your question`} placeholder={t`Ask about this card`}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={e => {
              // On touch keyboards Enter makes a new line.
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); void send(draft) }
              else if (e.key === 'Escape') e.currentTarget.blur()
            }} />
          {partial === null && ready && <button type="button" className="icon" aria-label={t`Talk with the AI`} title={t`Talk with the AI`} onClick={() => void startTalk()}><Mic /></button>}
          {partial !== null
            ? <button type="button" onClick={() => running.current?.abort()}>{t`Stop`}</button>
            : <button className="primary" disabled={!draft.trim() || !ready}>{t`Ask`}</button>}
        </form>
      )}
      <small className="muted">{context.excerpt ? t`Sends the card and the part of the note around it.` : t`Sends the card and its note.`} {t`AI can be wrong.`}</small>
    </section>
  )
  return beside ? createPortal(panel, beside) : panel
}
