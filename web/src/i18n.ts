import { de, deServer } from './de.ts'

/**
 * The texts of the app are written in English in the code, as t`Deleted “${name}”`. The German ones are in de.ts, where
 * the example is found as "Deleted “{0}”". The language is fixed while the app runs; changing it loads the app again.
 */
export type Language = 'en' | 'de'
/** The language that fits the settings now. It differs from `language` until the app starts again. */
export function chooseLanguage(): Language {
  if (typeof document === 'undefined') return 'en'
  let wanted: unknown
  try { wanted = (JSON.parse(localStorage.getItem('samidian-settings') ?? '{}') as { values?: { language?: unknown } }).values?.language } catch { /* as the browser */ }
  if (wanted === 'en' || wanted === 'de') return wanted
  return /^de\b/i.test(navigator.language) ? 'de' : 'en'
}
export const language = chooseLanguage()
/** For dates and numbers. */
export const locale = language === 'de' ? 'de-CH' : 'en-GB'

const fill = (text: string, args: unknown[]) => text.replace(/\{(\d)\}/g, (_, n: string) => String(args[Number(n)]))
export function translate(strings: readonly string[], args: unknown[], to: Language): string {
  const key = strings.reduce((all, s, i) => all + `{${i - 1}}` + s)
  return fill((to === 'de' && de[key]) || key, args)
}
export const t = (strings: TemplateStringsArray, ...args: (string | number | undefined)[]) => translate(strings, args, language)

/** "1 note", "2 notes" */
export const notesText = (n: number) => (n === 1 ? t`${n} note` : t`${n} notes`)
export const cardsText = (n: number) => (n === 1 ? t`${n} card` : t`${n} cards`)
export const tasksText = (n: number) => (n === 1 ? t`${n} task` : t`${n} tasks`)

let patterns: [RegExp, string][] | undefined
/** Translates a finished message of the server. Unknown ones stay in English. */
export function translateMessage(text: string, to: Language = language): string {
  if (to === 'en') return text
  if (Object.hasOwn(deServer, text)) return deServer[text]!
  patterns ??= Object.entries(deServer).filter(([k]) => k.includes('{0}'))
    .map(([k, v]) => [new RegExp('^' + k.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\d\}/g, '([\\s\\S]*)') + '$'), v])
  for (const [re, v] of patterns) { const m = re.exec(text); if (m) return fill(v, m.slice(1).map(x => deServer[x] ?? de[x] ?? x)) }
  return text
}
