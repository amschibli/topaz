import { t } from './i18n.ts'

/** Listening and speaking with what the browser offers. Chrome sends the recording to Google to turn it into text. */
interface Recognition {
  lang: string; interimResults: boolean; continuous: boolean
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void; stop(): void; abort(): void
}
const recognizer = () => {
  const w = window as unknown as Record<string, (new () => Recognition) | undefined>
  return w.SpeechRecognition ?? w.webkitSpeechRecognition
}
export const canListen = () => !!recognizer()
export const canSpeak = () => 'speechSynthesis' in window

const PROBLEMS: Record<string, string> = {
  'not-allowed': t`Topaz may not use the microphone. Allow it in the settings of the browser for this page`,
  'service-not-allowed': t`This browser does not allow speech recognition here`,
  'audio-capture': t`No microphone was found`,
  network: t`Speech recognition needs an internet connection`,
  'language-not-supported': t`The browser cannot understand this language. Choose another one in Settings, AI`,
}
/** Listens until the speaker pauses. The text is empty if nothing was said. */
export function listen(lang: string, onText: (text: string) => void): { text: Promise<string>; stop: () => void } {
  const r = new (recognizer()!)()
  r.lang = lang
  r.interimResults = true
  r.continuous = false
  let got = ''
  const text = new Promise<string>((resolve, reject) => {
    r.onresult = e => { got = Array.from(e.results, x => x[0]!.transcript).join(' ').replace(/\s+/g, ' ').trim(); onText(got) }
    r.onerror = e => { if (PROBLEMS[e.error]) reject(new Error(PROBLEMS[e.error])) }
    r.onend = () => resolve(got)
    try { r.start() } catch { reject(new Error(t`The microphone is already in use`)) }
  })
  return { text, stop: () => r.abort() }
}

/** Markdown as someone would read it aloud. */
export const speakable = (s: string) => s
  .replace(/```[\s\S]*?(```|$)/g, ' ').replace(/!?\[\[(?:[^\]|]*\|)?([^\]|]*)\]\]/g, '$1').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/^\s*(?:[-*+]|#{1,6}|>)\s+/gm, '').replace(/\\(?:text|mathrm|ce|frac)\b/g, ' ').replace(/[*_`~#$\\{}|]+/g, ' ').replace(/\s+/g, ' ').trim()

/** Reads an answer aloud, sentence by sentence, while it still arrives. */
export class Speaker {
  #lang: string
  #onStart: () => void
  #at = 0
  #text = ''
  #open = 0
  #over = false
  #done: () => void = () => {}
  // Chrome forgets sentences nobody holds on to, and then never says they are over.
  #kept = new Set<SpeechSynthesisUtterance>()
  #tried = false
  #heard = false
  /** Something was to be said, but the browser never began. It may have no voice. */
  get silent() { return this.#tried && !this.#heard }
  readonly finished = new Promise<void>(r => { this.#done = r })
  constructor(lang: string, onStart: () => void) { this.#lang = lang; this.#onStart = onStart }

  /** Takes the whole text so far. */
  update(text: string) {
    this.#text = text
    let end = this.#at
    for (const m of text.slice(this.#at).matchAll(/[.!?…]["')\]]*\s+|\n+/g)) end = this.#at + m.index + m[0].length
    this.#say(end)
  }
  end() { this.#say(this.#text.length); this.#over = true; this.#check(); return this.finished }
  cancel() { this.#over = true; this.#open = 0; this.#at = Infinity; if (canSpeak()) speechSynthesis.cancel(); this.#done() }

  #say(end: number) {
    const part = speakable(this.#text.slice(this.#at, end))
    this.#at = Math.max(this.#at, end)
    if (!/[\p{L}\p{N}]/u.test(part) || !canSpeak()) return
    const u = new SpeechSynthesisUtterance(part)
    u.lang = this.#lang
    const voice = voiceFor(this.#lang)
    if (voice) u.voice = voice
    this.#tried = true
    let waiting = true
    const over = () => { if (!waiting) return; waiting = false; clearTimeout(limit); this.#kept.delete(u); this.#open--; this.#check() }
    // Some devices have no voice and never answer. Then the conversation goes on with the text.
    const limit = setTimeout(over, 10_000 + this.#open * 15_000 + part.length * 150)
    u.onstart = () => { this.#heard = true; this.#onStart() }
    u.onend = over
    u.onerror = over
    this.#kept.add(u)
    this.#open++
    speechSynthesis.speak(u)
  }
  #check() { if (this.#over && this.#open <= 0) this.#done() }
}
/** A voice for the language, also of another country: "de-CH" can be read by one for "de-DE". Without it some browsers say nothing. */
export function voiceFor(lang: string): SpeechSynthesisVoice | undefined {
  const code = (s: string) => s.replace('_', '-').toLowerCase()
  const of = speechSynthesis.getVoices?.() ?? []
  const same = of.filter(v => code(v.lang) === code(lang))
  const near = same.length ? same : of.filter(v => code(v.lang).split('-')[0] === code(lang).split('-')[0])
  return near.find(v => v.default) ?? near[0]
}
/** Phones only allow speaking that begins with a tap. */
export function allowSpeaking() {
  if (!canSpeak()) return
  speechSynthesis.cancel()
  speechSynthesis.speak(new SpeechSynthesisUtterance(''))
}
export const voiceLanguage = (setting: string) => (setting === 'auto' ? navigator.language || 'en-US' : setting)
