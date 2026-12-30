import { useMemo, useSyncExternalStore } from 'react'
import { api } from '../api.ts'
import { chooseLanguage, language, locale } from '../i18n.ts'
import { COLORS, MORE_COLORS, type PluginTheme } from '../../../shared/plugins.ts'
import { withAreas } from './areas.ts'
import { ACCENTS, clean, DEFAULTS, DEVICE_KEYS, type Key, type Settings } from './schema.ts'

const STORED = 'topaz-settings'
interface Stored { values: Partial<Settings>; /** Changed here, but not on the server yet. */ pending: string[] }

function read(): Stored {
  try {
    const s = JSON.parse(localStorage.getItem(STORED) ?? '{}') as Partial<Stored>
    return { values: clean(s.values), pending: Array.isArray(s.pending) ? s.pending.filter(k => k in DEFAULTS) : [] }
  } catch { return { values: {}, pending: [] } }
}

/** The settings, at once from this device, and synced with the server except those of the device. */
class SettingsStore {
  #stored = read()
  #current: Settings = { ...DEFAULTS, ...this.#stored.values }
  #listeners = new Set<() => void>()
  #timer: ReturnType<typeof setTimeout> | undefined
  #running: Promise<boolean> | null = null

  get = () => this.#current
  subscribe = (fn: () => void) => { this.#listeners.add(fn); return () => { this.#listeners.delete(fn) } }

  #update(stored: Stored, save = true) {
    this.#stored = stored
    this.#current = { ...DEFAULTS, ...stored.values }
    if (save) { try { localStorage.setItem(STORED, JSON.stringify(stored)) } catch { /* no space; the server still has them */ } }
    for (const fn of this.#listeners) fn()
  }
  set<K extends Key>(key: K, value: Settings[K]) {
    const pending = DEVICE_KEYS.has(key) ? this.#stored.pending : [...new Set([...this.#stored.pending, key])]
    this.#update({ values: { ...this.#stored.values, [key]: value }, pending })
    clearTimeout(this.#timer)
    this.#timer = setTimeout(() => void this.sync(), 600)
  }
  /** Back to the defaults. Pinned notes, saved searches, holidays and exams stay, because they are content rather than settings. So do the areas, or mails would come in again. */
  reset() {
    const { pins, searches, plans, holidays, examStart, cardsStillRight, grammarWords, areasOff, display, simple } = this.#current
    const kept = { pins, searches, plans, holidays, examStart, cardsStillRight, grammarWords, areasOff, display, simple }
    this.#update({ values: kept, pending: Object.keys(DEFAULTS).filter(k => !DEVICE_KEYS.has(k) && !(k in kept)) })
    void this.sync()
  }
  /** Starts the app again if another language was just chosen. One from another device waits until the next start. */
  async applyLanguage() {
    if (chooseLanguage() === language) return
    await this.sync()
    location.reload()
  }
  /** The same settings now mean something else, because a theme has come or gone. */
  lookAgain() { for (const fn of this.#listeners) fn() }
  /** Another window has changed something. */
  reload() { this.#update(read(), false) }

  #epoch = 0
  /** Sends own changes, then takes over those of other devices. Without a connection it is tried again later. Tells whether the server answered. */
  sync(): Promise<boolean> { return this.#running ??= this.#sync().finally(() => { this.#running = null }) }
  async #sync() {
    const epoch = this.#epoch
    let ok = false
    try {
      const sent = this.#stored.pending
      const values = this.#stored.values as Record<string, unknown>
      if (sent.length) {
        await api.savePreferences(Object.fromEntries(sent.map(k => [k, values[k] ?? null])))
        if (epoch !== this.#epoch) return false
        const now = this.#stored
        // What was changed again in the meantime has to be sent again.
        this.#update({ ...now, pending: now.pending.filter(k => !sent.includes(k) || (now.values as Record<string, unknown>)[k] !== values[k]) })
      }
      const server = clean(await api.preferences()) as Record<string, unknown>
      if (epoch !== this.#epoch) return false
      const next: Record<string, unknown> = {}
      const mine = this.#stored
      for (const [k, v] of Object.entries(mine.values)) if (DEVICE_KEYS.has(k) || mine.pending.includes(k)) next[k] = v
      for (const [k, v] of Object.entries(server)) if (!DEVICE_KEYS.has(k) && !mine.pending.includes(k)) next[k] = v
      if (JSON.stringify(next) !== JSON.stringify(mine.values)) this.#update({ values: next, pending: mine.pending })
      ok = true
    } catch { /* offline or logged out */ }
    if (epoch === this.#epoch && this.#stored.pending.length && navigator.onLine) { clearTimeout(this.#timer); this.#timer = setTimeout(() => void this.sync(), 5000) }
    return ok
  }
  /** After logging out only the look stays on this device. */
  forget() {
    this.#epoch++
    clearTimeout(this.#timer)
    themes = {}
    localStorage.removeItem(THEME)
    const { language, theme, accent, tinted, uiSize, density } = this.#current
    this.#update({ values: { language, theme: theme.startsWith('plugin:') ? 'system' : theme, accent, tinted, uiSize, density }, pending: [] })
  }
}
export const settings = new SettingsStore()

export const useSettings = () => useSyncExternalStore(settings.subscribe, settings.get)
/** Without what belongs to areas that are off. For everything but the settings themselves. */
export function useActive(): Settings {
  const s = useSettings()
  return useMemo(() => withAreas(s), [s])
}

const THEME = 'topaz-theme'
/** Themes of plugins, by the value of the setting. The chosen one is also kept on the device, so that it is there at once and without a connection. */
let themes: Record<string, PluginTheme> = {}
try { themes = JSON.parse(localStorage.getItem(THEME) ?? '{}') as typeof themes } catch { /* then it comes with the plugins */ }
export function setPluginThemes(next: Record<string, PluginTheme>) {
  if (JSON.stringify(next) === JSON.stringify(themes)) return
  themes = next
  settings.lookAgain()
}
const pluginTheme = (): PluginTheme | null => { const { theme } = settings.get(); return Object.hasOwn(themes, theme) ? themes[theme]! : null }
/** What the chosen theme is: light, dark, or like the device. */
const mode = (): 'system' | 'light' | 'dark' => {
  const { theme } = settings.get()
  const own = pluginTheme()
  if (own) return own.light && own.dark ? 'system' : own.dark ? 'dark' : 'light'
  // Its plugin is not there.
  return theme.startsWith('plugin:') ? 'system' : theme as 'system' | 'light' | 'dark'
}

const dark = () => matchMedia('(prefers-color-scheme: dark)')
export const isDark = () => { const theme = mode(); return theme === 'dark' || (theme !== 'light' && dark().matches) }
/** Calls back when colors have changed. */
export function onColors(fn: () => void): () => void {
  let old = ''
  const check = () => { const s = settings.get(); const now = `${isDark()} ${s.accent} ${s.tinted} ${JSON.stringify(pluginTheme())}`; if (now !== old) { old = now; fn() } }
  check()
  const stop = settings.subscribe(check)
  const scheme = dark()
  scheme.addEventListener('change', check)
  return () => { stop(); scheme.removeEventListener('change', check) }
}

const LINE = { tight: '1.45', normal: '1.65', relaxed: '1.9' }
const WIDTH = { narrow: '600px', normal: '740px', wide: '960px', full: 'none' }
const FONT = {
  atkinson: 'var(--ui-font)', system: 'system-ui, sans-serif', serif: '"Source Serif 4 Variable", Georgia, serif', mono: 'var(--mono)',
}
function applyLook() {
  const s = settings.get()
  const root = document.documentElement
  const own = pluginTheme()
  const [, light, dark] = own ? ['', (own.light ?? own.dark)!.accent, (own.dark ?? own.light)!.accent] : ACCENTS[s.accent]
  root.dataset.theme = mode()
  for (const c of [...COLORS, ...MORE_COLORS]) {
    if (c === 'accent') continue
    const [a, b] = [(own?.light ?? own?.dark)?.[c], (own?.dark ?? own?.light)?.[c]]
    // Without one of the two, the usual color stays.
    if (a && b) root.style.setProperty('--' + c, `light-dark(${a}, ${b})`); else root.style.removeProperty('--' + c)
  }
  try { if (own) localStorage.setItem(THEME, JSON.stringify({ [s.theme]: own })); else localStorage.removeItem(THEME) } catch { /* no space; it comes with the plugins */ }
  root.dataset.density = s.density
  root.toggleAttribute('data-tinted', s.tinted && !own)
  root.toggleAttribute('data-calm', s.reduceMotion)
  for (const [name, value] of Object.entries({
    '--accent-light': light, '--accent-dark': dark, '--ui-size': `${s.uiSize}px`, '--text-size': `${s.textSize}px`, '--card-size': `${s.cardSize}px`,
    '--text-line': LINE[s.lineHeight], '--text-width': WIDTH[s.textWidth], '--text-font': FONT[s.textFont],
  })) root.style.setProperty(name, value)
}
/** Applies the look now, before anything is drawn, and after each change. */
export function startLook() {
  document.documentElement.lang = locale
  window.addEventListener('storage', e => { if (e.key === STORED) settings.reload() })
  applyLook()
  settings.subscribe(applyLook)
  onColors(() => {
    const color = getComputedStyle(document.body).backgroundColor
    for (const m of document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]')) { m.media = ''; m.content = color }
  })
}
