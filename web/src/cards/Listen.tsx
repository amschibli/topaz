import { Pause, Play, SkipBack, SkipForward, Volume2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { linksFor } from '../embeds.ts'
import { Html } from '../Html.tsx'
import { cardsText, locale, t } from '../i18n.ts'
import { nameOf } from '../links.ts'
import type { Vault } from '../vault.ts'
import { allowSpeaking, canSpeak, Speaker, voiceLanguage } from '../voice.ts'
import { cardOf, deckTree, idOf, questionsOf, type Deck, type Item } from './deck.ts'
import { keepListenOptions, languagesOf, listenOptions, listenQueue, spokenCard, type ListenOptions, type Which } from './listen.ts'
import { render } from './markdown.ts'
import type { Question } from './parse.ts'
import type { CardConfig } from './useCardSettings.ts'

interface Props {
  vault: Vault
  dbName: string
  config: CardConfig
  day: string
  onOpen: (path: string, at: { from: number; to: number }) => void
}
/** `pause` is null if each step waits for a click. */
interface Round { items: Item[]; languages: [string, string]; pause: number | null }
/** After this time without a sound, something is wrong. Voices from the internet need a moment. */
const SILENCE = 4000

const NoVoice = () => (
  <div className="no-voice" role="alert">
    <strong>{t`Your browser does not read aloud.`}</strong>
    <p>{t`It seems to have no voice for this language. Try another language, or another browser. On Linux, install “speech-dispatcher” with a voice such as “espeak-ng”; Brave, Chrome and Chromium also have to be started with --enable-speech-dispatcher.`}</p>
  </div>
)

/** Reads flashcards aloud: the question, then the answer after a click or some time to think. */
export function Listen(p: Props) {
  const { settings, problem } = p.config
  const [round, setRound] = useState<Round | null>(null)
  if (!canSpeak()) return <div className="cards"><p className="error" role="alert">{t`This browser cannot read aloud.`}</p></div>
  if (!settings || problem) return <div className="cards"><p className={problem ? 'error' : 'muted'} role="status">{problem ?? t`Loading…`}</p></div>
  return round ? <Playing {...p} round={round} onEnd={() => setRound(null)} /> : <Start {...p} questions={questionsOf(p.vault, settings)} onStart={setRound} />
}

/** The languages this device has a voice for. Some browsers only know them after a moment. */
function useVoices(): [languages: string[], none: boolean] {
  const [list, setList] = useState<string[]>([])
  const [waited, setWaited] = useState(false)
  useEffect(() => { const timer = setTimeout(() => setWaited(true), 2000); return () => clearTimeout(timer) }, [])
  useEffect(() => {
    const load = () => setList([...new Set(speechSynthesis.getVoices().map(v => v.lang.replace('_', '-')))].sort())
    load()
    speechSynthesis.addEventListener?.('voiceschanged', load)
    return () => speechSynthesis.removeEventListener?.('voiceschanged', load)
  }, [])
  return [list, waited && !list.length]
}
const NAMES = new Intl.DisplayNames([locale], { type: 'language' })
const languageName = (code: string) => { try { return NAMES.of(code) ?? code } catch { return code } }

function Start({ dbName, questions, day, onStart }: Props & { questions: Question[]; onStart: (r: Round) => void }) {
  const [deck, setDeck] = useState('')
  const [o, setO] = useState(() => listenOptions(dbName))
  const [voices, none] = useVoices()
  const languages = o.languages[deck] ?? ['', '']
  const items = useMemo(() => listenQueue(questions, deck, day, o.which, o.count === 'all' ? Infinity : Number(o.count)), [questions, deck, day, o.which, o.count])
  const set = (change: Partial<ListenOptions>) => setO(x => { const next = { ...x, ...change }; keepListenOptions(dbName, next); return next })
  const list = (d: Deck): Deck[] => [d, ...d.children.flatMap(list)]
  const language = (at: 0 | 1, label: string) => (
    <label>{label}<select value={languages[at]} onChange={e => set({ languages: { ...o.languages, [deck]: at ? [languages[0], e.target.value] : [e.target.value, languages[1]] } })}>
      <option value="">{t`Same as the browser`}</option>
      {[...new Set([...voices, languages[at]].filter(Boolean))].map(v => <option key={v} value={v}>{languageName(v)}</option>)}
    </select></label>
  )
  return (
    <div className="cards">
      <form className="done exam-start" onSubmit={e => { e.preventDefault(); allowSpeaking(); onStart({ items, languages, pause: o.step === 'time' ? Number(o.pause) : null }) }}>
        <h2>{t`Listen to flashcards`}</h2>
        <p>{t`Topaz reads the question, and then the answer when you are ready. This does not change when you see a card again.`}</p>
        {none && <NoVoice />}
        <label>{t`Deck`}<select value={deck} onChange={e => setDeck(e.target.value)}>{list(deckTree(questions, day)).map(d => <option key={d.path} value={d.path}>{d.path ? d.path.replaceAll('/', ' / ') : t`All decks`}</option>)}</select></label>
        <label>{t`Cards`}<select value={o.which} onChange={e => set({ which: e.target.value as Which })}>
          {([['due', t`Due and difficult ones first`], ['learned', t`Only cards I have already studied`], ['all', t`All, in the order of the notes`]] as const).map(([v, name]) => <option key={v} value={v}>{name}</option>)}
        </select></label>
        <div className="side-by-side">
          <label>{t`Number of cards`}<select value={o.count} onChange={e => set({ count: e.target.value })}>{['10', '20', '50', '100', 'all'].map(n => <option key={n} value={n}>{n === 'all' ? t`All` : n}</option>)}</select></label>
          <label>{t`Answer and next card`}<select value={o.step} onChange={e => set({ step: e.target.value as ListenOptions['step'] })}><option value="click">{t`When I click`}</option><option value="time">{t`By themselves, after time to think`}</option></select></label>
          {o.step === 'time' && <label>{t`Time to think`}<select value={o.pause} onChange={e => set({ pause: e.target.value })}>{['1', '2', '4', '6', '10', '15'].map(n => <option key={n} value={n}>{n === '1' ? t`1 second` : t`${n} seconds`}</option>)}</select></label>}
        </div>
        <div className="side-by-side">{language(0, t`Language of the question`)}{language(1, t`Language of the answer`)}</div>
        <p className="muted" role="status">{items.length ? t`${cardsText(items.length)} to listen to.` : t`There is nothing to read aloud here.`} {t`The screen stays on, because most phones stop reading when it is off.`}</p>
        <div className="deck-actions"><button className="primary" disabled={!items.length}>{t`Start`}</button><button type="button" onClick={() => { location.hash = '#cards' }}>{t`Cancel`}</button></div>
      </form>
    </div>
  )
}

/** Keeps the screen on while `on`. A phone lets go of it when another app comes to the front. */
function useScreen(on: boolean) {
  useEffect(() => {
    if (!on) return
    let lock: WakeLockSentinel | null = null
    let over = false
    const hold = async () => {
      if (document.visibilityState !== 'visible') return
      try { const l = await navigator.wakeLock?.request('screen') ?? null; if (over) void l?.release(); else lock = l } catch { /* the battery is low */ }
    }
    void hold()
    document.addEventListener('visibilitychange', hold)
    return () => { over = true; document.removeEventListener('visibilitychange', hold); void lock?.release().catch(() => {}) }
  }, [on])
}

function Playing({ vault, round, onOpen, onEnd }: Props & { round: Round; onEnd: () => void }) {
  const { items, languages, pause } = round
  const [at, setAt] = useState(0)
  const [answer, setAnswer] = useState(false)
  const [playing, setPlaying] = useState(true)
  const [silent, setSilent] = useState(false)
  // Counts up to read the same side once more.
  const [again, setAgain] = useState(0)
  const byHand = pause === null
  const item = items[at]
  const go = useCallback((to: number) => { setAt(Math.max(0, Math.min(items.length, to))); setAnswer(false) }, [items])
  useScreen(playing && !!item)
  const step = useCallback(() => { allowSpeaking(); if (answer) go(at + 1); else setAnswer(true) }, [answer, at, go])
  useEffect(() => {
    if (!playing || !item) return
    const spoken = spokenCard(item)
    const [first, second] = languagesOf(item, languages)
    const mouth = new Speaker(voiceLanguage((answer ? second : first) || 'auto'), () => { clearTimeout(quiet); setSilent(false) })
    // Without a voice the cards would only rush past. So everything stops, and the reason is shown.
    const stuck = () => { if (over) return; setSilent(true); if (!byHand) setPlaying(false) }
    const quiet = setTimeout(stuck, SILENCE)
    let timer: ReturnType<typeof setTimeout> | undefined
    let over = false
    mouth.update(answer ? spoken.answer : spoken.question)
    void mouth.end().then(() => {
      clearTimeout(quiet)
      if (over) return
      if (mouth.silent) return stuck()
      if (byHand) return
      timer = setTimeout(() => { if (answer) go(at + 1); else setAnswer(true) }, answer ? 1500 : pause * 1000)
    })
    return () => { over = true; clearTimeout(timer); clearTimeout(quiet); mouth.cancel() }
  }, [item, answer, playing, at, go, languages, pause, byHand, again])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || (e.target as HTMLElement).closest('input, textarea, select, dialog, .cm-editor')) return
      if (e.key === ' ' && !(e.target as HTMLElement).closest('button, a')) { if (!item) return; if (byHand) step(); else setPlaying(p => !p) }
      else if (e.key === 'ArrowRight') go(at + 1)
      else if (e.key === 'ArrowLeft') go(at - 1)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [at, go, step, byHand, item])
  if (!item) {
    return (
      <div className="cards">
        <div className="done">
          <h2>{t`That was the last one`}</h2>
          <p>{t`You listened to ${cardsText(items.length)}.`}</p>
          <div className="deck-actions"><button className="primary" onClick={() => { allowSpeaking(); go(0); setPlaying(true) }}>{t`Once more`}</button><button onClick={onEnd}>{t`Listen to others`}</button><button onClick={() => { location.hash = '#cards' }}>{t`All decks`}</button></div>
        </div>
      </div>
    )
  }
  const { q } = item
  const card = cardOf(item)
  const links = linksFor(vault, q.path)
  return (
    <div className="cards review">
      <div className="study">
        <div className="study-bar muted">
          <button onClick={() => onOpen(q.path, { from: q.from, to: q.to })} title={t`Open the note at this card`}>{nameOf(q.path)}</button>
          <span role="status">{t`${at + 1} of ${items.length}`}</span>
          <button onClick={onEnd}>{t`End`}</button>
        </div>
        <div className="flashcard" key={idOf(item)}>
          {!(q.type === 'cloze' && answer) && <Html className="md question" html={render(card.front, links)} />}
          {answer && <Html className="md answer" html={render(card.back, links)} />}
        </div>
        {silent && <NoVoice />}
        <div className="listen-bar" role="group" aria-label={t`Playback`}>
          <button className="icon" aria-label={t`Previous card`} title="←" disabled={!at && !answer} onClick={() => go(answer ? at : at - 1)}><SkipBack /></button>
          {byHand ? (
            <>
              <button className="icon" aria-label={t`Read aloud again`} title={t`Read aloud again`} onClick={() => { allowSpeaking(); setAgain(n => n + 1) }}><Volume2 /></button>
              <button className="primary step" title={t`Space`} onClick={step}>{answer ? t`Next card` : t`Show answer`}</button>
            </>
          ) : (
            <>
              <button className="primary" aria-label={playing ? t`Pause` : t`Continue`} title={t`Space`} onClick={() => { if (!playing) allowSpeaking(); setPlaying(!playing) }}>{playing ? <Pause /> : <Play />}</button>
              <button className="icon" aria-label={t`Next card`} title="→" onClick={() => go(at + 1)}><SkipForward /></button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
